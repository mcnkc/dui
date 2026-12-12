//! Central Connection Manager: owns every server session, its lifecycle and reconnection.

use super::auth;
use super::handler::{ClientHandler, ForwardTable, HostKeyOutcome};
use super::session::ServerSession;
use crate::core::audit::{self, Audit};
use crate::core::error::{AppError, AppResult};
use crate::core::events::{SharedEmitter, CONNECTION_STATUS};
use crate::database::repo::{hosts, servers};
use crate::database::Db;
use crate::models::{AuthType, ServerProfile};
use crate::security::secrets;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;
use tokio::sync::RwLock;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
const WATCH_INTERVAL: Duration = Duration::from_secs(5);
const PING_EVERY: u32 = 6; // * WATCH_INTERVAL
const MAX_RECONNECT_ATTEMPTS: u32 = 6;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ConnState {
    Connecting,
    Connected,
    Reconnecting,
    Disconnected,
    Error,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnStatus {
    pub server_id: String,
    pub state: ConnState,
    pub latency_ms: Option<u64>,
    pub message: Option<String>,
}

type ConnectHook = Box<dyn Fn(String) + Send + Sync>;
/// Called with (server id, reason) when a live connection is lost for good
/// (dropped without auto-reconnect, or auto-reconnect gave up / was refused).
type LostHook = Box<dyn Fn(String, String) + Send + Sync>;

pub struct ConnectionManager {
    db: Arc<Db>,
    emitter: SharedEmitter,
    sessions: RwLock<HashMap<String, Arc<ServerSession>>>,
    statuses: StdMutex<HashMap<String, ConnStatus>>,
    connecting: tokio::sync::Mutex<HashSet<String>>,
    /// Servers the user explicitly disconnected; suppresses auto-reconnect.
    manual_disconnect: StdMutex<HashSet<String>>,
    on_connected: StdMutex<Vec<ConnectHook>>,
    on_lost: StdMutex<Vec<LostHook>>,
}

impl ConnectionManager {
    pub fn new(db: Arc<Db>, emitter: SharedEmitter) -> Arc<Self> {
        Arc::new(Self {
            db,
            emitter,
            sessions: RwLock::new(HashMap::new()),
            statuses: StdMutex::new(HashMap::new()),
            connecting: tokio::sync::Mutex::new(HashSet::new()),
            manual_disconnect: StdMutex::new(HashSet::new()),
            on_connected: StdMutex::new(Vec::new()),
            on_lost: StdMutex::new(Vec::new()),
        })
    }

    pub fn on_connected(&self, hook: ConnectHook) {
        if let Ok(mut v) = self.on_connected.lock() {
            v.push(hook);
        }
    }

    pub fn on_lost(&self, hook: LostHook) {
        if let Ok(mut v) = self.on_lost.lock() {
            v.push(hook);
        }
    }

    /// Mark a connection as lost (not user-initiated) and notify `on_lost` hooks.
    fn set_lost(&self, server_id: &str, state: ConnState, reason: String) {
        self.set_status(server_id, state, None, Some(reason.clone()));
        if let Ok(hooks) = self.on_lost.lock() {
            for h in hooks.iter() {
                h(server_id.to_string(), reason.clone());
            }
        }
    }

    fn set_status(
        &self,
        server_id: &str,
        state: ConnState,
        latency_ms: Option<u64>,
        message: Option<String>,
    ) {
        let st = ConnStatus {
            server_id: server_id.to_string(),
            state,
            latency_ms,
            message,
        };
        if let Ok(mut m) = self.statuses.lock() {
            m.insert(server_id.to_string(), st.clone());
        }
        self.emitter.emit(
            CONNECTION_STATUS,
            serde_json::to_value(st).unwrap_or_default(),
        );
    }

    pub fn statuses(&self) -> Vec<ConnStatus> {
        self.statuses
            .lock()
            .map(|m| m.values().cloned().collect())
            .unwrap_or_default()
    }

    /// Get a live session, or `NotConnected`.
    pub async fn get(&self, server_id: &str) -> AppResult<Arc<ServerSession>> {
        let s = self.sessions.read().await.get(server_id).cloned();
        match s {
            Some(s) if !s.is_closed() => Ok(s),
            _ => Err(AppError::NotConnected),
        }
    }

    pub async fn is_connected(&self, server_id: &str) -> bool {
        self.get(server_id).await.is_ok()
    }

    /// Establish a transport + authenticate. Shared by `connect` and `test`.
    async fn open(
        profile: &ServerProfile,
        secret: Option<&str>,
        db: &Db,
    ) -> AppResult<(russh::client::Handle<ClientHandler>, ForwardTable)> {
        let known = db.with(|c| hosts::for_host(c, &profile.host, profile.port))?;
        let outcome = Arc::new(StdMutex::new(None));
        let forwards: ForwardTable = Arc::new(StdMutex::new(HashMap::new()));
        let handler = ClientHandler {
            host: profile.host.clone(),
            port: profile.port,
            known,
            outcome: outcome.clone(),
            forwards: forwards.clone(),
        };
        let config = Arc::new(russh::client::Config {
            keepalive_interval: Some(Duration::from_secs(15)),
            keepalive_max: 3,
            inactivity_timeout: None,
            nodelay: true,
            ..Default::default()
        });
        let addr = (profile.host.as_str(), profile.port);
        let connect = tokio::time::timeout(
            CONNECT_TIMEOUT,
            russh::client::connect(config, addr, handler),
        )
        .await;
        let host_key_err = || -> Option<AppError> {
            match outcome.lock().ok()?.clone()? {
                HostKeyOutcome::Unknown(i) => Some(AppError::HostKeyUnknown(Box::new(i))),
                HostKeyOutcome::Mismatch(i) => Some(AppError::HostKeyMismatch(Box::new(i))),
                HostKeyOutcome::Trusted => None,
            }
        };
        let mut handle = match connect {
            Err(_) => return Err(AppError::Timeout),
            Ok(Err(e)) => {
                return Err(host_key_err().unwrap_or_else(|| AppError::Ssh(e.to_string())))
            }
            Ok(Ok(h)) => h,
        };
        if let Some(e) = host_key_err() {
            return Err(e);
        }
        tokio::time::timeout(
            CONNECT_TIMEOUT,
            auth::authenticate(&mut handle, profile, secret),
        )
        .await??;
        Ok((handle, forwards))
    }

    /// Test credentials without registering a session. Returns latency in ms.
    pub async fn test(&self, profile: &ServerProfile, secret: Option<&str>) -> AppResult<u64> {
        let (handle, forwards) = Self::open(profile, secret, &self.db).await?;
        let s = ServerSession::new(
            profile.id.clone(),
            profile.username.clone(),
            handle,
            forwards,
            None,
        );
        let ms = s.ping().await?;
        s.close().await;
        Ok(ms)
    }

    pub async fn connect(self: &Arc<Self>, server_id: &str) -> AppResult<ConnStatus> {
        if let Ok(s) = self.get(server_id).await {
            return Ok(ConnStatus {
                server_id: server_id.into(),
                state: ConnState::Connected,
                latency_ms: Some(s.latency_ms()),
                message: None,
            });
        }
        {
            let mut c = self.connecting.lock().await;
            if !c.insert(server_id.to_string()) {
                return Err(AppError::Conflict("bağlantı zaten kuruluyor".into()));
            }
        }
        if let Ok(mut m) = self.manual_disconnect.lock() {
            m.remove(server_id);
        }
        self.set_status(server_id, ConnState::Connecting, None, None);
        let res = self.connect_inner(server_id).await;
        self.connecting.lock().await.remove(server_id);
        match res {
            Ok(st) => Ok(st),
            Err(e) => {
                self.set_status(server_id, ConnState::Error, None, Some(e.to_string()));
                audit::record(
                    &self.db,
                    &self.emitter,
                    Audit {
                        server_id: Some(server_id),
                        category: "connection",
                        action: "Bağlantı başarısız",
                        detail: Some(&e.to_string()),
                        status: "error",
                        actor: "user",
                    },
                );
                Err(e)
            }
        }
    }

    async fn connect_inner(self: &Arc<Self>, server_id: &str) -> AppResult<ConnStatus> {
        let profile = self.db.with(|c| servers::get(c, server_id))?;
        let secret = secrets::get(&secrets::server_account(server_id))?;
        let (handle, forwards) = Self::open(&profile, secret.as_deref(), &self.db).await?;
        let sudo_pw = if profile.auth_type == AuthType::Password {
            secret.clone()
        } else {
            None
        };
        let session = Arc::new(ServerSession::new(
            server_id.to_string(),
            profile.username.clone(),
            handle,
            forwards,
            sudo_pw,
        ));
        let latency = session.ping().await.ok();
        if let Some(old) = self
            .sessions
            .write()
            .await
            .insert(server_id.to_string(), session.clone())
        {
            old.close().await;
        }
        let _ = self.db.with(|c| servers::touch_connected(c, server_id));
        self.set_status(server_id, ConnState::Connected, latency, None);
        audit::record(
            &self.db,
            &self.emitter,
            Audit {
                server_id: Some(server_id),
                category: "connection",
                action: "Bağlandı",
                detail: Some(&format!(
                    "{}@{}:{}",
                    profile.username, profile.host, profile.port
                )),
                status: "ok",
                actor: "user",
            },
        );
        self.spawn_watchdog(server_id.to_string(), session);
        if let Ok(hooks) = self.on_connected.lock() {
            for h in hooks.iter() {
                h(server_id.to_string());
            }
        }
        Ok(ConnStatus {
            server_id: server_id.into(),
            state: ConnState::Connected,
            latency_ms: latency,
            message: None,
        })
    }

    fn spawn_watchdog(self: &Arc<Self>, server_id: String, session: Arc<ServerSession>) {
        let mgr = Arc::downgrade(self);
        tokio::spawn(async move {
            let mut tick = 0u32;
            loop {
                tokio::select! {
                    _ = tokio::time::sleep(WATCH_INTERVAL) => {}
                    _ = session.shutdown.cancelled() => return,
                }
                let Some(mgr) = mgr.upgrade() else { return };
                tick += 1;
                if !session.is_closed() {
                    if tick % PING_EVERY == 0 {
                        match session.ping().await {
                            Ok(ms) => {
                                mgr.set_status(&server_id, ConnState::Connected, Some(ms), None)
                            }
                            Err(e) => log::warn!("ping başarısız {server_id}: {e}"),
                        }
                    }
                    continue;
                }
                // Connection dropped unexpectedly.
                session.shutdown.cancel();
                mgr.sessions.write().await.remove(&server_id);
                let manual = mgr
                    .manual_disconnect
                    .lock()
                    .map(|m| m.contains(&server_id))
                    .unwrap_or(false);
                let auto = mgr
                    .db
                    .with(|c| servers::get(c, &server_id))
                    .map(|p| p.auto_reconnect)
                    .unwrap_or(false);
                if manual {
                    mgr.set_status(
                        &server_id,
                        ConnState::Disconnected,
                        None,
                        Some("Bağlantı kesildi".into()),
                    );
                    return;
                }
                if !auto {
                    mgr.set_lost(
                        &server_id,
                        ConnState::Disconnected,
                        "Bağlantı kesildi".into(),
                    );
                    return;
                }
                mgr.reconnect_loop(server_id.clone()).await;
                return;
            }
        });
    }

    async fn reconnect_loop(self: &Arc<Self>, server_id: String) {
        for attempt in 1..=MAX_RECONNECT_ATTEMPTS {
            if self
                .manual_disconnect
                .lock()
                .map(|m| m.contains(&server_id))
                .unwrap_or(false)
            {
                return;
            }
            self.set_status(
                &server_id,
                ConnState::Reconnecting,
                None,
                Some(format!(
                    "Yeniden bağlanılıyor ({attempt}/{MAX_RECONNECT_ATTEMPTS})"
                )),
            );
            let delay = Duration::from_secs((2u64.pow(attempt)).min(30));
            tokio::time::sleep(delay).await;
            match self.connect_inner(&server_id).await {
                Ok(_) => return,
                // Host key problems must never be retried automatically.
                Err(
                    e @ (AppError::HostKeyMismatch(_)
                    | AppError::HostKeyUnknown(_)
                    | AppError::AuthFailed(_)),
                ) => {
                    self.set_lost(&server_id, ConnState::Error, e.to_string());
                    return;
                }
                Err(e) => log::warn!("yeniden bağlanma denemesi {attempt} başarısız: {e}"),
            }
        }
        self.set_lost(
            &server_id,
            ConnState::Disconnected,
            "Yeniden bağlanılamadı".into(),
        );
    }

    pub async fn disconnect(&self, server_id: &str) -> AppResult<()> {
        if let Ok(mut m) = self.manual_disconnect.lock() {
            m.insert(server_id.to_string());
        }
        if let Some(s) = self.sessions.write().await.remove(server_id) {
            s.close().await;
            audit::record(
                &self.db,
                &self.emitter,
                Audit {
                    server_id: Some(server_id),
                    category: "connection",
                    action: "Bağlantı kapatıldı",
                    detail: None,
                    status: "ok",
                    actor: "user",
                },
            );
        }
        self.set_status(server_id, ConnState::Disconnected, None, None);
        Ok(())
    }

    pub async fn disconnect_all(&self) {
        let all: Vec<_> = self.sessions.write().await.drain().collect();
        for (_, s) in all {
            s.close().await;
        }
    }
}
