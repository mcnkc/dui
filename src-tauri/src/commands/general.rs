use super::{audited, session};
use crate::core::error::{AppError, AppResult};
use crate::core::state::State;
use crate::database::repo::{activity, settings, snippets};
use crate::models::{ActivityEntry, Snippet};
use crate::security::risk::{self, Assessment};
use crate::sftp::{local, FileEntry};
use crate::ssh::session::login_shell;
use crate::ssh::{ExecOptions, ExecOutput};
use serde_json::Value;
use std::collections::BTreeMap;

#[tauri::command]
pub async fn settings_all(state: State<'_>) -> AppResult<BTreeMap<String, Value>> {
    state.db.with(settings::all)
}

#[tauri::command]
pub async fn settings_set(state: State<'_>, key: String, value: Value) -> AppResult<()> {
    if key.is_empty() || key.len() > 128 {
        return Err(AppError::Validation("geçersiz anahtar".into()));
    }
    state.db.with(|c| settings::set(c, &key, &value))
}

#[tauri::command]
pub async fn activity_list(
    state: State<'_>,
    server_id: Option<String>,
    category: Option<String>,
    limit: Option<u32>,
) -> AppResult<Vec<ActivityEntry>> {
    state.db.with(|c| {
        activity::list(
            c,
            server_id.as_deref(),
            category.as_deref(),
            limit.unwrap_or(200).min(2000),
        )
    })
}

#[tauri::command]
pub async fn activity_clear(state: State<'_>) -> AppResult<()> {
    state.db.with(activity::clear)
}

#[tauri::command]
pub async fn snippets_list(state: State<'_>, server_id: Option<String>) -> AppResult<Vec<Snippet>> {
    state.db.with(|c| snippets::list(c, server_id.as_deref()))
}

#[tauri::command]
pub async fn snippet_save(
    state: State<'_>,
    id: Option<String>,
    name: String,
    command: String,
    server_id: Option<String>,
    favorite: bool,
) -> AppResult<String> {
    state.db.with(|c| {
        snippets::upsert(
            c,
            id.as_deref(),
            &name,
            &command,
            server_id.as_deref(),
            favorite,
        )
    })
}

#[tauri::command]
pub async fn snippet_delete(state: State<'_>, id: String) -> AppResult<()> {
    state.db.with(|c| snippets::delete(c, &id))
}

#[tauri::command]
pub async fn command_assess(command: String) -> AppResult<Assessment> {
    Ok(risk::classify(&command))
}

/// Run a user-typed command (quick run / snippets). Blocked commands are refused.
#[tauri::command]
pub async fn command_run(
    state: State<'_>,
    server_id: String,
    command: String,
    op_id: Option<String>,
    timeout_secs: Option<u64>,
) -> AppResult<ExecOutput> {
    let a = risk::classify(&command);
    if a.risk == risk::Risk::Blocked {
        return Err(AppError::Validation(format!(
            "DUI bu komutu engelledi: {}",
            a.reasons.join(", ")
        )));
    }
    let s = session(&state, &server_id).await?;
    let token = state.op_token(op_id.as_deref());
    let opts = ExecOptions {
        cancel: token,
        ..ExecOptions::timeout(timeout_secs.unwrap_or(300).clamp(1, 3600))
    };
    let res = audited(
        &state,
        &server_id,
        "command",
        "Komut çalıştırıldı",
        &command,
        s.exec(&login_shell(&command), opts),
    )
    .await;
    state.op_done(op_id.as_deref());
    res
}

#[tauri::command]
pub async fn op_cancel(state: State<'_>, op_id: String) -> AppResult<bool> {
    Ok(state.cancel_op(&op_id))
}

#[tauri::command]
pub async fn local_home() -> AppResult<String> {
    local::home()
}

#[tauri::command]
pub async fn local_roots() -> AppResult<Vec<String>> {
    Ok(local::roots())
}

#[tauri::command]
pub async fn local_list(path: String) -> AppResult<Vec<FileEntry>> {
    tokio::task::spawn_blocking(move || local::list(&path))
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?
}

#[tauri::command]
pub async fn local_parent(path: String) -> AppResult<Option<String>> {
    Ok(local::parent(&path))
}

#[tauri::command]
pub async fn local_checksum(path: String) -> AppResult<String> {
    tokio::task::spawn_blocking(move || {
        use sha2::{Digest, Sha256};
        use std::io::Read;
        let mut f = std::fs::File::open(&path)?;
        let mut h = Sha256::new();
        let mut buf = vec![0u8; 1 << 16];
        loop {
            let n = f.read(&mut buf)?;
            if n == 0 {
                break;
            }
            h.update(&buf[..n]);
        }
        Ok(hex::encode(h.finalize()))
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub data_dir: String,
    pub platform: String,
}

#[tauri::command]
pub async fn app_info(app: tauri::AppHandle) -> AppResult<AppInfo> {
    use tauri::Manager;
    let dir = app
        .path()
        .app_data_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok(AppInfo {
        version: env!("CARGO_PKG_VERSION").into(),
        data_dir: dir,
        platform: std::env::consts::OS.into(),
    })
}
