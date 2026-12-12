//! Background health watcher: samples connected servers at a modest interval and raises
//! native notifications (see `super::deliver` for when they are shown).

use super::alerts::{self, AlertBook, Condition, NewlyBad, Thresholds};
use crate::database::repo::{servers, settings};
use crate::database::Db;
use crate::monitoring::Monitor;
use crate::ssh::manager::ConnState;
use crate::ssh::{ConnectionManager, ExecOptions, ServerSession};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::AppHandle;

const INTERVAL: Duration = Duration::from_secs(60);
const FAILED_UNITS: &str =
    "systemctl list-units --type=service --state=failed --all --no-legend --no-pager --plain";

#[derive(Default)]
struct Track {
    cpu_streak: u32,
    pm2: NewlyBad,
    units: NewlyBad,
}

#[derive(Default)]
struct WatchState {
    book: AlertBook,
    servers: HashMap<String, Track>,
}

pub struct Watcher {
    app: AppHandle,
    db: Arc<Db>,
    conn: Arc<ConnectionManager>,
    /// Own monitor so the CPU rate covers the whole background interval, independent of
    /// the UI poller's samples.
    monitor: Monitor,
    state: Mutex<WatchState>,
}

impl Watcher {
    pub fn new(app: AppHandle, db: Arc<Db>, conn: Arc<ConnectionManager>) -> Arc<Self> {
        Arc::new(Self {
            app,
            db,
            conn,
            monitor: Monitor::new(),
            state: Mutex::new(WatchState::default()),
        })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, WatchState> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn settings(&self) -> std::collections::BTreeMap<String, serde_json::Value> {
        self.db.with(settings::all).unwrap_or_default()
    }

    fn server_name(&self, id: &str) -> String {
        self.db
            .with(|c| servers::get(c, id))
            .map(|p| p.name)
            .unwrap_or_else(|_| id.to_string())
    }

    fn send(&self, server_id: &str, list: Vec<Condition>) {
        if list.is_empty() {
            return;
        }
        let name = self.server_name(server_id);
        for c in list {
            super::deliver(&self.app, &format!("{name}: {}", c.title), &c.body);
        }
    }

    /// Hook up connection events and start the sampling loop.
    pub fn start(self: &Arc<Self>) {
        let w = Arc::downgrade(self);
        self.conn.on_lost(Box::new(move |id, reason| {
            if let Some(w) = w.upgrade() {
                w.connection_lost(&id, &reason);
            }
        }));
        let w = Arc::downgrade(self);
        self.conn.on_connected(Box::new(move |id| {
            if let Some(w) = w.upgrade() {
                w.lock().book.observe(&id, "conn", false, Instant::now());
            }
        }));
        let w = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut tick = tokio::time::interval(INTERVAL);
            tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            loop {
                tick.tick().await;
                w.run_once().await;
            }
        });
    }

    fn connection_lost(&self, server_id: &str, reason: &str) {
        let s = self.settings();
        if !alerts::bool_setting(&s, super::DESKTOP_NOTIFICATIONS, true) {
            return;
        }
        let fire = {
            let mut st = self.lock();
            st.servers.remove(server_id);
            st.book.observe(server_id, "conn", true, Instant::now())
        };
        if fire {
            let c = Condition {
                key: "conn".into(),
                title: "Sunucuya ulaşılamıyor".into(),
                body: reason.to_string(),
            };
            self.send(server_id, vec![c]);
        }
    }

    async fn run_once(&self) {
        let ids: Vec<String> = self
            .conn
            .statuses()
            .into_iter()
            .filter(|s| s.state == ConnState::Connected)
            .map(|s| s.server_id)
            .collect();
        {
            let keep: HashSet<&String> = ids.iter().collect();
            self.lock().servers.retain(|id, _| keep.contains(id));
        }
        if ids.is_empty() {
            return;
        }
        let s = self.settings();
        if !alerts::bool_setting(&s, super::DESKTOP_NOTIFICATIONS, true) {
            return;
        }
        let t = Thresholds::from_settings(&s);
        for id in ids {
            let Ok(session) = self.conn.get(&id).await else {
                continue;
            };
            let fire = self.check_server(&id, &session, &t).await;
            self.send(&id, fire);
        }
    }

    async fn check_server(&self, id: &str, s: &ServerSession, t: &Thresholds) -> Vec<Condition> {
        let metrics = self.monitor.sample(s).await.ok();
        let pm2 = crate::pm2::status(s).await.ok().filter(|p| p.installed);
        let failed = failed_units(s).await.ok();

        let now = Instant::now();
        let mut st = self.lock();
        let WatchState { book, servers } = &mut *st;
        let track = servers.entry(id.to_string()).or_default();
        let mut fire = Vec::new();
        if let Some(m) = metrics {
            let c = alerts::metric_conditions(&m, t, &mut track.cpu_streak);
            fire.extend(book.sync(id, "metric:", &c, now));
        }
        if let Some(p) = pm2 {
            let mut status: HashMap<String, String> = HashMap::new();
            for a in p.apps.iter().filter(|a| alerts::pm2_bad(&a.status)) {
                status.insert(a.name.clone(), a.status.clone());
            }
            let bad: HashSet<String> = status.keys().cloned().collect();
            let c: Vec<Condition> = track
                .pm2
                .update(&bad)
                .iter()
                .map(|n| alerts::pm2_condition(n, &status[n]))
                .collect();
            fire.extend(book.sync(id, "pm2:", &c, now));
        }
        if let Some(units) = failed {
            let c: Vec<Condition> = track
                .units
                .update(&units)
                .iter()
                .map(|u| alerts::unit_condition(u))
                .collect();
            fire.extend(book.sync(id, "unit:", &c, now));
        }
        fire
    }
}

async fn failed_units(s: &ServerSession) -> crate::core::error::AppResult<HashSet<String>> {
    let out = s
        .exec(FAILED_UNITS, ExecOptions::timeout(30))
        .await?
        .check()?;
    Ok(crate::system::services::parse_units(&out.stdout, "")
        .into_iter()
        .filter(|u| u.active == "failed")
        .map(|u| u.name)
        .collect())
}
