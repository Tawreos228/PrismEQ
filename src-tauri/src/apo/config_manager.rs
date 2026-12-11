mod include_graph;

use crate::apo::devices;
use crate::apo::peace_parser::decode_bytes;
use crate::apo::types::{ApoRouting, ApoStatus};
use crate::atomic_file::write_replace_checked;
use include_graph::{inspect, Graph};
use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind, Read};
use std::path::{Path, PathBuf};

const DISABLED_PREFIX: &str = "# PrismEQ disabled: ";
const MAX_CONFIG_BYTES: u64 = 2 * 1024 * 1024;

fn registry_path(_name: &str) -> Option<PathBuf> {
    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};
        use winreg::RegKey;
        let key = RegKey::predef(HKEY_LOCAL_MACHINE)
            .open_subkey_with_flags("SOFTWARE\\EqualizerAPO", KEY_READ | KEY_WOW64_64KEY)
            .ok()?;
        let value: String = key.get_value(_name).ok()?;
        let path = PathBuf::from(value.trim());
        return path.is_absolute().then_some(path);
    }
    #[cfg(not(windows))]
    None
}

pub fn detect_apo_dir() -> PathBuf {
    registry_path("InstallPath").unwrap_or_else(|| PathBuf::from(r"C:\Program Files\EqualizerAPO"))
}

pub fn get_config_dir() -> PathBuf {
    registry_path("ConfigPath").unwrap_or_else(|| detect_apo_dir().join("config"))
}

fn peace_is_installed(config_dir: &Path) -> bool {
    ["Peace.exe", "Peace64.exe"]
        .iter()
        .any(|name| config_dir.join(name).is_file())
}

#[cfg(windows)]
fn is_dir_writable(dir: &Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_ADD_FILE, FILE_FLAG_BACKUP_SEMANTICS, FILE_SHARE_DELETE, FILE_SHARE_READ,
        FILE_SHARE_WRITE,
    };

    dir.is_dir()
        && OpenOptions::new()
            .access_mode(FILE_ADD_FILE)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
            .open(dir)
            .is_ok()
}

#[cfg(not(windows))]
fn is_dir_writable(dir: &Path) -> bool {
    fs::metadata(dir).is_ok_and(|metadata| metadata.is_dir() && !metadata.permissions().readonly())
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Managed {
    Prism,
    Peace,
}

impl Managed {
    fn filename(self) -> &'static str {
        match self {
            Self::Prism => "prism_eq.txt",
            Self::Peace => "peace.txt",
        }
    }
}

enum ConfigEncoding {
    Utf8,
    Utf8Bom,
    Utf16Le,
    Utf16Be,
    Ansi,
}

impl ConfigEncoding {
    fn detect(bytes: &[u8]) -> Self {
        if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
            Self::Utf8Bom
        } else if bytes.starts_with(&[0xFF, 0xFE]) {
            Self::Utf16Le
        } else if bytes.starts_with(&[0xFE, 0xFF]) {
            Self::Utf16Be
        } else if std::str::from_utf8(bytes).is_ok() {
            Self::Utf8
        } else {
            Self::Ansi
        }
    }

    fn encode(&self, content: &str) -> Result<Vec<u8>, String> {
        match self {
            Self::Utf8 => Ok(content.as_bytes().to_vec()),
            Self::Utf8Bom => Ok([&[0xEF, 0xBB, 0xBF], content.as_bytes()].concat()),
            Self::Utf16Le | Self::Utf16Be => {
                let little = matches!(self, Self::Utf16Le);
                let mut bytes = if little {
                    vec![0xFF, 0xFE]
                } else {
                    vec![0xFE, 0xFF]
                };
                for unit in content.encode_utf16() {
                    let encoded = if little {
                        unit.to_le_bytes()
                    } else {
                        unit.to_be_bytes()
                    };
                    bytes.extend_from_slice(&encoded);
                }
                Ok(bytes)
            }
            Self::Ansi => {
                let (encoded, _, errors) = encoding_rs::WINDOWS_1251.encode(content);
                if errors {
                    Err("Cannot preserve the encoding of Equalizer APO config.txt.".to_string())
                } else {
                    Ok(encoded.into_owned())
                }
            }
        }
    }
}

fn command(line: &str) -> Option<(&str, &str)> {
    let trimmed = line.trim().trim_start_matches('\u{feff}');
    if trimmed.starts_with('#') {
        return None;
    }
    let (name, value) = trimmed.split_once(':')?;
    Some((name.trim(), value.trim()))
}

fn include_path(parent: &Path, target: &str) -> PathBuf {
    let path = Path::new(target);
    if path.is_absolute() {
        path.to_owned()
    } else {
        parent.join(path)
    }
}

fn file_key(path: &Path) -> String {
    let path = fs::canonicalize(path)
        .or_else(|_| std::path::absolute(path))
        .unwrap_or_else(|_| path.to_owned());
    let name = path.to_string_lossy();
    if cfg!(windows) {
        name.trim_start_matches(r"\\?\")
            .replace('/', "\\")
            .to_lowercase()
    } else {
        name.into_owned()
    }
}

struct ManagedPaths {
    prism: String,
    peace: String,
}

impl ManagedPaths {
    fn new(config_dir: &Path) -> Self {
        Self {
            prism: file_key(&config_dir.join(Managed::Prism.filename())),
            peace: file_key(&config_dir.join(Managed::Peace.filename())),
        }
    }

    fn matches(&self, config_dir: &Path, target: &str) -> Option<Managed> {
        let key = file_key(&include_path(config_dir, target));
        self.matches_key(&key)
    }

    fn matches_key(&self, key: &str) -> Option<Managed> {
        if key == self.prism {
            Some(Managed::Prism)
        } else if key == self.peace {
            Some(Managed::Peace)
        } else {
            None
        }
    }
}

fn managed_line(line: &str, dir: &Path, paths: &ManagedPaths) -> Option<Managed> {
    match command(line) {
        Some(("Include", target)) if !target.is_empty() => paths.matches(dir, target),
        _ => None,
    }
}

#[derive(Default)]
struct Scope {
    device_scoped: bool,
    stage_explicit: bool,
    conditional_depth: usize,
}

impl Scope {
    fn restricted(&self) -> bool {
        self.device_scoped || self.stage_explicit || self.conditional_depth != 0
    }

    fn observe(&mut self, line: &str) -> Result<(), String> {
        match command(line) {
            Some(("Device", value)) => self.device_scoped = !value.eq_ignore_ascii_case("all"),
            Some(("Stage", _)) => self.stage_explicit = true,
            Some(("If", _)) => self.conditional_depth += 1,
            Some(("EndIf", _)) => {
                self.conditional_depth = self
                    .conditional_depth
                    .checked_sub(1)
                    .ok_or("Equalizer APO config.txt has an unmatched EndIf.")?;
            }
            _ => {}
        }
        Ok(())
    }
}

fn switch_config_txt(
    content: &str,
    dir: &Path,
    paths: &ManagedPaths,
    mode: &str,
) -> Result<String, String> {
    let selected = match mode {
        "prism" => Some(Managed::Prism),
        "peace" => Some(Managed::Peace),
        "off" => None,
        _ => return Err(format!("Invalid Equalizer APO mode '{mode}'.")),
    };

    let mut scope = Scope::default();
    let mut seen_prism = false;
    let mut seen_peace = false;
    let mut result = String::new();
    let mut legacy_slot = None;
    let mut owned_slot = None;
    let mut legacy_slots = 0;
    let mut owned_slots = 0;
    let mut first_disabled_pos = None;
    for line in content.split_inclusive('\n') {
        if let Some(managed) = managed_line(line, dir, paths) {
            let must_disable = Some(managed) != selected;
            let seen = match managed {
                Managed::Prism => &mut seen_prism,
                Managed::Peace => &mut seen_peace,
            };
            if *seen && (must_disable || Some(managed) == selected) {
                return Err(format!(
                    "Multiple active Includes for {} in config.txt.",
                    managed.filename()
                ));
            }
            *seen = true;
            if (must_disable || Some(managed) == selected) && scope.restricted() {
                return Err(format!("The Include for {} is inside a Device, Stage or If scope. Move it outside that scope before switching modes.", managed.filename()));
            }
            if must_disable {
                first_disabled_pos.get_or_insert(result.len());
                result.push_str(DISABLED_PREFIX);
            }
        } else if let Some(selected) = selected {
            if !scope.restricted() {
                let stripped = line.trim_start();
                if let Some(inner) = stripped.strip_prefix(DISABLED_PREFIX) {
                    if managed_line(inner, dir, paths) == Some(selected) {
                        owned_slot = Some((result.len(), line.len(), inner));
                        owned_slots += 1;
                    }
                } else if let Some(inner) = stripped.strip_prefix("# ") {
                    if managed_line(inner, dir, paths) == Some(selected) {
                        legacy_slot = Some((result.len(), line.len(), inner));
                        legacy_slots += 1;
                    }
                }
            }
        }
        result.push_str(line);
        scope.observe(line)?;
    }
    if scope.conditional_depth != 0 {
        return Err("Equalizer APO config.txt has an unclosed If.".to_string());
    }

    let selected_found = match selected {
        Some(Managed::Prism) => seen_prism,
        Some(Managed::Peace) => seen_peace,
        None => false,
    };
    if let Some(selected) = selected.filter(|_| !selected_found) {
        if owned_slots > 1 || (owned_slots == 0 && legacy_slots > 1) {
            return Err(format!(
                "Multiple inactive Includes for {} in config.txt.",
                selected.filename()
            ));
        }
        if let Some((start, len, inner)) = owned_slot.or(legacy_slot) {
            result.replace_range(start..start + len, inner);
        } else {
            let line_ending = if content.contains("\r\n") {
                "\r\n"
            } else {
                "\n"
            };
            let new_line = format!("Include: {}{line_ending}", selected.filename());
            if let Some(pos) = first_disabled_pos {
                result.insert_str(pos, &new_line);
            } else {
                if scope.restricted() {
                    return Err("Cannot append a PrismEQ or Peace Include after a Device or Stage restriction in config.txt.".to_string());
                }
                if !result.is_empty() && !result.ends_with('\n') {
                    result.push_str(line_ending);
                }
                result.push_str(&new_line);
            }
        }
    }
    Ok(result)
}

pub fn get_apo_status() -> ApoStatus {
    let apo_dir = detect_apo_dir();
    let config_dir = get_config_dir();
    status_for(&apo_dir, &config_dir)
}

fn status_for(apo_dir: &Path, config_dir: &Path) -> ApoStatus {
    let master_path = config_dir.join("config.txt");
    let (config_txt_content, graph) = match read_config(&master_path) {
        Ok(bytes) => {
            let content = bytes.as_deref().map(decode_bytes).unwrap_or_default();
            let graph = inspect(
                &master_path,
                &content,
                bytes,
                &ManagedPaths::new(config_dir),
                None,
            );
            (content, graph)
        }
        Err(error) => {
            let mut graph = Graph::default();
            graph
                .problems
                .push(format!("Could not read {}: {error}", master_path.display()));
            (String::new(), graph)
        }
    };
    let routing_warnings = graph.warnings();
    ApoStatus {
        installed: config_dir.is_dir() && apo_dir.join("EqualizerAPO.dll").is_file(),
        apo_dir: apo_dir.to_string_lossy().into_owned(),
        config_dir: config_dir.to_string_lossy().into_owned(),
        writable: is_dir_writable(config_dir),
        prism_active: graph.prism.reachable > 0,
        peace_active: graph.peace.reachable > 0,
        prism_routing: graph.prism.status(),
        peace_routing: graph.peace.status(),
        peace_installed: peace_is_installed(&config_dir),
        playback_apo_registered: devices::any_playback_registered(),
        other_includes: graph.other_includes,
        config_txt_content,
        has_other_processing: graph.has_other_processing,
        routing_warnings,
    }
}

fn read_config(path: &Path) -> io::Result<Option<Vec<u8>>> {
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    let mut bytes = Vec::new();
    file.take(MAX_CONFIG_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_CONFIG_BYTES {
        return Err(io::Error::other("APO configuration file exceeds 2 MiB."));
    }
    Ok(Some(bytes))
}

fn read_master(path: &Path) -> Result<Option<Vec<u8>>, String> {
    read_config(path).map_err(|error| format!("Failed to read {}: {error}", path.display()))
}

fn check_owned_path(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() => Err(io::Error::other(format!(
            "Refusing to replace symbolic-link APO file {}.",
            path.display()
        ))),
        Ok(_) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

fn master_text(bytes: &[u8]) -> Result<(ConfigEncoding, String), String> {
    let encoding = ConfigEncoding::detect(bytes);
    let content = decode_bytes(bytes);
    if encoding.encode(&content)? != bytes {
        return Err(
            "Cannot inspect or edit Equalizer APO config.txt without changing its encoding."
                .to_string(),
        );
    }
    Ok((encoding, content))
}

pub struct PreparedPrismWrite {
    current: Graph,
    generated: Graph,
    pub target: PathBuf,
    pub original_output: Option<Vec<u8>>,
}

impl PreparedPrismWrite {
    pub fn verify_unchanged(&self) -> io::Result<()> {
        check_owned_path(&self.target)?;
        self.current.verify_unchanged(None)?;
        self.generated.verify_unchanged(None)?;
        if read_config(&self.target)? != self.original_output {
            return Err(io::Error::other(
                "prism_eq.txt was changed by another program. Try again.",
            ));
        }
        Ok(())
    }
}

pub fn prepare_prism_write(config_dir: &Path, output: &str) -> Result<PreparedPrismWrite, String> {
    if output.len() as u64 > MAX_CONFIG_BYTES {
        return Err("The generated PrismEQ config exceeds 2 MiB.".into());
    }
    let master_path = config_dir.join("config.txt");
    let master_bytes = read_master(&master_path)?;
    let (_, content) = master_text(master_bytes.as_deref().unwrap_or_default())?;
    let paths = ManagedPaths::new(config_dir);
    let target = config_dir.join(Managed::Prism.filename());
    check_owned_path(&target).map_err(|error| error.to_string())?;
    let original_output = read_master(&target)?;
    let current = inspect(&master_path, &content, master_bytes.clone(), &paths, None);
    current.ensure_inspected()?;
    if current.prism.indirect || current.prism.restricted || current.prism.references > 1 {
        return Err("PrismEQ cannot safely write while prism_eq.txt has indirect, duplicate or scoped routing.".into());
    }
    if current.prism.references > 0 && current.peace.references > 0 {
        return Err("PrismEQ and Peace are both routed. Select one APO mode before editing the live preset.".into());
    }

    // Inspect the editable file in its actual directory, even when it is currently detached.
    let generated = inspect(
        &master_path,
        "Include: prism_eq.txt",
        master_bytes,
        &paths,
        Some(output),
    );
    generated.ensure_inspected()?;
    if generated.prism.references != 1 || generated.peace.references != 0 {
        return Err(
            "PrismEQ commands cannot include prism_eq.txt or peace.txt directly or indirectly."
                .into(),
        );
    }
    Ok(PreparedPrismWrite {
        current,
        generated,
        target,
        original_output,
    })
}

pub struct PreparedMode {
    config_dir: PathBuf,
    master_path: PathBuf,
    original: Option<Vec<u8>>,
    updated: Vec<u8>,
    current: Graph,
    desired: Graph,
    generated_prism: Option<Vec<u8>>,
}

impl PreparedMode {
    fn verify_unchanged(&self) -> io::Result<()> {
        let prism_path = self.config_dir.join(Managed::Prism.filename());
        let replaced = self.generated_prism.as_ref().map(|_| prism_path.as_path());
        self.current.verify_unchanged(replaced)?;
        self.desired.verify_unchanged(replaced)?;
        if let Some(expected) = &self.generated_prism {
            if read_config(&prism_path)?.as_ref() != Some(expected) {
                return Err(io::Error::other(
                    "The staged PrismEQ config changed before activation.",
                ));
            }
        }
        Ok(())
    }

    pub fn commit(self) -> Result<ApoStatus, String> {
        if self.original.as_deref().unwrap_or_default() != self.updated.as_slice() {
            if let Some(bytes) = &self.original {
                let backup = self.config_dir.join("config.prismeq.bak");
                write_replace_checked(&backup, bytes, || {
                    check_owned_path(&backup)?;
                    self.verify_unchanged()
                })
                .map_err(|error| {
                    format!("Failed to back up {}: {error}", self.master_path.display())
                })?;
            }
            write_replace_checked(&self.master_path, &self.updated, || {
                check_owned_path(&self.master_path)?;
                self.verify_unchanged()
            })
            .map_err(|error| format!("Failed to update {}: {error}", self.master_path.display()))?;
        } else {
            self.verify_unchanged().map_err(|error| error.to_string())?;
        }
        Ok(status_for(&detect_apo_dir(), &self.config_dir))
    }
}

pub fn prepare_mode(
    config_dir: &Path,
    mode: &str,
    generated_prism: Option<&str>,
) -> Result<PreparedMode, String> {
    let mode = mode.trim().to_ascii_lowercase();
    if !config_dir.is_dir() {
        return Err(format!(
            "Equalizer APO config directory not found at {}",
            config_dir.display()
        ));
    }
    let master_path = config_dir.join("config.txt");
    let original = read_master(&master_path)?;
    let (encoding, content) = master_text(original.as_deref().unwrap_or_default())?;
    let paths = ManagedPaths::new(config_dir);
    let current = inspect(&master_path, &content, original.clone(), &paths, None);
    let updated = switch_config_txt(&content, config_dir, &paths, &mode)?;
    if updated != content {
        check_owned_path(&master_path).map_err(|error| error.to_string())?;
    }
    let desired = inspect(
        &master_path,
        &updated,
        original.clone(),
        &paths,
        generated_prism,
    );
    desired.ensure_inspected()?;
    let desired_routes = (desired.prism.status(), desired.peace.status());
    let expected_routes = match mode.as_str() {
        "prism" => (ApoRouting::Direct, ApoRouting::None),
        "peace" => (ApoRouting::None, ApoRouting::Direct),
        "off" => (ApoRouting::None, ApoRouting::None),
        _ => return Err(format!("Invalid Equalizer APO mode '{mode}'.")),
    };
    if desired_routes != expected_routes {
        let explanation = desired.warnings().join(" ");
        return Err(format!("Cannot switch to {mode}: the resulting APO configuration does not exclusively route to that mode. {explanation}"));
    }
    Ok(PreparedMode {
        config_dir: config_dir.to_owned(),
        master_path,
        original,
        updated: encoding.encode(&updated)?,
        current,
        desired,
        generated_prism: generated_prism.map(|generated| generated.as_bytes().to_vec()),
    })
}

pub fn set_apo_mode(mode: &str) -> Result<ApoStatus, String> {
    prepare_mode(&get_config_dir(), mode, None)?.commit()
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("prismeq-routing-{}", Uuid::new_v4()));
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }

        fn write(&self, name: &str, content: &str) {
            fs::write(self.0.join(name), content).unwrap();
        }

        fn read(&self, name: &str) -> String {
            fs::read_to_string(self.0.join(name)).unwrap()
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            for entry in fs::read_dir(&self.0).unwrap().flatten() {
                let _ = fs::remove_file(entry.path());
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    fn switch(content: &str, mode: &str) -> Result<String, String> {
        let cwd = std::env::current_dir().unwrap();
        switch_config_txt(content, &cwd, &ManagedPaths::new(&cwd), mode)
    }

    #[test]
    fn switch_preserves_unmanaged_lines_and_previous_position() {
        let original = "Preamp: -1 dB\r\nInclude: peace.txt\r\nInclude: custom_room.txt\n# end";
        let prism = switch(original, "prism").unwrap();
        assert_eq!(prism, "Preamp: -1 dB\r\nInclude: prism_eq.txt\r\n# PrismEQ disabled: Include: peace.txt\r\nInclude: custom_room.txt\n# end");
        let peace = switch(&prism, "peace").unwrap();
        assert_eq!(peace, "Preamp: -1 dB\r\n# PrismEQ disabled: Include: prism_eq.txt\r\nInclude: peace.txt\r\nInclude: custom_room.txt\n# end");
    }

    #[test]
    fn switch_rejects_restricted_include() {
        assert!(switch("Device: Speakers\nInclude: peace.txt\n", "prism").is_err());
        assert!(switch("Stage: pre-mix\n", "prism").is_err());
    }

    #[test]
    fn peace_detection_requires_the_application() {
        let directory = Fixture::new();
        let config = &directory.0;
        for name in ["peace.txt", "PeaceSetup.exe"] {
            std::fs::write(config.join(name), "").unwrap();
        }
        assert!(!peace_is_installed(config.as_path()));
        for name in ["Peace.exe", "Peace64.exe"] {
            let executable = config.join(name);
            std::fs::write(&executable, "").unwrap();
            assert!(peace_is_installed(config.as_path()));
            std::fs::remove_file(executable).unwrap();
        }
    }

    #[test]
    fn switch_rejects_invalid_mode() {
        assert!(switch("Include: peace.txt\n", "invalid").is_err());
    }

    #[test]
    fn utf16_encoding_round_trips() {
        let content = "# Наушники\r\nInclude: peace.txt\r\n";
        for encoding in [ConfigEncoding::Utf16Le, ConfigEncoding::Utf16Be] {
            let bytes = encoding.encode(content).unwrap();
            assert_eq!(decode_bytes(&bytes), content);
        }
    }

    #[test]
    fn existing_peace_cannot_route_to_the_prism_file_being_staged() {
        let fixture = Fixture::new();
        fixture.write("config.txt", "Include: peace.txt\n");
        fixture.write("peace.txt", "Include: room.txt\n");
        fixture.write("room.txt", "Include: prism_eq.txt\n");
        fixture.write("prism_eq.txt", "Preamp: -1 dB\n");
        let status = status_for(&fixture.0, &fixture.0);
        assert_eq!(status.peace_routing, ApoRouting::Direct);
        assert_eq!(status.prism_routing, ApoRouting::Indirect);
        assert!(prepare_prism_write(&fixture.0, "Preamp: -2 dB\n").is_err());
        assert_eq!(fixture.read("prism_eq.txt"), "Preamp: -1 dB\n");
    }

    #[test]
    fn proposed_prism_output_cannot_route_to_peace_indirectly() {
        let fixture = Fixture::new();
        fixture.write("config.txt", "Include: peace.txt\n");
        fixture.write("peace.txt", "Preamp: -1 dB\n");
        fixture.write("room.txt", "Include: peace.txt\n");
        let output = "Include: room.txt\n";
        assert!(prepare_prism_write(&fixture.0, output).is_err());
        assert!(prepare_mode(&fixture.0, "prism", Some(output)).is_err());
        assert!(!fixture.0.join("prism_eq.txt").exists());
    }

    #[test]
    fn mode_switch_checks_dependencies_after_staging_and_keeps_unrelated_filters() {
        let fixture = Fixture::new();
        let original = "Include: room.txt\nInclude: peace.txt\n";
        fixture.write("config.txt", original);
        fixture.write("room.txt", "Preamp: -1 dB\n");
        fixture.write("peace.txt", "Preamp: -2 dB\n");
        let output = "Preamp: -3 dB\n";
        let plan = prepare_mode(&fixture.0, "prism", Some(output)).unwrap();
        fixture.write("prism_eq.txt", output);
        fixture.write("room.txt", "Include: peace.txt\n");
        assert!(plan.commit().is_err());
        assert_eq!(fixture.read("config.txt"), original);
        fixture.write("room.txt", "Preamp: -1 dB\n");
        let status = prepare_mode(&fixture.0, "prism", Some(output))
            .unwrap()
            .commit()
            .unwrap();
        assert_eq!(status.prism_routing, ApoRouting::Direct);
        assert_eq!(status.peace_routing, ApoRouting::None);
        assert!(status.has_other_processing);
        let status = prepare_mode(&fixture.0, "off", None)
            .unwrap()
            .commit()
            .unwrap();
        assert_eq!(status.prism_routing, ApoRouting::None);
        assert_eq!(status.peace_routing, ApoRouting::None);
        assert!(status.config_txt_content.starts_with("Include: room.txt\n"));
    }
}
