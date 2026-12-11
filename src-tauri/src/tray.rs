use crate::active_session;
use crate::updates::installation_in_progress;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

static EXITING: AtomicBool = AtomicBool::new(false);
static OPENING: AtomicBool = AtomicBool::new(false);
const TRAY_ID: &str = "prism-eq-tray";

pub fn is_exiting() -> bool {
    EXITING.load(Ordering::SeqCst)
}

fn show_error(app: &AppHandle, message: impl Into<String>) {
    app.dialog()
        .message(message.into())
        .title("PrismEQ")
        .kind(MessageDialogKind::Error)
        .show(|_| {});
}

pub fn show_or_create_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }

    if OPENING.swap(true, Ordering::SeqCst) {
        return;
    }

    // On Windows, building a WebView2 window inside the tray event handler can deadlock.
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = (|| {
            let config = app
                .config()
                .app
                .windows
                .iter()
                .find(|config| config.label == "main")
                .ok_or("Missing configuration for the PrismEQ window.")?;
            let window = WebviewWindowBuilder::from_config(&app, config)
                .and_then(WebviewWindowBuilder::build)
                .map_err(|error| error.to_string())?;
            window
                .show()
                .and_then(|_| window.set_focus())
                .map_err(|error| error.to_string())
        })();
        OPENING.store(false, Ordering::SeqCst);
        if let Err(error) = result {
            show_error(&app, error);
        }
    });
}

fn toggle_bypass_from_tray(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if installation_in_progress(&app) {
            return;
        }
        match active_session::toggle_bypass() {
            Ok(preset) => {
                let _ = app.emit("tray-bypass-changed", preset);
            }
            Err(error)
                if app.get_webview_window("main").is_some() && !OPENING.load(Ordering::SeqCst) =>
            {
                let _ = app.emit("tray-bypass-error", error);
            }
            Err(error) => show_error(&app, error),
        }
    });
}

pub fn restore_after_failed_update(app: &AppHandle) {
    if app.tray_by_id(TRAY_ID).is_some() {
        return;
    }

    let restored_app = app.clone();
    let _ = app.run_on_main_thread(move || {
        if restored_app.tray_by_id(TRAY_ID).is_none() {
            let _ = setup_tray(&restored_app);
        }
        show_or_create_main_window(&restored_app);
    });
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "open", "Открыть PrismEQ", true, None::<&str>)?;
    let bypass_item = MenuItem::with_id(
        app,
        "toggle_bypass",
        "Вкл / Выкл эквалайзер",
        true,
        None::<&str>,
    )?;
    let quit_item = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&open_item, &bypass_item, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("PrismEQ — Equalizer APO")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_or_create_main_window(app),
            "toggle_bypass" => toggle_bypass_from_tray(app),
            "quit" if !installation_in_progress(app) => {
                EXITING.store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_or_create_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}
