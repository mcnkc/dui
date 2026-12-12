//! Thin Tauri command wrappers. Business logic lives in the domain modules.

pub mod ai;
pub mod deploy;
pub mod files;
pub mod general;
pub mod monitoring;
pub mod network;
pub mod pm2;
pub mod servers;
pub mod system;
pub mod terminal;

use crate::core::audit::{self, Audit};
use crate::core::error::AppResult;
use crate::core::state::AppState;
use crate::ssh::ServerSession;
use std::future::Future;
use std::sync::Arc;

pub async fn session(state: &AppState, server_id: &str) -> AppResult<Arc<ServerSession>> {
    state.conn.get(server_id).await
}

/// Run a user-initiated modifying operation and record it in the audit log.
pub async fn audited<T, F: Future<Output = AppResult<T>>>(
    state: &AppState,
    server_id: &str,
    category: &str,
    action: &str,
    detail: &str,
    f: F,
) -> AppResult<T> {
    let r = f.await;
    let err = r.as_ref().err().map(|e| e.to_string());
    let detail = match &err {
        Some(e) => format!("{detail} — {e}"),
        None => detail.to_string(),
    };
    audit::record(
        &state.db,
        &state.emitter,
        Audit {
            server_id: Some(server_id),
            category,
            action,
            detail: Some(&detail),
            status: if err.is_none() { "ok" } else { "error" },
            actor: "user",
        },
    );
    r
}
