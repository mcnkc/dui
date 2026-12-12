//! Application state shared by all Tauri commands.

use crate::ai::AiService;
use crate::core::events::SharedEmitter;
use crate::database::Db;
use crate::monitoring::logs::LogStreams;
use crate::monitoring::Monitor;
use crate::network::TunnelManager;
use crate::sftp::TransferManager;
use crate::ssh::ConnectionManager;
use crate::terminal::TerminalManager;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tokio_util::sync::CancellationToken;

pub struct AppState {
    pub db: Arc<Db>,
    pub emitter: SharedEmitter,
    pub conn: Arc<ConnectionManager>,
    pub terminals: Arc<TerminalManager>,
    pub transfers: Arc<TransferManager>,
    pub tunnels: Arc<TunnelManager>,
    pub ai: Arc<AiService>,
    pub monitor: Arc<Monitor>,
    pub logs: Arc<LogStreams>,
    /// Cancellation tokens for long-running user operations, keyed by operation id.
    pub ops: Arc<Mutex<HashMap<String, CancellationToken>>>,
}

impl AppState {
    pub fn op_token(&self, op_id: Option<&str>) -> Option<CancellationToken> {
        let id = op_id?;
        let t = CancellationToken::new();
        self.ops.lock().ok()?.insert(id.to_string(), t.clone());
        Some(t)
    }

    pub fn op_done(&self, op_id: Option<&str>) {
        if let (Some(id), Ok(mut m)) = (op_id, self.ops.lock()) {
            m.remove(id);
        }
    }

    pub fn cancel_op(&self, op_id: &str) -> bool {
        match self.ops.lock().ok().and_then(|mut m| m.remove(op_id)) {
            Some(t) => {
                t.cancel();
                true
            }
            None => false,
        }
    }
}

pub type State<'a> = tauri::State<'a, AppState>;
