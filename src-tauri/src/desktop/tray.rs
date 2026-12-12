//! System tray icon and menu: show window, one disabled status line per active server, quit.

use crate::database::repo::servers;
use crate::database::Db;
use crate::ssh::manager::{ConnState, ConnStatus};
use crate::ssh::ConnectionManager;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::AppHandle;

const TRAY_ID: &str = "dui-tray";
const REFRESH: Duration = Duration::from_secs(3);

fn state_label(s: ConnState) -> &'static str {
    match s {
        ConnState::Connected => "bağlı",
        ConnState::Connecting => "bağlanıyor",
        ConnState::Reconnecting => "yeniden bağlanıyor",
        ConnState::Error => "hata",
        ConnState::Disconnected => "bağlı değil",
    }
}

/// Menu lines for servers that are not plainly disconnected, sorted by name.
pub(super) fn server_lines(
    statuses: &[ConnStatus],
    names: &HashMap<String, String>,
) -> Vec<String> {
    let mut v: Vec<String> = statuses
        .iter()
        .filter(|s| s.state != ConnState::Disconnected)
        .map(|s| {
            let name = names.get(&s.server_id).unwrap_or(&s.server_id);
            format!("{name}: {}", state_label(s.state))
        })
        .collect();
    v.sort();
    v
}

fn build_menu(app: &AppHandle, lines: &[String]) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::new(app)?;
    menu.append(&MenuItem::with_id(
        app,
        "show",
        "DUI'yi göster",
        true,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    if lines.is_empty() {
        menu.append(&MenuItem::new(
            app,
            "Bağlı sunucu yok",
            false,
            None::<&str>,
        )?)?;
    }
    for l in lines {
        menu.append(&MenuItem::new(app, l, false, None::<&str>)?)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        "quit",
        "Çıkış",
        true,
        None::<&str>,
    )?)?;
    Ok(menu)
}

pub(super) fn install(
    app: &AppHandle,
    db: Arc<Db>,
    conn: Arc<ConnectionManager>,
) -> tauri::Result<()> {
    let mut b = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("DUI")
        .menu(&build_menu(app, &[])?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            "show" => super::show_main(app),
            "quit" => super::quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = ev
            {
                super::show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    let tray = b.build(app)?;

    // Keep the status lines current; rebuild the menu only when they change.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut last: Vec<String> = Vec::new();
        loop {
            tokio::time::sleep(REFRESH).await;
            let names: HashMap<String, String> = db
                .with(servers::list)
                .unwrap_or_default()
                .into_iter()
                .map(|p| (p.id, p.name))
                .collect();
            let lines = server_lines(&conn.statuses(), &names);
            if lines == last {
                continue;
            }
            match build_menu(&app, &lines) {
                Ok(menu) => {
                    if let Err(e) = tray.set_menu(Some(menu)) {
                        log::warn!("tepsi menüsü güncellenemedi: {e}");
                    }
                    let tip = if lines.is_empty() {
                        "DUI".to_string()
                    } else {
                        format!("DUI · {} sunucu", lines.len())
                    };
                    let _ = tray.set_tooltip(Some(tip));
                    last = lines;
                }
                Err(e) => log::warn!("tepsi menüsü oluşturulamadı: {e}"),
            }
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn st(id: &str, state: ConnState) -> ConnStatus {
        ConnStatus {
            server_id: id.into(),
            state,
            latency_ms: Some(5),
            message: None,
        }
    }

    #[test]
    fn lines_skip_disconnected_and_use_names() {
        let names = HashMap::from([("a".to_string(), "web".to_string())]);
        let lines = server_lines(
            &[
                st("a", ConnState::Connected),
                st("b", ConnState::Reconnecting),
                st("c", ConnState::Disconnected),
            ],
            &names,
        );
        assert_eq!(lines, ["b: yeniden bağlanıyor", "web: bağlı"]);
    }
}
