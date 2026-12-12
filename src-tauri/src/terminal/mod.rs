//! Interactive SSH PTY sessions bridged to xterm.js through a Tauri IPC channel.

use crate::core::error::{AppError, AppResult};
use crate::ssh::ConnectionManager;
use base64::Engine;
use russh::ChannelMsg;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tokio::sync::mpsc;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TermEvent {
    /// Base64-encoded raw bytes (keeps multi-byte UTF-8 sequences intact across chunks).
    Data {
        data: String,
    },
    Exit {
        code: Option<u32>,
        reason: String,
    },
}

enum TermInput {
    Data(Vec<u8>),
    Resize(u32, u32),
    Close,
}

struct TermHandle {
    server_id: String,
    tx: mpsc::Sender<TermInput>,
}

pub struct TerminalManager {
    conn: Arc<ConnectionManager>,
    terms: Mutex<HashMap<String, TermHandle>>,
}

impl TerminalManager {
    pub fn new(conn: Arc<ConnectionManager>) -> Arc<Self> {
        Arc::new(Self {
            conn,
            terms: Mutex::new(HashMap::new()),
        })
    }

    pub async fn open(
        self: &Arc<Self>,
        server_id: &str,
        cols: u32,
        rows: u32,
        on_event: Channel<TermEvent>,
    ) -> AppResult<String> {
        let session = self.conn.get(server_id).await?;
        let ch = session.handle.channel_open_session().await?;
        ch.request_pty(true, "xterm-256color", cols.max(10), rows.max(5), 0, 0, &[])
            .await?;
        ch.set_env(false, "LANG", "C.UTF-8").await.ok();
        ch.request_shell(true).await?;
        let id = crate::models::new_id();
        let (tx, mut rx) = mpsc::channel::<TermInput>(256);
        self.terms
            .lock()
            .map_err(|_| AppError::Internal("kilit".into()))?
            .insert(
                id.clone(),
                TermHandle {
                    server_id: server_id.into(),
                    tx,
                },
            );
        let mgr = Arc::downgrade(self);
        let term_id = id.clone();
        let shutdown = session.shutdown.clone();
        tokio::spawn(async move {
            let (mut read, write) = ch.split();
            let b64 = base64::engine::general_purpose::STANDARD;
            let mut exit_code = None;
            let reason = loop {
                tokio::select! {
                    msg = read.wait() => match msg {
                        Some(ChannelMsg::Data { data }) | Some(ChannelMsg::ExtendedData { data, .. }) => {
                            if on_event.send(TermEvent::Data { data: b64.encode(&data) }).is_err() {
                                break "görünüm kapandı".to_string();
                            }
                        }
                        Some(ChannelMsg::ExitStatus { exit_status }) => exit_code = Some(exit_status),
                        Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => break "kabuk kapandı".to_string(),
                        Some(_) => {}
                    },
                    input = rx.recv() => match input {
                        Some(TermInput::Data(d)) => { if write.data(&d[..]).await.is_err() { break "yazma hatası".into() } }
                        Some(TermInput::Resize(c, r)) => { let _ = write.window_change(c, r, 0, 0).await; }
                        Some(TermInput::Close) | None => { let _ = write.close().await; break "kapatıldı".into() }
                    },
                    _ = shutdown.cancelled() => break "SSH bağlantısı kesildi".into(),
                }
            };
            let _ = on_event.send(TermEvent::Exit {
                code: exit_code,
                reason,
            });
            if let Some(m) = mgr.upgrade() {
                if let Ok(mut t) = m.terms.lock() {
                    t.remove(&term_id);
                }
            }
        });
        Ok(id)
    }

    fn sender(&self, id: &str) -> AppResult<mpsc::Sender<TermInput>> {
        self.terms
            .lock()
            .map_err(|_| AppError::Internal("kilit".into()))?
            .get(id)
            .map(|h| h.tx.clone())
            .ok_or_else(|| AppError::NotFound("terminal oturumu".into()))
    }

    pub async fn write(&self, id: &str, data: Vec<u8>) -> AppResult<()> {
        self.sender(id)?
            .send(TermInput::Data(data))
            .await
            .map_err(|_| AppError::NotFound("terminal oturumu".into()))
    }

    pub async fn resize(&self, id: &str, cols: u32, rows: u32) -> AppResult<()> {
        self.sender(id)?
            .send(TermInput::Resize(cols, rows))
            .await
            .map_err(|_| AppError::NotFound("terminal oturumu".into()))
    }

    pub async fn close(&self, id: &str) -> AppResult<()> {
        if let Ok(tx) = self.sender(id) {
            let _ = tx.send(TermInput::Close).await;
        }
        Ok(())
    }

    pub fn count_for(&self, server_id: &str) -> usize {
        self.terms
            .lock()
            .map(|t| t.values().filter(|h| h.server_id == server_id).count())
            .unwrap_or(0)
    }
}
