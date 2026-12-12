use super::{audited, session};
use crate::core::error::{AppError, AppResult};
use crate::core::state::State;
use crate::database::repo::tunnels as repo;
use crate::models::{TunnelConfig, TunnelKind};
use crate::network::tools::{self, Socket, UfwStatus};
use crate::network::tunnels::{TunnelManager, TunnelStatus};
use crate::ssh::ExecOptions;

#[tauri::command]
pub async fn net_listening(state: State<'_>, server_id: String) -> AppResult<Vec<Socket>> {
    tools::listening(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn net_connections(state: State<'_>, server_id: String) -> AppResult<Vec<Socket>> {
    tools::connections(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn net_ping(
    state: State<'_>,
    server_id: String,
    host: String,
    count: Option<u32>,
) -> AppResult<String> {
    tools::ping(
        &*session(&state, &server_id).await?,
        &host,
        count.unwrap_or(4),
    )
    .await
}

#[tauri::command]
pub async fn net_traceroute(
    state: State<'_>,
    server_id: String,
    host: String,
) -> AppResult<String> {
    tools::traceroute(&*session(&state, &server_id).await?, &host).await
}

#[tauri::command]
pub async fn net_dns(
    state: State<'_>,
    server_id: String,
    host: String,
    record: String,
) -> AppResult<String> {
    tools::dns(&*session(&state, &server_id).await?, &host, &record).await
}

#[tauri::command]
pub async fn ufw_status(state: State<'_>, server_id: String) -> AppResult<UfwStatus> {
    tools::ufw_status(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn ufw_set_enabled(
    state: State<'_>,
    server_id: String,
    enabled: bool,
) -> AppResult<String> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "firewall",
        if enabled {
            "UFW etkinleştirildi"
        } else {
            "UFW devre dışı"
        },
        "",
        tools::ufw_set_enabled(&s, enabled),
    )
    .await
}

#[tauri::command]
pub async fn ufw_add(
    state: State<'_>,
    server_id: String,
    action: String,
    port: String,
    proto: Option<String>,
    from: Option<String>,
) -> AppResult<String> {
    let s = session(&state, &server_id).await?;
    let detail = format!("{action} {port} {}", from.clone().unwrap_or_default());
    audited(
        &state,
        &server_id,
        "firewall",
        "UFW kuralı eklendi",
        &detail,
        tools::ufw_add(&s, &action, &port, proto.as_deref(), from.as_deref()),
    )
    .await
}

#[tauri::command]
pub async fn ufw_delete(state: State<'_>, server_id: String, number: u32) -> AppResult<String> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "firewall",
        "UFW kuralı silindi",
        &format!("#{number}"),
        tools::ufw_delete(&s, number),
    )
    .await
}

#[tauri::command]
pub async fn tunnels_list(
    state: State<'_>,
    server_id: String,
) -> AppResult<Vec<(TunnelConfig, TunnelStatus)>> {
    let list = state.db.with(|c| repo::list(c, &server_id))?;
    Ok(list
        .into_iter()
        .map(|t| {
            let st = state.tunnels.status(&t.id);
            (t, st)
        })
        .collect())
}

#[tauri::command]
pub async fn tunnel_save(state: State<'_>, tunnel: TunnelConfig) -> AppResult<String> {
    TunnelManager::validate(&tunnel)?;
    if !tunnel.id.is_empty() && state.tunnels.status(&tunnel.id).running {
        return Err(AppError::Conflict(
            "çalışan tünel düzenlenemez; önce durdurun".into(),
        ));
    }
    state.db.with(|c| repo::upsert(c, &tunnel))
}

#[tauri::command]
pub async fn tunnel_delete(state: State<'_>, id: String) -> AppResult<()> {
    state.tunnels.stop(&id).await?;
    state.db.with(|c| repo::delete(c, &id))
}

#[tauri::command]
pub async fn tunnel_start(state: State<'_>, id: String) -> AppResult<TunnelStatus> {
    state.tunnels.start(&id).await
}

#[tauri::command]
pub async fn tunnel_stop(state: State<'_>, id: String) -> AppResult<()> {
    state.tunnels.stop(&id).await
}

/// Check whether a bind port is free: locally for -L/-D, on the server for -R.
#[tauri::command]
pub async fn port_check(
    state: State<'_>,
    server_id: String,
    kind: TunnelKind,
    host: String,
    port: u16,
) -> AppResult<bool> {
    match kind {
        TunnelKind::Remote => {
            let s = session(&state, &server_id).await?;
            let out = s
                .exec(
                    &format!("ss -ltnH 'sport = :{port}'"),
                    ExecOptions::timeout(15),
                )
                .await?;
            Ok(out.stdout.trim().is_empty())
        }
        _ => Ok(TunnelManager::local_port_free(&host, port).await),
    }
}
