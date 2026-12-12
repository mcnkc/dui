//! Event emission abstraction so backend domains stay testable without a Tauri runtime.

use serde_json::Value;
use std::sync::Arc;

pub trait Emitter: Send + Sync {
    fn emit(&self, event: &str, payload: Value);
}

pub type SharedEmitter = Arc<dyn Emitter>;

pub struct TauriEmitter(pub tauri::AppHandle);

impl Emitter for TauriEmitter {
    fn emit(&self, event: &str, payload: Value) {
        use tauri::Emitter as _;
        if let Err(e) = self.0.emit(event, payload) {
            log::warn!("olay gönderilemedi ({event}): {e}");
        }
    }
}

/// Discards events; used in tests.
pub struct NoopEmitter;

impl Emitter for NoopEmitter {
    fn emit(&self, _event: &str, _payload: Value) {}
}

pub const CONNECTION_STATUS: &str = "connection-status";
pub const AI_EVENT: &str = "ai-event";
pub const TRANSFER_EVENT: &str = "transfer-event";
pub const ACTIVITY_EVENT: &str = "activity-event";
pub const TUNNEL_EVENT: &str = "tunnel-event";
pub const DEPLOY_EVENT: &str = "deploy-event";
