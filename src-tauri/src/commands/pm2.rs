use super::{audited, session};
use crate::core::error::AppResult;
use crate::core::state::State;
use crate::pm2::{self, NewApp, Pm2Status};
use std::collections::BTreeMap;

#[tauri::command]
pub async fn pm2_status(state: State<'_>, server_id: String) -> AppResult<Pm2Status> {
    pm2::status(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn pm2_action(
    state: State<'_>,
    server_id: String,
    name: String,
    action: String,
) -> AppResult<String> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "pm2",
        &format!("PM2 {action}"),
        &name,
        pm2::action(&s, &name, &action),
    )
    .await
}

#[tauri::command]
pub async fn pm2_scale(
    state: State<'_>,
    server_id: String,
    name: String,
    instances: u32,
) -> AppResult<String> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "pm2",
        "PM2 ölçeklendi",
        &format!("{name} → {instances}"),
        pm2::scale(&s, &name, instances),
    )
    .await
}

#[tauri::command]
pub async fn pm2_logs(
    state: State<'_>,
    server_id: String,
    name: String,
    lines: u32,
    kind: String,
) -> AppResult<String> {
    pm2::logs(&*session(&state, &server_id).await?, &name, lines, &kind).await
}

#[tauri::command]
pub async fn pm2_env(
    state: State<'_>,
    server_id: String,
    pm_id: i64,
) -> AppResult<BTreeMap<String, String>> {
    pm2::env(&*session(&state, &server_id).await?, pm_id).await
}

#[tauri::command]
pub async fn pm2_create(state: State<'_>, server_id: String, app: NewApp) -> AppResult<String> {
    let s = session(&state, &server_id).await?;
    let name = app.name.clone();
    audited(
        &state,
        &server_id,
        "pm2",
        "PM2 uygulaması oluşturuldu",
        &name,
        pm2::create(&s, &app),
    )
    .await
}

#[tauri::command]
pub async fn pm2_start_ecosystem(
    state: State<'_>,
    server_id: String,
    path: String,
) -> AppResult<String> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "pm2",
        "Ecosystem başlatıldı",
        &path,
        pm2::start_ecosystem(&s, &path),
    )
    .await
}

#[tauri::command]
pub async fn pm2_global(state: State<'_>, server_id: String, op: String) -> AppResult<String> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "pm2",
        &format!("PM2 {op}"),
        "",
        pm2::global(&s, &op),
    )
    .await
}
