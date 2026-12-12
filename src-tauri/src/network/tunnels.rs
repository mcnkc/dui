//! SSH tunnels bound to a server session: local (-L), remote (-R) and dynamic SOCKS5 (-D).
//! A tunnel stops automatically when its session disconnects and restarts on reconnect
//! when `auto_start` is set.

use super::socks;
use crate::core::audit::{self, Audit};
use crate::core::error::{AppError, AppResult};
use crate::core::events::{SharedEmitter, TUNNEL_EVENT};
use crate::database::repo::tunnels as repo;
use crate::database::Db;
use crate::models::{TunnelConfig, TunnelKind};
use crate::ssh::{ConnectionManager, ServerSession};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tokio::net::{TcpListener, TcpStream};
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelStatus {
    pub id: String,
    pub running: bool,
    pub active_connections: u64,
    pub total_connections: u64,
    pub error: Option<String>,
}

struct Running {
    server_id: String,
    cancel: CancellationToken,
    active: Arc<AtomicU64>,
    total: Arc<AtomicU64>,
}

pub struct TunnelManager {
    conn: Arc<ConnectionManager>,
    db: Arc<Db>,
    emitter: SharedEmitter,
    running: Mutex<HashMap<String, Running>>,
    errors: Mutex<HashMap<String, String>>,
}

impl TunnelManager {
    pub fn new(conn: Arc<ConnectionManager>, db: Arc<Db>, emitter: SharedEmitter) -> Arc<Self> {
        Arc::new(Self {
            conn,
            db,
            emitter,
            running: Mutex::new(HashMap::new()),
            errors: Mutex::new(HashMap::new()),
        })
    }

    /// Register a reconnect hook that restarts auto-start tunnels.
    pub fn install_hooks(self: &Arc<Self>) {
        let weak = Arc::downgrade(self);
        self.conn.on_connected(Box::new(move |server_id| {
            if let Some(m) = weak.upgrade() {
                tokio::spawn(async move {
                    let list = m.db.with(|c| repo::list(c, &server_id)).unwrap_or_default();
                    for t in list.into_iter().filter(|t| t.auto_start) {
                        if let Err(e) = m.start(&t.id).await {
                            log::warn!("tünel otomatik başlatılamadı {}: {e}", t.name);
                        }
                    }
                });
            }
        }));
    }

    pub fn status(&self, id: &str) -> TunnelStatus {
        let running = self.running.lock().unwrap_or_else(|e| e.into_inner());
        let error = self.errors.lock().ok().and_then(|e| e.get(id).cloned());
        match running.get(id) {
            Some(r) => TunnelStatus {
                id: id.into(),
                running: true,
                active_connections: r.active.load(Ordering::Relaxed),
                total_connections: r.total.load(Ordering::Relaxed),
                error: None,
            },
            None => TunnelStatus {
                id: id.into(),
                running: false,
                active_connections: 0,
                total_connections: 0,
                error,
            },
        }
    }

    fn emit(&self, id: &str) {
        self.emitter.emit(
            TUNNEL_EVENT,
            serde_json::to_value(self.status(id)).unwrap_or_default(),
        );
    }

    fn set_error(&self, id: &str, e: Option<String>) {
        if let Ok(mut m) = self.errors.lock() {
            match e {
                Some(e) => {
                    m.insert(id.into(), e);
                }
                None => {
                    m.remove(id);
                }
            }
        }
    }

    pub fn validate(t: &TunnelConfig) -> AppResult<()> {
        if t.name.trim().is_empty() {
            return Err(AppError::Validation("tünel adı gerekli".into()));
        }
        crate::security::validate::host(&t.bind_host)?;
        if t.bind_port == 0 {
            return Err(AppError::Validation("geçersiz bağlama portu".into()));
        }
        if t.kind != TunnelKind::Dynamic {
            let h = t
                .dest_host
                .as_deref()
                .ok_or_else(|| AppError::Validation("hedef ana makine gerekli".into()))?;
            crate::security::validate::host(h)?;
            if t.dest_port.unwrap_or(0) == 0 {
                return Err(AppError::Validation("hedef port gerekli".into()));
            }
        }
        Ok(())
    }

    /// Detect local port conflicts before binding.
    pub async fn local_port_free(host: &str, port: u16) -> bool {
        TcpListener::bind((host, port)).await.is_ok()
    }

    pub async fn start(self: &Arc<Self>, id: &str) -> AppResult<TunnelStatus> {
        if self
            .running
            .lock()
            .map(|r| r.contains_key(id))
            .unwrap_or(false)
        {
            return Ok(self.status(id));
        }
        let cfg = self
            .db
            .with(|c| repo::get(c, id))?
            .ok_or_else(|| AppError::NotFound("tünel".into()))?;
        Self::validate(&cfg)?;
        let session = self.conn.get(&cfg.server_id).await?;
        let cancel = session.shutdown.child_token();
        let active = Arc::new(AtomicU64::new(0));
        let total = Arc::new(AtomicU64::new(0));
        let res: AppResult<()> = match cfg.kind {
            TunnelKind::Local | TunnelKind::Dynamic => {
                let listener = TcpListener::bind((cfg.bind_host.as_str(), cfg.bind_port))
                    .await
                    .map_err(|e| {
                        AppError::Conflict(format!(
                            "{}:{} bağlanamadı (port kullanımda olabilir): {e}",
                            cfg.bind_host, cfg.bind_port
                        ))
                    })?;
                self.spawn_listener(
                    cfg.clone(),
                    session.clone(),
                    listener,
                    cancel.clone(),
                    active.clone(),
                    total.clone(),
                );
                Ok(())
            }
            TunnelKind::Remote => {
                let port = session
                    .handle
                    .tcpip_forward(cfg.bind_host.clone(), cfg.bind_port as u32)
                    .await?;
                let bound = if port == 0 {
                    cfg.bind_port as u32
                } else {
                    port
                };
                session
                    .forwards
                    .lock()
                    .map_err(|_| AppError::Internal("kilit".into()))?
                    .insert(
                        bound,
                        (
                            cfg.dest_host.clone().unwrap_or_default(),
                            cfg.dest_port.unwrap_or(0),
                        ),
                    );
                let s = session.clone();
                let c = cancel.clone();
                let (bh, bp) = (cfg.bind_host.clone(), bound);
                tokio::spawn(async move {
                    c.cancelled().await;
                    if let Ok(mut f) = s.forwards.lock() {
                        f.remove(&bp);
                    }
                    let _ = s.handle.cancel_tcpip_forward(bh, bp).await;
                });
                Ok(())
            }
        };
        res?;
        self.set_error(id, None);
        self.running
            .lock()
            .map_err(|_| AppError::Internal("kilit".into()))?
            .insert(
                id.into(),
                Running {
                    server_id: cfg.server_id.clone(),
                    cancel: cancel.clone(),
                    active,
                    total,
                },
            );
        // Clean up when the session dies.
        let weak = Arc::downgrade(self);
        let tid = id.to_string();
        tokio::spawn(async move {
            cancel.cancelled().await;
            if let Some(m) = weak.upgrade() {
                let was = m
                    .running
                    .lock()
                    .ok()
                    .and_then(|mut r| r.remove(&tid))
                    .is_some();
                if was {
                    m.set_error(&tid, Some("SSH bağlantısı kesildi".into()));
                }
                m.emit(&tid);
            }
        });
        audit::record(
            &self.db,
            &self.emitter,
            Audit {
                server_id: Some(&cfg.server_id),
                category: "network",
                action: "Tünel başlatıldı",
                detail: Some(&describe(&cfg)),
                status: "ok",
                actor: "user",
            },
        );
        self.emit(id);
        Ok(self.status(id))
    }

    fn spawn_listener(
        &self,
        cfg: TunnelConfig,
        session: Arc<ServerSession>,
        listener: TcpListener,
        cancel: CancellationToken,
        active: Arc<AtomicU64>,
        total: Arc<AtomicU64>,
    ) {
        tokio::spawn(async move {
            loop {
                let (mut sock, peer) = tokio::select! {
                    r = listener.accept() => match r { Ok(v) => v, Err(_) => continue },
                    _ = cancel.cancelled() => return,
                };
                let session = session.clone();
                let cfg = cfg.clone();
                let active = active.clone();
                total.fetch_add(1, Ordering::Relaxed);
                let cancel = cancel.clone();
                tokio::spawn(async move {
                    active.fetch_add(1, Ordering::Relaxed);
                    let _ = tokio::select! {
                        r = forward_one(&session, &cfg, &mut sock, peer) => r,
                        _ = cancel.cancelled() => Ok(()),
                    };
                    active.fetch_sub(1, Ordering::Relaxed);
                });
            }
        });
    }

    pub async fn stop(&self, id: &str) -> AppResult<()> {
        let r = self
            .running
            .lock()
            .map_err(|_| AppError::Internal("kilit".into()))?
            .remove(id);
        if let Some(r) = r {
            r.cancel.cancel();
            audit::record(
                &self.db,
                &self.emitter,
                Audit {
                    server_id: Some(&r.server_id),
                    category: "network",
                    action: "Tünel durduruldu",
                    detail: None,
                    status: "ok",
                    actor: "user",
                },
            );
        }
        self.set_error(id, None);
        self.emit(id);
        Ok(())
    }

    pub fn running_for(&self, server_id: &str) -> Vec<String> {
        self.running
            .lock()
            .map(|r| {
                r.iter()
                    .filter(|(_, v)| v.server_id == server_id)
                    .map(|(k, _)| k.clone())
                    .collect()
            })
            .unwrap_or_default()
    }
}

async fn forward_one(
    session: &ServerSession,
    cfg: &TunnelConfig,
    sock: &mut TcpStream,
    peer: std::net::SocketAddr,
) -> std::io::Result<()> {
    let (host, port) = match cfg.kind {
        TunnelKind::Dynamic => socks::handshake(sock).await?,
        _ => (
            cfg.dest_host.clone().unwrap_or_default(),
            cfg.dest_port.unwrap_or(0),
        ),
    };
    let ch = session
        .handle
        .channel_open_direct_tcpip(host, port as u32, peer.ip().to_string(), peer.port() as u32)
        .await;
    let ch = match ch {
        Ok(c) => {
            if cfg.kind == TunnelKind::Dynamic {
                socks::reply(sock, true).await?;
            }
            c
        }
        Err(e) => {
            if cfg.kind == TunnelKind::Dynamic {
                let _ = socks::reply(sock, false).await;
            }
            return Err(std::io::Error::other(e.to_string()));
        }
    };
    let mut stream = ch.into_stream();
    tokio::io::copy_bidirectional(sock, &mut stream).await?;
    Ok(())
}

pub fn describe(t: &TunnelConfig) -> String {
    match t.kind {
        TunnelKind::Local => format!(
            "L {}:{} → {}:{}",
            t.bind_host,
            t.bind_port,
            t.dest_host.as_deref().unwrap_or("?"),
            t.dest_port.unwrap_or(0)
        ),
        TunnelKind::Remote => format!(
            "R {}:{} → {}:{}",
            t.bind_host,
            t.bind_port,
            t.dest_host.as_deref().unwrap_or("?"),
            t.dest_port.unwrap_or(0)
        ),
        TunnelKind::Dynamic => format!("D SOCKS5 {}:{}", t.bind_host, t.bind_port),
    }
}
