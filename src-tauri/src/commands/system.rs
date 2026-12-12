use super::{audited, session};
use crate::core::error::AppResult;
use crate::core::state::State;
use crate::system::packages::{self, PackageUpdate};
use crate::system::services::{self, Service};
use crate::system::users::{self, LinuxGroup, LinuxUser};
use crate::system::{self, DiskUsage, SystemInfo};
use std::collections::HashMap;

#[tauri::command]
pub async fn system_info(state: State<'_>, server_id: String) -> AppResult<SystemInfo> {
    system::info(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn system_disks(
    state: State<'_>,
    server_id: String,
) -> AppResult<(Vec<DiskUsage>, serde_json::Value)> {
    system::disks(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn system_meminfo(
    state: State<'_>,
    server_id: String,
) -> AppResult<HashMap<String, u64>> {
    system::meminfo(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn system_set_hostname(
    state: State<'_>,
    server_id: String,
    name: String,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "system",
        "Ana makine adı değiştirildi",
        &name,
        system::set_hostname(&s, &name),
    )
    .await
}

#[tauri::command]
pub async fn system_set_timezone(state: State<'_>, server_id: String, tz: String) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "system",
        "Saat dilimi değiştirildi",
        &tz,
        system::set_timezone(&s, &tz),
    )
    .await
}

#[tauri::command]
pub async fn system_timezones(state: State<'_>, server_id: String) -> AppResult<Vec<String>> {
    system::timezones(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn services_list(state: State<'_>, server_id: String) -> AppResult<Vec<Service>> {
    services::list(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn service_action(
    state: State<'_>,
    server_id: String,
    name: String,
    action: String,
) -> AppResult<String> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "service",
        &format!("systemctl {action}"),
        &name,
        services::action(&s, &name, &action),
    )
    .await
}

#[tauri::command]
pub async fn service_status(
    state: State<'_>,
    server_id: String,
    name: String,
) -> AppResult<String> {
    services::status(&*session(&state, &server_id).await?, &name).await
}

#[tauri::command]
pub async fn service_logs(
    state: State<'_>,
    server_id: String,
    name: String,
    lines: u32,
) -> AppResult<String> {
    services::logs(&*session(&state, &server_id).await?, &name, lines).await
}

#[tauri::command]
pub async fn cron_get(
    state: State<'_>,
    server_id: String,
    user: Option<String>,
) -> AppResult<String> {
    system::crontab_get(&*session(&state, &server_id).await?, user.as_deref()).await
}

#[tauri::command]
pub async fn cron_set(
    state: State<'_>,
    server_id: String,
    user: Option<String>,
    text: String,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "system",
        "Cron güncellendi",
        user.as_deref().unwrap_or("(bağlı kullanıcı)"),
        system::crontab_set(&s, user.as_deref(), &text),
    )
    .await
}

#[tauri::command]
pub async fn users_list(
    state: State<'_>,
    server_id: String,
) -> AppResult<(Vec<LinuxUser>, Vec<LinuxGroup>)> {
    users::list(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn user_create(
    state: State<'_>,
    server_id: String,
    name: String,
    shell: Option<String>,
    create_home: bool,
    groups: Vec<String>,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "system",
        "Kullanıcı oluşturuldu",
        &name,
        users::create(&s, &name, shell.as_deref(), create_home, &groups),
    )
    .await
}

#[tauri::command]
pub async fn user_delete(
    state: State<'_>,
    server_id: String,
    name: String,
    remove_home: bool,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "system",
        "Kullanıcı silindi",
        &name,
        users::delete(&s, &name, remove_home),
    )
    .await
}

#[tauri::command]
pub async fn user_add_group(
    state: State<'_>,
    server_id: String,
    user: String,
    group: String,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "system",
        "Gruba eklendi",
        &format!("{user} → {group}"),
        users::add_to_group(&s, &user, &group),
    )
    .await
}

#[tauri::command]
pub async fn group_create(state: State<'_>, server_id: String, name: String) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "system",
        "Grup oluşturuldu",
        &name,
        users::create_group(&s, &name),
    )
    .await
}

#[tauri::command]
pub async fn packages_updates(
    state: State<'_>,
    server_id: String,
    manager: String,
) -> AppResult<Vec<PackageUpdate>> {
    packages::check_updates(&*session(&state, &server_id).await?, &manager).await
}

#[tauri::command]
pub async fn packages_operate(
    state: State<'_>,
    server_id: String,
    manager: String,
    op: String,
    packages: Vec<String>,
) -> AppResult<String> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "packages",
        &format!("Paket {op}"),
        &packages.join(" "),
        packages::operate(&s, &manager, &op, &packages),
    )
    .await
}

#[tauri::command]
pub async fn packages_search(
    state: State<'_>,
    server_id: String,
    manager: String,
    query: String,
) -> AppResult<String> {
    packages::search(&*session(&state, &server_id).await?, &manager, &query).await
}
