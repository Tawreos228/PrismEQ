use crate::apo::config_manager::get_config_dir;
use crate::apo::peace_parser::{decode_bytes, parse_apo_txt, parse_peace_ini};
use crate::apo::serializer::serialize_preset_to_apo;
use crate::apo::types::{EqPreset, PresetSummary};
use crate::atomic_file::write_replace;
use crate::read_import_file;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use uuid::Uuid;

static PRESET_FILES: Mutex<()> = Mutex::new(());

const EXCLUDED_APO_FILES: &[&str] = &[
    "config.txt",
    "peace.txt",
    "prism_eq.txt",
    "example.txt",
    "demo.txt",
    "selective_delay.txt",
    "autoeqcompressedversion4.txt",
    "equalizeapocommands",
    "equalizeapocommands.txt",
];

pub fn presets_dir() -> Result<PathBuf, String> {
    let base = dirs::config_dir()
        .ok_or_else(|| "Could not determine user config directory (%APPDATA%)".to_string())?;
    let owner = base.join("PrismEQ");
    ensure_library_directory(&owner)?;
    let dir = owner.join("presets");
    ensure_library_directory(&dir)?;
    Ok(dir)
}

fn ensure_library_directory(dir: &Path) -> Result<(), String> {
    match fs::create_dir(dir) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(format!("Failed to create {}: {error}", dir.display())),
    }
    let info = fs::symlink_metadata(dir).map_err(|error| error.to_string())?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if info.file_attributes() & 0x400 != 0 {
            return Err(format!(
                "The presets directory is redirected: {}",
                dir.display()
            ));
        }
    }
    if !info.is_dir() {
        return Err(format!("Not a presets directory: {}", dir.display()));
    }
    Ok(())
}

fn is_file_format(path: &Path, format: &str) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case(format))
}

fn clone_peace_presets(apo_dir: &Path, copies: &Path) {
    let Ok(entries) = fs::read_dir(apo_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let target = copies.join(entry.file_name());
        if !is_file_format(&path, "peace")
            || is_excluded_apo_file(&path)
            || !entry.file_type().is_ok_and(|kind| kind.is_file())
            || fs::symlink_metadata(&target).is_ok()
        {
            continue;
        }
        if let Ok(bytes) = read_import_file(&path) {
            let _ = write_replace(&target, &bytes);
        }
    }
}

fn add_text_presets(dir: &Path, format: &str, summaries: &mut Vec<PresetSummary>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !is_file_format(&path, format)
            || is_excluded_apo_file(&path)
            || !entry.file_type().is_ok_and(|kind| kind.is_file())
        {
            continue;
        }
        let path_str = path.to_string_lossy().into_owned();
        let preset = match read_preset(&path, &path_str) {
            Ok(preset) => preset,
            Err(_) if format == "peace" => {
                summaries.push(PresetSummary {
                    id: path_str.clone(),
                    name: preset_file_name(&path),
                    source_format: "peace".to_string(),
                    path: path_str,
                    band_count: 0,
                    preamp: 0.0,
                });
                continue;
            }
            Err(_) => continue,
        };
        summaries.push(PresetSummary {
            id: preset.id,
            name: preset.name,
            source_format: preset.source_format,
            path: path_str,
            band_count: preset.bands.len(),
            preamp: preset.preamp,
        });
    }
}

fn is_excluded_apo_file(path: &Path) -> bool {
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let stem = path
        .file_stem()
        .and_then(|n| n.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();

    EXCLUDED_APO_FILES
        .iter()
        .any(|ex| file_name == *ex || stem == *ex)
}

pub fn list_presets() -> Result<Vec<PresetSummary>, String> {
    let mut summaries: Vec<PresetSummary> = Vec::new();

    // 1. PrismEQ JSON presets in %APPDATA%\PrismEQ\presets\
    if let Ok(dir) = presets_dir() {
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let ext = path
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if ext != "json" {
                    continue;
                }
                if let Ok(bytes) = read_import_file(&path) {
                    if let Ok(preset) = serde_json::from_slice::<EqPreset>(&bytes) {
                        if preset.validate().is_err() {
                            continue;
                        }
                        summaries.push(PresetSummary {
                            id: preset.id,
                            name: preset.name,
                            source_format: "prism".to_string(),
                            path: path.to_string_lossy().into_owned(),
                            band_count: preset.bands.len(),
                            preamp: preset.preamp,
                        });
                    }
                }
            }
        }
    }

    let apo_config_dir = get_config_dir();
    let _guard = PRESET_FILES.lock().map_err(|error| error.to_string())?;
    if let Ok(dir) = presets_dir() {
        let copies = dir.join("peace-imports");
        if ensure_library_directory(&copies).is_ok() {
            clone_peace_presets(&apo_config_dir, &copies);
            add_text_presets(&copies, "peace", &mut summaries);
        }
    }
    add_text_presets(&apo_config_dir, "txt", &mut summaries);

    // Sort: prism presets first, then peace, then apo_txt; alphabetically within each group.
    summaries.sort_by(|a, b| {
        let rank = |fmt: &str| match fmt {
            "prism" => 0,
            "peace" => 1,
            _ => 2,
        };
        rank(&a.source_format)
            .cmp(&rank(&b.source_format))
            .then_with(|| {
                a.name
                    .to_ascii_lowercase()
                    .cmp(&b.name.to_ascii_lowercase())
            })
    });

    Ok(summaries)
}

pub fn load_preset(path_str: &str) -> Result<EqPreset, String> {
    let path = Path::new(path_str);
    if !is_file_format(path, "peace") {
        return read_preset(path, path_str);
    }

    let _guard = PRESET_FILES.lock().map_err(|error| error.to_string())?;
    let copies = presets_dir()?.join("peace-imports");
    ensure_library_directory(&copies)?;
    let canonical_copies = fs::canonicalize(&copies).map_err(|error| error.to_string())?;
    if path
        .parent()
        .and_then(|parent| fs::canonicalize(parent).ok())
        .as_ref()
        == Some(&canonical_copies)
    {
        if !fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_file()) {
            return Err("The Peace copy is unavailable.".to_string());
        }
        return read_preset(path, path_str);
    }

    let bytes = read_import_file(path)?;
    let name = preset_file_name(path);
    let mut preset = parse_peace_ini(&decode_bytes(&bytes), &name, None)?;
    let filename = path
        .file_name()
        .ok_or("The Peace preset has no filename.")?;
    let mut target = copies.join(filename);
    for number in 2.. {
        match fs::symlink_metadata(&target) {
            Ok(metadata)
                if metadata.is_file()
                    && read_import_file(&target).is_ok_and(|local| local == bytes) =>
            {
                break
            }
            Ok(_) => target = copies.join(format!("{name} ({number}).peace")),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                write_replace(&target, &bytes).map_err(|error| error.to_string())?;
                break;
            }
            Err(error) => return Err(error.to_string()),
        }
    }
    preset.source_path = Some(target.to_string_lossy().into_owned());
    Ok(preset)
}

fn preset_file_name(path: &Path) -> String {
    path.file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("Untitled")
        .to_string()
}

fn read_preset(path: &Path, path_str: &str) -> Result<EqPreset, String> {
    if !path.exists() {
        return Err(format!("Preset file not found: {}", path_str));
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let name = preset_file_name(path);

    if ext == "json" {
        let bytes = read_import_file(path)?;
        let mut preset: EqPreset = serde_json::from_slice(&bytes)
            .map_err(|e| format!("Failed to parse preset JSON: {}", e))?;
        preset.validate()?;
        preset.source_format = "prism".to_string();
        preset.source_path = Some(path_str.to_string());
        Ok(preset)
    } else if ext == "peace" {
        let bytes = read_import_file(path)?;
        let content = decode_bytes(&bytes);
        parse_peace_ini(&content, &name, Some(path_str.to_string()))
    } else if ext == "txt" {
        let bytes = read_import_file(path)?;
        let content = decode_bytes(&bytes);
        parse_apo_txt(&content, &name, Some(path_str.to_string()))
    } else {
        Err("Unsupported preset format. Choose a .json, .peace or .txt file.".to_string())
    }
}

pub fn save_preset(preset: EqPreset) -> Result<EqPreset, String> {
    preset.validate()?;
    let _guard = PRESET_FILES.lock().map_err(|error| error.to_string())?;
    let dir = presets_dir()?;
    save_preset_in_dir(preset, &dir)
}

fn save_preset_in_dir(mut preset: EqPreset, dir: &Path) -> Result<EqPreset, String> {
    let canonical_dir = fs::canonicalize(dir).map_err(|error| error.to_string())?;
    if preset.id.trim().is_empty() {
        preset.id = Uuid::new_v4().to_string();
    }
    if preset.name.trim().is_empty() {
        preset.name = "Untitled Preset".to_string();
    }

    let stored_path = preset.source_path.as_deref().map(Path::new).filter(|path| {
        is_json_file(path)
            && path
                .parent()
                .and_then(|parent| fs::canonicalize(parent).ok())
                .as_ref()
                == Some(&canonical_dir)
    });
    let target_path = if let Some(path) = stored_path {
        let canonical_path = fs::canonicalize(path).map_err(|error| {
            format!("The saved preset is unavailable. Use Save As to create a copy: {error}")
        })?;
        if canonical_path.parent() != Some(canonical_dir.as_path())
            || !is_json_file(&canonical_path)
        {
            return Err("The preset does not resolve inside the PrismEQ library.".to_string());
        }
        let existing = read_import_file(&canonical_path)?;
        let existing: EqPreset = serde_json::from_slice(&existing).map_err(|error| {
            format!("The existing preset is invalid. Use Save As to create a copy: {error}")
        })?;
        if existing.id != preset.id {
            return Err(
                "The existing file belongs to a different preset. Use Save As to create a copy."
                    .to_string(),
            );
        }
        path.to_owned()
    } else {
        dir.join(format!("{}.json", Uuid::new_v4()))
    };

    preset.source_format = "prism".to_string();
    preset.source_path = Some(target_path.to_string_lossy().into_owned());

    let json = serde_json::to_string_pretty(&preset)
        .map_err(|e| format!("Failed to serialize preset JSON: {}", e))?;
    write_replace(&target_path, json.as_bytes())
        .map_err(|e| format!("Failed to write preset file: {}", e))?;

    Ok(preset)
}

pub fn delete_preset(path_str: &str) -> Result<(), String> {
    let _guard = PRESET_FILES.lock().map_err(|error| error.to_string())?;
    let dir = presets_dir()?;
    let canonical_dir = fs::canonicalize(&dir)
        .map_err(|e| format!("Failed to resolve presets directory: {}", e))?;
    let target = PathBuf::from(path_str);
    let canonical_target =
        fs::canonicalize(&target).map_err(|e| format!("Preset file not found: {}", e))?;

    if canonical_target.parent() != Some(canonical_dir.as_path()) {
        return Err("Refusing to delete file outside PrismEQ presets directory.".to_string());
    }

    if !is_json_file(&canonical_target) || !canonical_target.is_file() {
        return Err("Only PrismEQ .json presets can be deleted.".to_string());
    }

    fs::remove_file(&target).map_err(|e| format!("Failed to delete preset: {}", e))?;
    Ok(())
}

fn is_json_file(path: &Path) -> bool {
    is_file_format(path, "json")
}

pub fn export_apo_txt(preset: &EqPreset, path_str: &str) -> Result<(), String> {
    preset.validate()?;
    let mut exported = preset.clone();
    exported.enabled = true;
    let content = serialize_preset_to_apo(&exported);
    write_replace(Path::new(path_str), content.as_bytes())
        .map_err(|e| format!("Failed to export Equalizer APO config: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn peace_import_is_a_snapshot_owned_by_prism() {
        let root = std::env::temp_dir().join(format!("prismeq-presets-{}", Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let apo = root.join("apo");
        let copies = root.join("peace-imports");
        ensure_library_directory(&apo).unwrap();
        ensure_library_directory(&copies).unwrap();
        let contents = b"[General]\nPreAmplifying=-3\n[Speaker 0]\nFrequency0=1000\nGain0=3\nQuality0=1\nFilter0=0\n";
        let original = apo.join("Headphones.peace");
        let copy = copies.join("Headphones.peace");
        fs::write(&original, contents).unwrap();
        fs::write(apo.join("peace.txt"), "shared route").unwrap();

        clone_peace_presets(&apo, &copies);
        assert_eq!(fs::read(&copy).unwrap(), contents);
        assert!(!copies.join("peace.txt").exists());
        fs::write(&original, b"new Peace settings").unwrap();
        clone_peace_presets(&apo, &copies);
        assert_eq!(fs::read(&copy).unwrap(), contents);
        let mut results = Vec::new();
        add_text_presets(&copies, "peace", &mut results);
        assert_eq!(results.len(), 1);
        assert_eq!(Path::new(&results[0].path), copy);
        fs::remove_file(&copy).unwrap();
        assert_eq!(fs::read(&original).unwrap(), b"new Peace settings");
        assert_eq!(fs::read(apo.join("peace.txt")).unwrap(), b"shared route");
        fs::remove_file(original).unwrap();
        fs::remove_file(apo.join("peace.txt")).unwrap();
        fs::remove_dir(copies).unwrap();
        fs::remove_dir(apo).unwrap();
        fs::remove_dir(root).unwrap();
    }

    #[test]
    fn save_as_preserves_same_name_and_updates_legacy_filename() {
        let dir = std::env::temp_dir().join(format!("prismeq-presets-{}", Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let legacy = dir.join("My EQ.json");
        let preset: EqPreset = serde_json::from_str("{\"id\":\"a\",\"name\":\"My EQ\"}").unwrap();
        fs::write(&legacy, serde_json::to_vec(&preset).unwrap()).unwrap();

        let mut existing = load_preset(legacy.to_str().unwrap()).unwrap();
        existing.preamp = -4.0;
        let saved = save_preset_in_dir(existing, &dir).unwrap();
        assert_eq!(saved.source_path.as_deref(), legacy.to_str());
        assert_eq!(load_preset(legacy.to_str().unwrap()).unwrap().preamp, -4.0);

        let mut copy = preset;
        copy.id = "b".to_string();
        copy.preamp = -8.0;
        let copied = save_preset_in_dir(copy, &dir).unwrap();
        let copy_path = copied.source_path.unwrap();
        assert_ne!(Some(copy_path.as_str()), legacy.to_str());
        assert_eq!(load_preset(&copy_path).unwrap().preamp, -8.0);
        assert_eq!(load_preset(legacy.to_str().unwrap()).unwrap().preamp, -4.0);
        fs::remove_file(copy_path).unwrap();
        fs::remove_file(legacy).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
