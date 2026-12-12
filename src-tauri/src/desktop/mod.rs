//! Desktop integration: system tray, close-to-tray and native background notifications.
//!
//! Double-alert policy: the frontend already raises in-app toasts (connection drops in
//! `EventBridge`, threshold crossings for the active server in `HealthWatcher`). Native
//! notifications are therefore only shown while the main window is hidden, minimized or
//! not focused. While the user is looking at DUI, alerts are consumed silently (the
//! in-app UI is the source of truth), so the same episode never pops up twice.

pub mod alerts;
mod tray;
pub mod watcher;

use crate::core::state::AppState;
use crate::database::repo::settings;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager, Window};
use tauri_plugin_notification::NotificationExt;

pub const CLOSE_TO_TRAY: &str = "app.closeToTray";
pub const DESKTOP_NOTIFICATIONS: &str = "notifications.desktop";
const TRAY_HINT_SHOWN: &str = "app.trayHintShown";
const MAIN_WINDOW: &str = "main";

/// Set once a real quit was requested, so close events are no longer turned into hides.
static QUITTING: AtomicBool = AtomicBool::new(false);

/// Install the tray icon and start the background watcher. Call after `AppState` is managed.
pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let state = app.state::<AppState>();
    tray::install(app, state.db.clone(), state.conn.clone())?;
    watcher::Watcher::new(app.clone(), state.db.clone(), state.conn.clone()).start();
    Ok(())
}

/// True when the user is looking at the main window (visible, not minimized, focused).
fn window_attended(app: &AppHandle) -> bool {
    app.get_webview_window(MAIN_WINDOW).is_some_and(|w| {
        w.is_visible().unwrap_or(false)
            && !w.is_minimized().unwrap_or(false)
            && w.is_focused().unwrap_or(false)
    })
}

fn show_native(app: &AppHandle, title: &str, body: &str) {
    if let Err(e) = app.notification().builder().title(title).body(body).show() {
        log::warn!("bildirim gösterilemedi: {e}");
    }
}

/// Deliver a background alert: native notification unless the window is attended.
pub fn deliver(app: &AppHandle, title: &str, body: &str) {
    if window_attended(app) {
        log::info!("uyarı (pencere açık, yalnızca uygulama içi): {title}");
        return;
    }
    show_native(app, title, body);
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Quit for real: close every SSH session cleanly, then exit.
pub fn quit(app: &AppHandle) {
    QUITTING.store(true, Ordering::SeqCst);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let conn = app.state::<AppState>().conn.clone();
        conn.disconnect_all().await;
        app.exit(0);
    });
}

/// Handle a close request on a window. Returns true when the close must be prevented
/// (the window was hidden to the tray instead).
pub fn hide_on_close(window: &Window) -> bool {
    if QUITTING.load(Ordering::SeqCst) || window.label() != MAIN_WINDOW {
        return false;
    }
    let db = window.state::<AppState>().db.clone();
    let s = db.with(settings::all).unwrap_or_default();
    if !alerts::bool_setting(&s, CLOSE_TO_TRAY, true) {
        return false;
    }
    let _ = window.hide();
    if !alerts::bool_setting(&s, TRAY_HINT_SHOWN, false)
        && alerts::bool_setting(&s, DESKTOP_NOTIFICATIONS, true)
    {
        let _ = db.with(|c| settings::set(c, TRAY_HINT_SHOWN, &serde_json::Value::Bool(true)));
        show_native(
            window.app_handle(),
            "DUI arka planda çalışıyor",
            "Pencere kapatıldı; DUI sistem tepsisinde çalışmaya ve sunucuları izlemeye devam ediyor. Tamamen kapatmak için tepsi menüsünden \"Çıkış\"ı seçin.",
        );
    }
    true
}
