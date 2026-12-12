use crate::core::audit::{self, Audit};
use crate::core::error::{AppError, AppResult, HostKeyInfo};
use crate::core::state::State;
use crate::database::repo::{hosts, servers};
use crate::models::{AiMode, KnownHost, ServerInput, ServerProfile};
use crate::security::secrets;
use crate::ssh::config_import::{self, ImportedHost};
use crate::ssh::manager::ConnStatus;

fn with_secret_flag(mut p: ServerProfile) -> ServerProfile {
    p.has_secret = secrets::get(&secrets::server_account(&p.id))
        .ok()
        .flatten()
        .is_some();
    p
}

fn apply_secret(id: &str, secret: &Option<String>) -> AppResult<()> {
    match secret.as_deref() {
        None => Ok(()),
        Some("") => secrets::delete(&secrets::server_account(id)),
        Some(s) => secrets::set(&secrets::server_account(id), s),
    }
}

#[tauri::command]
pub async fn servers_list(state: State<'_>) -> AppResult<Vec<ServerProfile>> {
    let list = state.db.with(servers::list)?;
    Ok(list.into_iter().map(with_secret_flag).collect())
}

#[tauri::command]
pub async fn server_create(state: State<'_>, input: ServerInput) -> AppResult<ServerProfile> {
    let id = state.db.with(|c| servers::insert(c, &input))?;
    apply_secret(&id, &input.secret)?;
    audit::record(
        &state.db,
        &state.emitter,
        Audit {
            server_id: Some(&id),
            category: "server",
            action: "Sunucu eklendi",
            detail: Some(&input.name),
            status: "ok",
            actor: "user",
        },
    );
    Ok(with_secret_flag(state.db.with(|c| servers::get(c, &id))?))
}

#[tauri::command]
pub async fn server_update(
    state: State<'_>,
    id: String,
    input: ServerInput,
) -> AppResult<ServerProfile> {
    state.db.with(|c| servers::update(c, &id, &input))?;
    apply_secret(&id, &input.secret)?;
    Ok(with_secret_flag(state.db.with(|c| servers::get(c, &id))?))
}

#[tauri::command]
pub async fn server_delete(state: State<'_>, id: String) -> AppResult<()> {
    let _ = state.conn.disconnect(&id).await;
    let name = state
        .db
        .with(|c| servers::get(c, &id))
        .map(|p| p.name)
        .unwrap_or_default();
    state.db.with(|c| servers::delete(c, &id))?;
    secrets::delete(&secrets::server_account(&id))?;
    audit::record(
        &state.db,
        &state.emitter,
        Audit {
            server_id: None,
            category: "server",
            action: "Sunucu silindi",
            detail: Some(&name),
            status: "ok",
            actor: "user",
        },
    );
    Ok(())
}

#[tauri::command]
pub async fn server_set_favorite(state: State<'_>, id: String, favorite: bool) -> AppResult<()> {
    state.db.with(|c| servers::set_favorite(c, &id, favorite))
}

#[tauri::command]
pub async fn server_set_ai_mode(state: State<'_>, id: String, mode: AiMode) -> AppResult<()> {
    state.db.with(|c| servers::set_ai_mode(c, &id, mode))
}

#[tauri::command]
pub async fn server_connect(state: State<'_>, id: String) -> AppResult<ConnStatus> {
    state.conn.connect(&id).await
}

#[tauri::command]
pub async fn server_disconnect(state: State<'_>, id: String) -> AppResult<()> {
    state.conn.disconnect(&id).await
}

#[tauri::command]
pub async fn connection_statuses(state: State<'_>) -> AppResult<Vec<ConnStatus>> {
    Ok(state.conn.statuses())
}

/// Test a server configuration before saving it. `existingId` lets the stored secret be reused.
#[tauri::command]
pub async fn server_test(
    state: State<'_>,
    input: ServerInput,
    existing_id: Option<String>,
) -> AppResult<u64> {
    servers::validate(&input)?;
    let secret = match (&input.secret, &existing_id) {
        (Some(s), _) if !s.is_empty() => Some(s.clone()),
        (_, Some(id)) => secrets::get(&secrets::server_account(id))?,
        _ => None,
    };
    let profile = ServerProfile {
        id: existing_id.unwrap_or_else(|| "test".into()),
        name: input.name.clone(),
        host: input.host.trim().into(),
        port: input.port,
        username: input.username.trim().into(),
        auth_type: input.auth_type,
        key_path: input.key_path.clone(),
        group_name: None,
        tags: vec![],
        favorite: false,
        environment: None,
        ai_mode: AiMode::Ask,
        auto_reconnect: false,
        created_at: String::new(),
        updated_at: String::new(),
        last_connected_at: None,
        has_secret: secret.is_some(),
    };
    state.conn.test(&profile, secret.as_deref()).await
}

/// Explicitly trust a host key after the user verified its fingerprint.
#[tauri::command]
pub async fn host_key_trust(state: State<'_>, info: HostKeyInfo) -> AppResult<()> {
    if info.fingerprint.is_empty() || !info.fingerprint.starts_with("SHA256:") {
        return Err(AppError::Validation("geçersiz parmak izi".into()));
    }
    state.db.with(|c| {
        if info.expected.is_some() {
            // Key changed: drop old keys for this host only after explicit consent.
            hosts::remove(c, &info.host, info.port)?;
        }
        hosts::trust(
            c,
            &info.host,
            info.port,
            &info.key_type,
            &info.fingerprint,
            &info.public_key,
        )
    })?;
    audit::record(
        &state.db,
        &state.emitter,
        Audit {
            server_id: None,
            category: "security",
            action: if info.expected.is_some() {
                "Değişen ana makine anahtarı kabul edildi"
            } else {
                "Ana makine anahtarı güvenilir olarak eklendi"
            },
            detail: Some(&format!(
                "{}:{} {} {}",
                info.host, info.port, info.key_type, info.fingerprint
            )),
            status: "warn",
            actor: "user",
        },
    );
    Ok(())
}

#[tauri::command]
pub async fn known_hosts_list(state: State<'_>) -> AppResult<Vec<KnownHost>> {
    state.db.with(hosts::list)
}

#[tauri::command]
pub async fn known_host_remove(state: State<'_>, host: String, port: u16) -> AppResult<()> {
    state.db.with(|c| hosts::remove(c, &host, port))
}

#[tauri::command]
pub async fn ssh_config_import_preview() -> AppResult<Vec<ImportedHost>> {
    let path = dirs::home_dir()
        .ok_or_else(|| AppError::NotFound("ana dizin".into()))?
        .join(".ssh")
        .join("config");
    let text = tokio::fs::read_to_string(&path)
        .await
        .map_err(|_| AppError::NotFound(path.display().to_string()))?;
    Ok(config_import::parse(&text))
}
