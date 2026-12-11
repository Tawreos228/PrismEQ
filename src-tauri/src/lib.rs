mod active_session;
pub mod apo;
mod atomic_file;
pub mod presets;
pub mod tray;
mod updates;

use apo::config_manager;
use apo::devices;
use apo::peace_parser::{parse_apo_txt, parse_auto_detect, parse_peace_ini};
use apo::serializer::serialize_preset_to_apo;
use apo::types::{ApoStatus, AudioDevice, EqPreset, PresetSummary};
use std::io::Read;

const MAX_IMPORT_BYTES: u64 = 16 * 1024 * 1024;

async fn run_file_task<T: Send + 'static>(
    task: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|error| error.to_string())?
}

fn read_import_file(path: &std::path::Path) -> Result<Vec<u8>, String> {
    let read_error = |error| format!("Failed to read {}: {error}", path.display());
    let file = std::fs::File::open(path).map_err(read_error)?;
    let mut bytes = Vec::new();
    file.take(MAX_IMPORT_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(read_error)?;
    if bytes.len() as u64 > MAX_IMPORT_BYTES {
        return Err("File is larger than the 16 MiB import limit.".to_string());
    }
    Ok(bytes)
}

#[tauri::command]
async fn get_apo_status() -> Result<ApoStatus, String> {
    run_file_task(|| Ok(config_manager::get_apo_status())).await
}

#[tauri::command]
async fn set_apo_mode(mode: String) -> Result<ApoStatus, String> {
    run_file_task(move || active_session::with_lock(|| config_manager::set_apo_mode(&mode))).await
}

#[tauri::command]
async fn list_audio_devices() -> Result<Vec<AudioDevice>, String> {
    run_file_task(|| Ok(devices::list_audio_devices())).await
}

#[tauri::command]
async fn apply_preset_live(preset: EqPreset) -> Result<String, String> {
    run_file_task(move || active_session::apply_live(&preset)).await
}

#[tauri::command]
async fn activate_prism(preset: EqPreset) -> Result<ApoStatus, String> {
    run_file_task(move || active_session::activate_prism(&preset)).await
}

#[tauri::command]
fn preview_apo_config(preset: EqPreset) -> Result<String, String> {
    preset.validate()?;
    Ok(serialize_preset_to_apo(&preset))
}

#[tauri::command]
async fn list_presets() -> Result<Vec<PresetSummary>, String> {
    run_file_task(presets::list_presets).await
}

#[tauri::command]
async fn load_preset(path: String, _source_format: Option<String>) -> Result<EqPreset, String> {
    run_file_task(move || presets::load_preset(&path)).await
}

#[tauri::command]
async fn save_preset(preset: EqPreset) -> Result<PresetSummary, String> {
    run_file_task(move || {
        let saved = presets::save_preset(preset)?;
        Ok(PresetSummary {
            id: saved.id,
            name: saved.name,
            source_format: saved.source_format,
            path: saved.source_path.unwrap_or_default(),
            band_count: saved.bands.len(),
            preamp: saved.preamp,
        })
    })
    .await
}

#[tauri::command]
async fn delete_preset(path: String) -> Result<(), String> {
    run_file_task(move || presets::delete_preset(&path)).await
}

#[tauri::command]
async fn import_eq_text(
    text: String,
    name: String,
    format: Option<String>,
) -> Result<EqPreset, String> {
    if text.len() as u64 > MAX_IMPORT_BYTES {
        return Err("Text is larger than the 16 MiB import limit.".to_string());
    }
    run_file_task(move || {
        match format
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .as_deref()
        {
            Some("peace") => parse_peace_ini(&text, &name, None),
            Some("apo_txt") | Some("apo") | Some("txt") => parse_apo_txt(&text, &name, None),
            _ => parse_auto_detect(&text, &name, None),
        }
    })
    .await
}

#[tauri::command]
async fn export_apo_txt(preset: EqPreset, path: String) -> Result<(), String> {
    run_file_task(move || presets::export_apo_txt(&preset, &path)).await
}

#[tauri::command]
async fn load_current_active_eq() -> Result<Option<EqPreset>, String> {
    run_file_task(active_session::load_current).await
}

#[tauri::command]
async fn read_text_file(path: String) -> Result<String, String> {
    run_file_task(move || {
        let bytes = read_import_file(std::path::Path::new(&path))?;
        Ok(apo::peace_parser::decode_bytes(&bytes))
    })
    .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(updates::Updates::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_or_create_main_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            tray::setup_tray(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_apo_status,
            set_apo_mode,
            list_audio_devices,
            apply_preset_live,
            activate_prism,
            preview_apo_config,
            list_presets,
            load_preset,
            save_preset,
            delete_preset,
            import_eq_text,
            export_apo_txt,
            load_current_active_eq,
            read_text_file,
            updates::check_for_update,
            updates::install_update,
        ])
        .build(tauri::generate_context!())
        .expect("error while building PrismEQ");

    // Allow the WebView2 window to close & unload completely when hidden to tray (~5 MB idle RAM),
    // keeping only the Rust tray process alive until the user clicks "Выход".
    app.run(|_app_handle, event| {
        if let tauri::RunEvent::ExitRequested { api, .. } = event {
            if !tray::is_exiting() {
                api.prevent_exit();
            }
        }
    });
}
