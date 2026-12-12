//! Pure alert logic for background desktop notifications: thresholds, conditions and the
//! dedupe/cooldown book. No I/O, so it is unit-testable.

use crate::monitoring::Metrics;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::time::{Duration, Instant};

/// The same alert for the same server is not repeated more often than this.
pub const COOLDOWN: Duration = Duration::from_secs(30 * 60);
/// CPU must stay above the threshold for this many consecutive background samples.
pub const CPU_SUSTAIN_SAMPLES: u32 = 2;
const DEFAULT_THRESHOLD: f64 = 90.0;

fn value_f64(v: &Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
}

/// Boolean setting with a default (missing or non-boolean values use the default).
pub fn bool_setting(s: &BTreeMap<String, Value>, key: &str, default: bool) -> bool {
    s.get(key).and_then(Value::as_bool).unwrap_or(default)
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Thresholds {
    pub cpu: f64,
    pub mem: f64,
    pub disk: f64,
}

impl Thresholds {
    /// Reads `alerts.cpu|mem|disk` with the same validation as the frontend
    /// (`HealthAlerts.tsx`): a number in (0, 100], otherwise 90.
    pub fn from_settings(s: &BTreeMap<String, Value>) -> Self {
        let t = |k: &str| {
            s.get(k)
                .and_then(value_f64)
                .filter(|v| v.is_finite() && *v > 0.0 && *v <= 100.0)
                .unwrap_or(DEFAULT_THRESHOLD)
        };
        Self {
            cpu: t("alerts.cpu"),
            mem: t("alerts.mem"),
            disk: t("alerts.disk"),
        }
    }
}

/// An alert condition that is currently true for one server.
#[derive(Debug, Clone, PartialEq)]
pub struct Condition {
    /// Stable key, prefixed with its scope (`metric:`, `pm2:`, `unit:`, `conn`).
    pub key: String,
    pub title: String,
    pub body: String,
}

fn pct(v: f64) -> String {
    format!("%{v:.0}")
}

/// Metric conditions for one sample. `cpu_streak` counts consecutive samples above the
/// CPU threshold and is kept by the caller per server.
pub fn metric_conditions(m: &Metrics, t: &Thresholds, cpu_streak: &mut u32) -> Vec<Condition> {
    let mut out = Vec::new();
    match m.cpu_percent {
        Some(c) if c >= t.cpu => *cpu_streak += 1,
        Some(_) => *cpu_streak = 0,
        None => {}
    }
    if *cpu_streak >= CPU_SUSTAIN_SAMPLES {
        out.push(Condition {
            key: "metric:cpu".into(),
            title: "CPU kullanımı sürekli yüksek".into(),
            body: format!(
                "{} (eşik {}), birkaç dakikadır",
                pct(m.cpu_percent.unwrap_or(0.0)),
                pct(t.cpu)
            ),
        });
    }
    if m.mem_total > 0 {
        let used = m.mem_used as f64 / m.mem_total as f64 * 100.0;
        if used >= t.mem {
            out.push(Condition {
                key: "metric:mem".into(),
                title: "Bellek azaldı".into(),
                body: format!("Bellek kullanımı {} (eşik {})", pct(used), pct(t.mem)),
            });
        }
    }
    if m.disk_total > 0 {
        let used = m.disk_used as f64 / m.disk_total as f64 * 100.0;
        if used >= t.disk {
            out.push(Condition {
                key: "metric:disk".into(),
                title: "Disk doluluğu yüksek: /".into(),
                body: format!("Kök disk {} dolu (eşik {})", pct(used), pct(t.disk)),
            });
        }
    }
    out
}

/// PM2 statuses that count as a problem.
pub fn pm2_bad(status: &str) -> bool {
    matches!(status, "errored" | "stopped")
}

pub fn pm2_condition(name: &str, status: &str) -> Condition {
    let what = if status == "errored" {
        "hata verdi"
    } else {
        "durdu"
    };
    Condition {
        key: format!("pm2:{name}"),
        title: format!("PM2 uygulaması {what}: {name}"),
        body: format!("Durum: {status}"),
    }
}

pub fn unit_condition(name: &str) -> Condition {
    Condition {
        key: format!("unit:{name}"),
        title: format!("Servis başarısız: {name}"),
        body: "systemd birimi failed durumuna geçti".into(),
    }
}

/// Tracks a set of "bad" items (failed units, errored PM2 apps) and reports only the ones
/// that became bad after watching started. Items bad at the first observation form a
/// baseline; once such an item recovers it leaves the baseline and can be reported later.
#[derive(Debug, Default)]
pub struct NewlyBad {
    baseline: Option<HashSet<String>>,
}

impl NewlyBad {
    pub fn update(&mut self, bad: &HashSet<String>) -> Vec<String> {
        let Some(base) = self.baseline.as_mut() else {
            self.baseline = Some(bad.clone());
            return Vec::new();
        };
        base.retain(|x| bad.contains(x));
        let mut v: Vec<String> = bad.difference(base).cloned().collect();
        v.sort();
        v
    }
}

#[derive(Debug, Default)]
struct Entry {
    /// Notified during the current (still active) episode.
    notified: bool,
    last_fired: Option<Instant>,
}

/// Dedupe + cooldown: a condition fires once per episode (until it resolves), and never
/// more than once per `cooldown` for the same server and key. A condition that comes back
/// within the cooldown stays quiet; if it is still active after the cooldown, it fires then.
#[derive(Debug)]
pub struct AlertBook {
    cooldown: Duration,
    entries: HashMap<(String, String), Entry>,
}

impl Default for AlertBook {
    fn default() -> Self {
        Self::new(COOLDOWN)
    }
}

impl AlertBook {
    pub fn new(cooldown: Duration) -> Self {
        Self {
            cooldown,
            entries: HashMap::new(),
        }
    }

    /// Report a condition's current state; returns true when a notification should go out.
    pub fn observe(&mut self, server: &str, key: &str, active: bool, now: Instant) -> bool {
        let id = (server.to_string(), key.to_string());
        if !active {
            if let Some(e) = self.entries.get_mut(&id) {
                e.notified = false;
            }
            return false;
        }
        let e = self.entries.entry(id).or_default();
        if e.notified {
            return false;
        }
        if let Some(t) = e.last_fired {
            if now.saturating_duration_since(t) < self.cooldown {
                return false;
            }
        }
        e.notified = true;
        e.last_fired = Some(now);
        true
    }

    /// Sync every condition of one scope (key prefix) for a server: keys missing from
    /// `active` are resolved, and the active ones that should fire now are returned.
    pub fn sync(
        &mut self,
        server: &str,
        scope: &str,
        active: &[Condition],
        now: Instant,
    ) -> Vec<Condition> {
        let keys: HashSet<&str> = active.iter().map(|c| c.key.as_str()).collect();
        let cooldown = self.cooldown;
        self.entries.retain(|(s, k), e| {
            if s == server && k.starts_with(scope) && !keys.contains(k.as_str()) {
                e.notified = false;
                // Forget resolved entries whose cooldown is over.
                return e
                    .last_fired
                    .is_some_and(|t| now.saturating_duration_since(t) < cooldown);
            }
            true
        });
        active
            .iter()
            .filter(|c| self.observe(server, &c.key, true, now))
            .cloned()
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn settings(v: Value) -> BTreeMap<String, Value> {
        serde_json::from_value(v).unwrap()
    }

    #[test]
    fn thresholds_from_settings_validate_like_frontend() {
        let t = Thresholds::from_settings(&settings(json!({
            "alerts.cpu": 75, "alerts.mem": "85", "alerts.disk": 0
        })));
        assert_eq!(
            t,
            Thresholds {
                cpu: 75.0,
                mem: 85.0,
                disk: 90.0
            }
        );
        let t = Thresholds::from_settings(&settings(json!({ "alerts.cpu": 150 })));
        assert_eq!(t.cpu, 90.0);
        assert_eq!(Thresholds::from_settings(&BTreeMap::new()).mem, 90.0);
    }

    #[test]
    fn bool_setting_defaults() {
        let s = settings(json!({ "a": false, "b": "x" }));
        assert!(!bool_setting(&s, "a", true));
        assert!(bool_setting(&s, "b", true));
        assert!(bool_setting(&s, "missing", true));
    }

    fn metrics(cpu: Option<f64>, mem_pct: u64, disk_pct: u64) -> Metrics {
        Metrics {
            cpu_percent: cpu,
            mem_total: 100,
            mem_used: mem_pct,
            disk_total: 100,
            disk_used: disk_pct,
            ..Default::default()
        }
    }

    const T: Thresholds = Thresholds {
        cpu: 90.0,
        mem: 90.0,
        disk: 80.0,
    };

    fn keys(c: &[Condition]) -> Vec<&str> {
        c.iter().map(|c| c.key.as_str()).collect()
    }

    #[test]
    fn mem_and_disk_thresholds() {
        let mut streak = 0;
        assert!(metric_conditions(&metrics(None, 89, 79), &T, &mut streak).is_empty());
        let c = metric_conditions(&metrics(None, 90, 80), &T, &mut streak);
        assert_eq!(keys(&c), ["metric:mem", "metric:disk"]);
        assert_eq!(c[1].body, "Kök disk %80 dolu (eşik %80)");
    }

    #[test]
    fn cpu_must_be_sustained() {
        let mut streak = 0;
        // First sample has no CPU value yet: no change.
        assert!(metric_conditions(&metrics(None, 0, 0), &T, &mut streak).is_empty());
        assert!(metric_conditions(&metrics(Some(95.0), 0, 0), &T, &mut streak).is_empty());
        let c = metric_conditions(&metrics(Some(97.0), 0, 0), &T, &mut streak);
        assert_eq!(keys(&c), ["metric:cpu"]);
        // A dip below the threshold resets the streak.
        assert!(metric_conditions(&metrics(Some(50.0), 0, 0), &T, &mut streak).is_empty());
        assert!(metric_conditions(&metrics(Some(99.0), 0, 0), &T, &mut streak).is_empty());
    }

    #[test]
    fn book_fires_once_per_episode() {
        let mut b = AlertBook::new(Duration::from_secs(1800));
        let t0 = Instant::now();
        assert!(b.observe("s1", "metric:disk", true, t0));
        assert!(!b.observe("s1", "metric:disk", true, t0 + Duration::from_secs(60)));
        // Still active long after the cooldown: no repeat within the same episode.
        assert!(!b.observe("s1", "metric:disk", true, t0 + Duration::from_secs(7200)));
        // Other servers and keys are independent.
        assert!(b.observe("s2", "metric:disk", true, t0));
        assert!(b.observe("s1", "metric:mem", true, t0));
    }

    #[test]
    fn book_cooldown_after_resolve() {
        let mut b = AlertBook::new(Duration::from_secs(1800));
        let t0 = Instant::now();
        let at = |s| t0 + Duration::from_secs(s);
        assert!(b.observe("s", "k", true, t0));
        assert!(!b.observe("s", "k", false, at(60)));
        // Comes back within the cooldown: suppressed.
        assert!(!b.observe("s", "k", true, at(120)));
        // Still active once the cooldown is over: fires.
        assert!(b.observe("s", "k", true, at(1800)));
        // Resolve and come back after the cooldown: fires again.
        assert!(!b.observe("s", "k", false, at(1900)));
        assert!(b.observe("s", "k", true, at(3700)));
    }

    #[test]
    fn book_sync_resolves_missing_keys_in_scope_only() {
        let mut b = AlertBook::new(Duration::from_secs(10));
        let t0 = Instant::now();
        let cpu = Condition {
            key: "metric:cpu".into(),
            title: String::new(),
            body: String::new(),
        };
        let unit = unit_condition("x.service");
        assert_eq!(
            b.sync("s", "metric:", std::slice::from_ref(&cpu), t0).len(),
            1
        );
        assert_eq!(
            b.sync("s", "unit:", std::slice::from_ref(&unit), t0).len(),
            1
        );
        // metric:cpu resolves; the unit condition in another scope stays notified.
        assert!(b.sync("s", "metric:", &[], t0).is_empty());
        let later = t0 + Duration::from_secs(20);
        assert_eq!(keys(&b.sync("s", "metric:", &[cpu], later)), ["metric:cpu"]);
        assert!(b.sync("s", "unit:", &[unit], later).is_empty());
    }

    #[test]
    fn newly_bad_ignores_baseline_until_it_recovers() {
        let set = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<HashSet<_>>();
        let mut n = NewlyBad::default();
        assert!(n.update(&set(&["old.service"])).is_empty());
        assert!(n.update(&set(&["old.service"])).is_empty());
        assert_eq!(
            n.update(&set(&["old.service", "new.service"])),
            ["new.service"]
        );
        // old recovers, then fails again: now it is new.
        assert_eq!(n.update(&set(&["new.service"])), ["new.service"]);
        assert_eq!(
            n.update(&set(&["new.service", "old.service"])),
            ["new.service", "old.service"]
        );
    }

    #[test]
    fn pm2_conditions() {
        assert!(pm2_bad("errored") && pm2_bad("stopped") && !pm2_bad("online"));
        assert_eq!(
            pm2_condition("api", "errored").title,
            "PM2 uygulaması hata verdi: api"
        );
        assert_eq!(pm2_condition("api", "stopped").key, "pm2:api");
    }
}
