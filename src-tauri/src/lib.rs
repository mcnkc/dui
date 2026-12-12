//! DUI — desktop Linux server management client (Tauri 2 backend).

pub mod ai;
pub mod commands;
pub mod core;
pub mod database;
pub mod deployment;
pub mod desktop;
pub mod models;
pub mod monitoring;
pub mod network;
pub mod pm2;
pub mod security;
pub mod sftp;
pub mod ssh;
pub mod system;
pub mod terminal;

use crate::core::events::{SharedEmitter, TauriEmitter};
use crate::core::state::AppState;
use std::sync::Arc;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let db =
                Arc::new(database::Db::open(&dir.join("dui.sqlite3")).map_err(|e| e.to_string())?);
            let _ = db.with(database::repo::deployments::fail_stale_runs);
            let emitter: SharedEmitter = Arc::new(TauriEmitter(app.handle().clone()));
            let conn = ssh::ConnectionManager::new(db.clone(), emitter.clone());
            let terminals = terminal::TerminalManager::new(conn.clone());
            let transfers = sftp::TransferManager::new(conn.clone(), db.clone(), emitter.clone());
            let tunnels = network::TunnelManager::new(conn.clone(), db.clone(), emitter.clone());
            tunnels.install_hooks();
            let monitor = Arc::new(monitoring::Monitor::new());
            let logs = monitoring::logs::LogStreams::new(conn.clone());
            let ai = ai::AiService::new(
                db.clone(),
                emitter.clone(),
                conn.clone(),
                monitor.clone(),
                transfers.clone(),
                tunnels.clone(),
            );
            app.manage(AppState {
                db,
                emitter,
                conn,
                terminals,
                transfers,
                tunnels,
                ai,
                monitor,
                logs,
                ops: Default::default(),
            });
            desktop::setup(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if desktop::hide_on_close(window) {
                    api.prevent_close();
                }
            }
            if let tauri::WindowEvent::Destroyed = event {
                let state = window.state::<AppState>();
                let conn = state.conn.clone();
                tauri::async_runtime::block_on(async move { conn.disconnect_all().await });
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::servers::servers_list,
            commands::servers::server_create,
            commands::servers::server_update,
            commands::servers::server_delete,
            commands::servers::server_set_favorite,
            commands::servers::server_set_ai_mode,
            commands::servers::server_connect,
            commands::servers::server_disconnect,
            commands::servers::connection_statuses,
            commands::servers::server_test,
            commands::servers::host_key_trust,
            commands::servers::known_hosts_list,
            commands::servers::known_host_remove,
            commands::servers::ssh_config_import_preview,
            commands::general::settings_all,
            commands::general::settings_set,
            commands::general::activity_list,
            commands::general::activity_clear,
            commands::general::snippets_list,
            commands::general::snippet_save,
            commands::general::snippet_delete,
            commands::general::command_assess,
            commands::general::command_run,
            commands::general::op_cancel,
            commands::general::local_home,
            commands::general::local_roots,
            commands::general::local_list,
            commands::general::local_parent,
            commands::general::local_checksum,
            commands::general::app_info,
            commands::files::remote_home,
            commands::files::remote_list,
            commands::files::remote_stat,
            commands::files::remote_read,
            commands::files::remote_write,
            commands::files::remote_mkdir,
            commands::files::remote_delete,
            commands::files::remote_rename,
            commands::files::remote_transfer_within,
            commands::files::remote_chmod,
            commands::files::remote_chown,
            commands::files::remote_symlink,
            commands::files::remote_compress,
            commands::files::remote_extract,
            commands::files::remote_search,
            commands::files::remote_dir_size,
            commands::files::remote_checksum,
            commands::files::remote_id_names,
            commands::files::transfers_list,
            commands::files::transfer_upload,
            commands::files::transfer_download,
            commands::files::transfer_pause,
            commands::files::transfer_resume,
            commands::files::transfer_cancel,
            commands::files::transfers_clear,
            commands::files::transfer_history,
            commands::terminal::terminal_open,
            commands::terminal::terminal_write,
            commands::terminal::terminal_resize,
            commands::terminal::terminal_close,
            commands::pm2::pm2_status,
            commands::pm2::pm2_action,
            commands::pm2::pm2_scale,
            commands::pm2::pm2_logs,
            commands::pm2::pm2_env,
            commands::pm2::pm2_create,
            commands::pm2::pm2_start_ecosystem,
            commands::pm2::pm2_global,
            commands::system::system_info,
            commands::system::system_disks,
            commands::system::system_meminfo,
            commands::system::system_set_hostname,
            commands::system::system_set_timezone,
            commands::system::system_timezones,
            commands::system::services_list,
            commands::system::service_action,
            commands::system::service_status,
            commands::system::service_logs,
            commands::system::cron_get,
            commands::system::cron_set,
            commands::system::users_list,
            commands::system::user_create,
            commands::system::user_delete,
            commands::system::user_add_group,
            commands::system::group_create,
            commands::system::packages_updates,
            commands::system::packages_operate,
            commands::system::packages_search,
            commands::monitoring::metrics_sample,
            commands::monitoring::processes_list,
            commands::monitoring::process_kill,
            commands::monitoring::logs_query,
            commands::monitoring::logs_stream_start,
            commands::monitoring::logs_stream_stop,
            commands::network::net_listening,
            commands::network::net_connections,
            commands::network::net_ping,
            commands::network::net_traceroute,
            commands::network::net_dns,
            commands::network::ufw_status,
            commands::network::ufw_set_enabled,
            commands::network::ufw_add,
            commands::network::ufw_delete,
            commands::network::tunnels_list,
            commands::network::tunnel_save,
            commands::network::tunnel_delete,
            commands::network::tunnel_start,
            commands::network::tunnel_stop,
            commands::network::port_check,
            commands::deploy::deployments_list,
            commands::deploy::deployment_save,
            commands::deploy::deployment_delete,
            commands::deploy::deployment_run,
            commands::deploy::deployment_cancel,
            commands::deploy::deployment_runs,
            commands::deploy::deployment_rollback,
            commands::deploy::deployment_releases,
            commands::deploy::git_branches,
            commands::ai::ai_status,
            commands::ai::ai_set_key,
            commands::ai::ai_test,
            commands::ai::ai_send,
            commands::ai::ai_cancel,
            commands::ai::ai_respond,
            commands::ai::ai_conversations,
            commands::ai::ai_transcript,
            commands::ai::ai_conversation_delete,
            commands::ai::ai_running,
            commands::ai::ai_undo,
            commands::ai::ai_notes_get,
            commands::ai::ai_notes_set,
            commands::ai::ai_usage,
        ])
        .run(tauri::generate_context!())
        .expect("DUI başlatılamadı");
}
