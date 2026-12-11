use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Config, Error, Update, UpdaterExt};
use uuid::Uuid;

const IDLE: u8 = 0;
const CHECKING: u8 = 1;
const INSTALLING: u8 = 2;
const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(180);
const PROGRESS_INTERVAL: Duration = Duration::from_millis(100);

#[derive(Default)]
pub struct Updates {
    operation: AtomicU8,
    offer: Mutex<Option<CachedOffer>>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct RegisteredInstall {
    executable: PathBuf,
    directory: PathBuf,
}

struct CachedOffer {
    token: Uuid,
    update: Update,
    location: RegisteredInstall,
}

struct Operation<'a>(&'a AtomicU8);

impl Drop for Operation<'_> {
    fn drop(&mut self) {
        self.0.store(IDLE, Ordering::Release);
    }
}

impl Updates {
    fn begin(&self, operation: u8) -> Result<Operation<'_>, String> {
        self.operation
            .compare_exchange(IDLE, operation, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "updateBusy".to_string())?;
        Ok(Operation(&self.operation))
    }
}

pub fn installation_in_progress(app: &AppHandle) -> bool {
    app.try_state::<Updates>()
        .is_some_and(|updates| updates.operation.load(Ordering::Acquire) == INSTALLING)
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
enum Availability {
    Unconfigured,
    Portable,
    Current,
    Available,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheck {
    status: Availability,
    current_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    offer: Option<UpdateOffer>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateOffer {
    token: String,
    version: String,
    current_version: String,
    notes: Option<String>,
    date: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress<'a> {
    token: &'a str,
    phase: &'static str,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
}

fn updater_is_configured(value: Option<&serde_json::Value>) -> bool {
    let Some(value) = value else { return false };
    let Ok(config) = serde_json::from_value::<Config>(value.clone()) else {
        return false;
    };
    !config.pubkey.trim().is_empty()
        && !config.endpoints.is_empty()
        && config.endpoints.iter().all(|url| {
            url.scheme() == "https"
                && url.host().is_some()
                && url.username().is_empty()
                && url.password().is_none()
        })
        && config.require_signed_version
        && !config.allow_downgrades
        && !config.dangerous_insecure_transport_protocol
        && !config.dangerous_accept_invalid_certs
        && !config.dangerous_accept_invalid_hostnames
        && config.windows.as_ref().is_none_or(|windows| {
            windows.install_mode.nsis_args() == ["/P"] && windows.installer_args.is_empty()
        })
}

#[cfg(windows)]
fn registered_install(app: &AppHandle) -> Option<RegisteredInstall> {
    use std::fs;
    use std::path::{Component, Path};
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};
    use winreg::RegKey;

    let product = app.config().product_name.as_deref()?;
    let uninstall_key =
        format!("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{product}");
    let user = RegKey::predef(HKEY_CURRENT_USER);
    let current_executable = fs::canonicalize(std::env::current_exe().ok()?).ok()?;

    // The NSIS template records both the uninstall metadata and the location it will
    // reuse on update. Require both to match the currently running installation.
    [KEY_READ | KEY_WOW64_32KEY, KEY_READ | KEY_WOW64_64KEY]
        .into_iter()
        .find_map(|flags| {
            let uninstall = user.open_subkey_with_flags(&uninstall_key, flags).ok()?;
            let publisher: String = uninstall.get_value("Publisher").ok()?;
            if !matches!(
                Path::new(&publisher)
                    .components()
                    .collect::<Vec<_>>()
                    .as_slice(),
                [Component::Normal(_)]
            ) {
                return None;
            }
            let location_key = format!("Software\\{publisher}\\{product}");
            let old_location = user.open_subkey_with_flags(&location_key, flags).ok()?;
            let directory: String = uninstall.get_value("InstallLocation").ok()?;
            let installer_directory: String = old_location.get_value("").ok()?;
            let uninstall_exe: String = uninstall.get_value("UninstallString").ok()?;
            let binary: String = uninstall.get_value("MainBinaryName").ok()?;
            let mut binary_parts = Path::new(&binary).components();
            if !matches!(binary_parts.next(), Some(Component::Normal(_)))
                || binary_parts.next().is_some()
            {
                return None;
            }
            let absolute = |value: &str| {
                let path = Path::new(value.trim().trim_matches('"'));
                path.is_absolute()
                    .then(|| fs::canonicalize(path).ok())
                    .flatten()
            };
            let directory = absolute(&directory)?;
            let actual_installer_directory = absolute(&installer_directory)?;
            let registered_uninstaller = absolute(&uninstall_exe)?;
            let expected_uninstaller = fs::canonicalize(directory.join("uninstall.exe")).ok()?;
            let executable = fs::canonicalize(directory.join(binary)).ok()?;
            if directory == actual_installer_directory
                && registered_uninstaller == expected_uninstaller
                && executable == current_executable
                && executable.parent() == Some(directory.as_path())
                && registered_uninstaller.parent() == Some(directory.as_path())
            {
                Some(RegisteredInstall {
                    executable,
                    directory,
                })
            } else {
                None
            }
        })
}

#[cfg(not(windows))]
fn registered_install(_app: &AppHandle) -> Option<RegisteredInstall> {
    None
}

#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    updates: State<'_, Updates>,
) -> Result<UpdateCheck, String> {
    let _operation = updates.begin(CHECKING)?;
    let current_version = app.package_info().version.to_string();
    let unavailable = |status| UpdateCheck {
        status,
        current_version: current_version.clone(),
        offer: None,
    };

    if !updater_is_configured(app.config().plugins.0.get("updater")) {
        return Ok(unavailable(Availability::Unconfigured));
    }
    let Some(location) = registered_install(&app) else {
        return Ok(unavailable(Availability::Portable));
    };
    let updater = app
        .updater_builder()
        .timeout(CHECK_TIMEOUT)
        .configure_client(|client| {
            client
                .https_only(true)
                .connect_timeout(Duration::from_secs(10))
        })
        .build()
        .map_err(|error| format!("updateCheckFailed: {error}"))?;

    let update = tokio::time::timeout(CHECK_TIMEOUT, updater.check())
        .await
        .map_err(|_| "updateCheckFailed: the update check timed out".to_string())?
        .map_err(|error| match error {
            Error::ReleaseNotFound => "feedUnavailable".to_string(),
            _ => format!("updateCheckFailed: {error}"),
        })?;

    let mut cached = updates
        .offer
        .lock()
        .map_err(|_| "updateUnavailable".to_string())?;
    *cached = None;
    let Some(mut update) = update else {
        return Ok(unavailable(Availability::Current));
    };
    if update.download_url.scheme() != "https"
        || update.download_url.host().is_none()
        || !update.download_url.username().is_empty()
        || update.download_url.password().is_some()
    {
        return Err("insecureUpdateUrl".to_string());
    }
    update.timeout = Some(DOWNLOAD_TIMEOUT);
    let token = Uuid::new_v4();
    let offer = UpdateOffer {
        token: token.to_string(),
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        notes: update
            .body
            .as_ref()
            .map(|notes| notes.chars().take(16_384).collect()),
        date: update
            .raw_json
            .get("pub_date")
            .and_then(serde_json::Value::as_str)
            .map(str::to_owned),
    };
    *cached = Some(CachedOffer {
        token,
        update,
        location,
    });
    Ok(UpdateCheck {
        status: Availability::Available,
        current_version,
        offer: Some(offer),
    })
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    updates: State<'_, Updates>,
    token: String,
) -> Result<(), String> {
    let token_id = Uuid::parse_str(&token).map_err(|_| "updateTokenExpired".to_string())?;
    let _operation = updates.begin(INSTALLING)?;
    let (update, expected_location) = {
        let cached = updates
            .offer
            .lock()
            .map_err(|_| "updateUnavailable".to_string())?;
        let offered = cached
            .as_ref()
            .filter(|offered| offered.token == token_id)
            .ok_or("updateTokenExpired")?;
        (offered.update.clone(), offered.location.clone())
    };
    if registered_install(&app).as_ref() != Some(&expected_location) {
        return Err("updateInstallLocationChanged".to_string());
    }

    let mut downloaded_bytes = 0u64;
    let mut total_bytes = None;
    let mut last_emit = Instant::now();
    let emit = |phase: &'static str, downloaded_bytes: u64, total_bytes: Option<u64>| {
        let _ = app.emit(
            "prismeq-update-progress",
            Progress {
                token: &token,
                phase,
                downloaded_bytes,
                total_bytes,
            },
        );
    };
    emit("downloading", 0, None);
    let bytes = tokio::time::timeout(
        DOWNLOAD_TIMEOUT,
        update.download(
            |chunk_size, total| {
                downloaded_bytes = downloaded_bytes.saturating_add(chunk_size as u64);
                if total_bytes != total || last_emit.elapsed() >= PROGRESS_INTERVAL {
                    emit("downloading", downloaded_bytes, total);
                    last_emit = Instant::now();
                }
                total_bytes = total;
            },
            || {},
        ),
    )
    .await
    .map_err(|_| "updateDownloadFailed: the download timed out".to_string())?
    .map_err(|error| format!("updateDownloadFailed: {error}"))?;

    if !bytes.starts_with(b"MZ") {
        return Err("updateInstallFailed: expected a Windows NSIS executable".to_string());
    }
    if registered_install(&app).as_ref() != Some(&expected_location) {
        return Err("updateInstallLocationChanged".to_string());
    }
    emit("installing", downloaded_bytes, total_bytes);
    let installed = tauri::async_runtime::spawn_blocking(move || update.install(bytes))
        .await
        .map_err(|error| format!("updateInstallFailed: {error}"))
        .and_then(|result| result.map_err(|error| format!("updateInstallFailed: {error}")));
    if installed.is_err() {
        crate::tray::restore_after_failed_update(&app);
    }
    installed
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn updater_requires_https_and_artifact_version_binding() {
        assert!(!updater_is_configured(None));
        let valid = json!({
            "pubkey": "public-key-for-config-test",
            "endpoints": ["https://updates.example.com/latest.json"],
            "requireSignedVersion": true,
            "windows": { "installMode": "passive" }
        });
        assert!(updater_is_configured(Some(&valid)));

        for (field, unsafe_value) in [
            ("requireSignedVersion", json!(false)),
            ("allowDowngrades", json!(true)),
            ("dangerousAcceptInvalidCerts", json!(true)),
            ("dangerousAcceptInvalidHostnames", json!(true)),
            (
                "endpoints",
                json!(["http://updates.example.com/latest.json"]),
            ),
            (
                "endpoints",
                json!(["https://user@updates.example.com/latest.json"]),
            ),
            ("windows", json!({ "installMode": "quiet" })),
            (
                "windows",
                json!({ "installMode": "passive", "installerArgs": ["/S"] }),
            ),
        ] {
            let mut config = valid.clone();
            config[field] = unsafe_value;
            assert!(!updater_is_configured(Some(&config)), "{field}");
        }
    }

    #[test]
    fn only_one_operation_can_hold_an_update_offer() {
        let updates = Updates::default();
        let check = updates.begin(CHECKING).unwrap();
        assert!(updates.begin(CHECKING).is_err());
        assert!(updates.begin(INSTALLING).is_err());
        drop(check);
        assert!(updates.begin(INSTALLING).is_ok());
    }
}
