//! SSH transport: one multiplexed connection per server, shared by every feature.

pub mod auth;
pub mod config_import;
pub mod handler;
pub mod manager;
pub mod session;

pub use manager::ConnectionManager;
pub use session::{ExecOptions, ExecOutput, ServerSession};
