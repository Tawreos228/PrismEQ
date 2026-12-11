use crate::apo::config_manager::{
    get_apo_status, get_config_dir, prepare_mode, prepare_prism_write,
};
use crate::apo::devices;
use crate::apo::peace_parser::{decode_bytes, parse_apo_txt};
use crate::apo::serializer::serialize_preset_to_apo;
use crate::apo::types::{ApoStatus, EqPreset};
use crate::atomic_file::{write_replace, write_replace_checked};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

static APO_LOCK: Mutex<()> = Mutex::new(());

pub fn with_lock<T>(operation: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let _guard = APO_LOCK.lock().map_err(|error| error.to_string())?;
    operation()
}

#[derive(Serialize, Deserialize)]
struct Snapshot {
    preset: EqPreset,
    output: String,
}

#[derive(Serialize, Deserialize)]
struct Journal {
    output_path: PathBuf,
    pending: Snapshot,
    previous: Option<Snapshot>,
}

fn journal_path() -> Result<PathBuf, String> {
    let base =
        dirs::config_dir().ok_or("Could not locate the PrismEQ application data directory.")?;
    Ok(base.join("PrismEQ").join("active-session.json"))
}

fn read_optional(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("Failed to read {}: {error}", path.display())),
    }
}

fn matching_snapshot(path: &Path, output: &[u8], journal_bytes: &[u8]) -> Option<Snapshot> {
    let journal: Journal = serde_json::from_slice(journal_bytes).ok()?;
    if journal.output_path != path {
        return None;
    }
    let candidates = [Some(journal.pending), journal.previous];
    candidates
        .into_iter()
        .flatten()
        .find(|snapshot| snapshot.output.as_bytes() == output)
}

fn recovered_snapshot(path: &Path, output: &[u8]) -> Result<Option<Snapshot>, String> {
    Ok(read_optional(&journal_path()?)?.and_then(|bytes| matching_snapshot(path, output, &bytes)))
}

fn current_prism_preset(path: &Path) -> Result<Option<EqPreset>, String> {
    let Some(output) = read_optional(path)? else {
        return Ok(None);
    };
    if let Some(snapshot) = recovered_snapshot(path, &output)? {
        return Ok(Some(snapshot.preset));
    }
    let content = decode_bytes(&output);
    if content.trim().is_empty() {
        Ok(None)
    } else {
        parse_apo_txt(
            &content,
            "Active PrismEQ",
            Some(path.to_string_lossy().into_owned()),
        )
        .map(Some)
    }
}

pub fn load_current() -> Result<Option<EqPreset>, String> {
    with_lock(|| {
        let status = get_apo_status();
        let config_dir = PathBuf::from(status.config_dir);
        let prism_path = config_dir.join("prism_eq.txt");
        if status.prism_active {
            return current_prism_preset(&prism_path);
        }
        if let Some(output) = read_optional(&prism_path)? {
            if let Some(snapshot) = recovered_snapshot(&prism_path, &output)? {
                return Ok(Some(snapshot.preset));
            }
        }
        if status.peace_active {
            let path = config_dir.join("peace.txt");
            if let Some(bytes) = read_optional(&path)? {
                return parse_apo_txt(
                    &decode_bytes(&bytes),
                    "Active Peace EQ",
                    Some(path.to_string_lossy().into_owned()),
                )
                .map(Some);
            }
        }
        Ok(None)
    })
}

fn build_output(preset: &EqPreset) -> Result<String, String> {
    preset.validate()?;
    if preset.enabled {
        let sample_rate = devices::selected_sample_rate(&preset.device).unwrap_or_else(|| {
            devices::list_audio_devices()
                .into_iter()
                .filter(|device| device.apo_installed)
                .filter_map(|device| device.sample_rate)
                .min()
                .unwrap_or(44_100)
        });
        let nyquist = f64::from(sample_rate) / 2.0;
        if let Some(band) = preset
            .bands
            .iter()
            .find(|band| band.enabled && band.freq >= nyquist)
        {
            return Err(format!(
                "Filter at {} Hz must be below {} Hz for the selected output scope.",
                band.freq, nyquist
            ));
        }
    }
    Ok(serialize_preset_to_apo(preset))
}

fn restore_journal(path: &Path, previous: Option<&[u8]>) -> io::Result<()> {
    match previous {
        Some(bytes) => write_replace(path, bytes),
        None => fs::remove_file(path),
    }
}

fn rollback_prism(path: &Path, staged: &str, previous: Option<&[u8]>) -> io::Result<()> {
    let unchanged = || {
        if fs::read(path)? == staged.as_bytes() {
            Ok(())
        } else {
            Err(io::Error::other(
                "prism_eq.txt was changed by another program.",
            ))
        }
    };
    match previous {
        Some(bytes) => write_replace_checked(path, bytes, unchanged),
        None => {
            unchanged()?;
            fs::remove_file(path)
        }
    }
}

fn apply_prepared<T>(
    preset: &EqPreset,
    output: &str,
    config_dir: &Path,
    after_apply: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    if !config_dir.is_dir() {
        return Err(format!(
            "Equalizer APO config directory does not exist: {}",
            config_dir.display()
        ));
    }
    let prepared = prepare_prism_write(config_dir, output)?;
    let state_path = journal_path()?;
    let previous_journal = read_optional(&state_path)?;
    let previous = previous_journal
        .as_deref()
        .zip(prepared.original_output.as_deref())
        .and_then(|(journal, bytes)| matching_snapshot(&prepared.target, bytes, journal));
    let journal = Journal {
        output_path: prepared.target.clone(),
        pending: Snapshot {
            preset: preset.clone(),
            output: output.to_owned(),
        },
        previous,
    };
    let serialized = serde_json::to_vec(&journal).map_err(|error| error.to_string())?;
    let parent = state_path
        .parent()
        .ok_or("Could not locate the PrismEQ session directory.")?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("Failed to create PrismEQ session directory: {error}"))?;

    // Whichever complete APO file survives a crash identifies the corresponding full preset.
    write_replace(&state_path, &serialized)
        .map_err(|error| format!("Failed to save PrismEQ session: {error}"))?;
    if let Err(error) = write_replace_checked(&prepared.target, output.as_bytes(), || {
        prepared.verify_unchanged()
    }) {
        restore_journal(&state_path, previous_journal.as_deref()).map_err(|restore_error| {
            format!("{error}. Failed to restore the previous session file: {restore_error}")
        })?;
        return Err(format!(
            "Failed to update {}: {error}",
            prepared.target.display()
        ));
    }
    match after_apply() {
        Ok(result) => Ok(result),
        Err(error) => {
            rollback_prism(
                &prepared.target,
                output,
                prepared.original_output.as_deref(),
            )
            .map_err(|restore_error| {
                format!("{error} Could not roll back prism_eq.txt: {restore_error}")
            })?;
            restore_journal(&state_path, previous_journal.as_deref()).map_err(|restore_error| {
                format!("{error} Could not roll back the PrismEQ session: {restore_error}")
            })?;
            Err(error)
        }
    }
}

fn apply(preset: &EqPreset) -> Result<String, String> {
    let output = build_output(preset)?;
    apply_prepared(preset, &output, &get_config_dir(), || Ok(()))?;
    Ok(output)
}

pub fn apply_live(preset: &EqPreset) -> Result<String, String> {
    with_lock(|| apply(preset))
}

pub fn activate_prism(preset: &EqPreset) -> Result<ApoStatus, String> {
    with_lock(|| {
        let output = build_output(preset)?;
        let config_dir = get_config_dir();
        let mode = prepare_mode(&config_dir, "prism", Some(&output))?;
        apply_prepared(preset, &output, &config_dir, || mode.commit())
    })
}

pub fn toggle_bypass() -> Result<EqPreset, String> {
    with_lock(|| {
        let status = get_apo_status();
        if !status.prism_active {
            return Err("PrismEQ is not active in Equalizer APO.".to_string());
        }
        let path = PathBuf::from(status.config_dir).join("prism_eq.txt");
        let mut preset = current_prism_preset(&path)?.ok_or("No active PrismEQ preset.")?;
        if !preset.enabled
            && preset.bands.is_empty()
            && preset.extra_commands_before.is_empty()
            && preset.extra_commands_after.is_empty()
            && preset.preamp == 0.0
        {
            let output = read_optional(&path)?.unwrap_or_default();
            let recovered = recovered_snapshot(&path, &output)?;
            if recovered.is_none() {
                return Err(
                    "The previous PrismEQ preset is unavailable. Open PrismEQ and load a preset."
                        .to_string(),
                );
            }
        }
        preset.enabled = !preset.enabled;
        apply(&preset)?;
        Ok(preset)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn journal_recovers_full_bypassed_preset_and_previous_complete_audio_write() {
        let path = PathBuf::from("prism_eq.txt");
        let previous: EqPreset =
            serde_json::from_str(r#"{"id":"a","name":"EQ","preamp":-4.0}"#).unwrap();
        let previous_output = serialize_preset_to_apo(&previous);
        let mut bypassed = previous.clone();
        bypassed.enabled = false;
        let bypassed_output = serialize_preset_to_apo(&bypassed);
        let journal = Journal {
            output_path: path.clone(),
            pending: Snapshot {
                preset: bypassed,
                output: bypassed_output.clone(),
            },
            previous: Some(Snapshot {
                preset: previous,
                output: previous_output.clone(),
            }),
        };
        let bytes = serde_json::to_vec(&journal).unwrap();
        let before_write = matching_snapshot(&path, previous_output.as_bytes(), &bytes).unwrap();
        assert!(before_write.preset.enabled);
        let after_write = matching_snapshot(&path, bypassed_output.as_bytes(), &bytes).unwrap();
        assert!(!after_write.preset.enabled);
        assert_eq!(after_write.preset.preamp, -4.0);
        assert!(matching_snapshot(&path, b"externally changed", &bytes).is_none());
    }
}
