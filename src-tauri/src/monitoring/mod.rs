//! Agentless resource monitoring: a single SSH exec reads /proc and sysfs, and rates
//! are computed from consecutive samples kept per server.

pub mod logs;

use crate::core::error::AppResult;
use crate::security::shell::quote;
use crate::ssh::{ExecOptions, ServerSession};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Instant;

const SAMPLE_SCRIPT: &str = r#"
echo "@@stat"; head -n1 /proc/stat
echo "@@mem"; grep -E '^(MemTotal|MemAvailable|MemFree|Buffers|Cached|SwapTotal|SwapFree):' /proc/meminfo
echo "@@net"; tail -n +3 /proc/net/dev
echo "@@disk"; cat /proc/diskstats
echo "@@load"; cat /proc/loadavg
echo "@@uptime"; cut -d. -f1 /proc/uptime
echo "@@nproc"; nproc
echo "@@df"; df -B1 -P / | tail -n1
echo "@@temp"; for z in /sys/class/thermal/thermal_zone*/temp; do [ -r "$z" ] && cat "$z"; done 2>/dev/null
"#;

#[derive(Debug, Clone, Default)]
struct Raw {
    cpu_total: u64,
    cpu_idle: u64,
    rx: u64,
    tx: u64,
    disk_read: u64,
    disk_write: u64,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Metrics {
    pub ts: i64,
    /// None on the first sample (rates need two samples).
    pub cpu_percent: Option<f64>,
    pub cores: u32,
    pub load: [f64; 3],
    pub mem_total: u64,
    pub mem_used: u64,
    pub mem_available: u64,
    pub mem_cached: u64,
    pub swap_total: u64,
    pub swap_used: u64,
    pub disk_total: u64,
    pub disk_used: u64,
    pub net_rx_bps: Option<f64>,
    pub net_tx_bps: Option<f64>,
    pub disk_read_bps: Option<f64>,
    pub disk_write_bps: Option<f64>,
    pub uptime_secs: u64,
    pub temperature_c: Option<f64>,
}

pub struct Monitor {
    prev: Mutex<HashMap<String, (Instant, Raw)>>,
}

impl Default for Monitor {
    fn default() -> Self {
        Self::new()
    }
}

impl Monitor {
    pub fn new() -> Self {
        Self {
            prev: Mutex::new(HashMap::new()),
        }
    }

    pub async fn sample(&self, s: &ServerSession) -> AppResult<Metrics> {
        let out = s
            .exec(
                &format!("sh -c {}", quote(SAMPLE_SCRIPT)),
                ExecOptions::timeout(15),
            )
            .await?;
        let (mut m, raw) = parse(&out.stdout);
        let now = Instant::now();
        let mut prev = self.prev.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((t, p)) = prev.get(&s.server_id) {
            let dt = now.duration_since(*t).as_secs_f64().max(0.001);
            let dtot = raw.cpu_total.saturating_sub(p.cpu_total) as f64;
            let didle = raw.cpu_idle.saturating_sub(p.cpu_idle) as f64;
            if dtot > 0.0 {
                m.cpu_percent = Some(((dtot - didle) / dtot * 100.0).clamp(0.0, 100.0));
            }
            m.net_rx_bps = Some(raw.rx.saturating_sub(p.rx) as f64 / dt);
            m.net_tx_bps = Some(raw.tx.saturating_sub(p.tx) as f64 / dt);
            m.disk_read_bps = Some(raw.disk_read.saturating_sub(p.disk_read) as f64 / dt);
            m.disk_write_bps = Some(raw.disk_write.saturating_sub(p.disk_write) as f64 / dt);
        }
        prev.insert(s.server_id.clone(), (now, raw));
        Ok(m)
    }
}

fn parse(out: &str) -> (Metrics, Raw) {
    let sec = crate::system::sections(out);
    let get = |k: &str| sec.get(k).cloned().unwrap_or_default();
    let mut m = Metrics {
        ts: chrono::Utc::now().timestamp_millis(),
        ..Default::default()
    };
    let mut raw = Raw::default();
    if let Some(l) = get("stat").first() {
        let v: Vec<u64> = l
            .split_whitespace()
            .skip(1)
            .filter_map(|x| x.parse().ok())
            .collect();
        raw.cpu_total = v.iter().take(8).sum();
        raw.cpu_idle = v.get(3).copied().unwrap_or(0) + v.get(4).copied().unwrap_or(0);
    }
    let mut mem: HashMap<String, u64> = HashMap::new();
    for l in get("mem") {
        if let Some((k, v)) = l.split_once(':') {
            mem.insert(
                k.into(),
                v.split_whitespace()
                    .next()
                    .and_then(|n| n.parse().ok())
                    .unwrap_or(0)
                    * 1024,
            );
        }
    }
    m.mem_total = mem.get("MemTotal").copied().unwrap_or(0);
    m.mem_available = mem
        .get("MemAvailable")
        .copied()
        .unwrap_or_else(|| mem.get("MemFree").copied().unwrap_or(0));
    m.mem_used = m.mem_total.saturating_sub(m.mem_available);
    m.mem_cached =
        mem.get("Cached").copied().unwrap_or(0) + mem.get("Buffers").copied().unwrap_or(0);
    m.swap_total = mem.get("SwapTotal").copied().unwrap_or(0);
    m.swap_used = m
        .swap_total
        .saturating_sub(mem.get("SwapFree").copied().unwrap_or(0));
    for l in get("net") {
        let Some((iface, rest)) = l.split_once(':') else {
            continue;
        };
        if iface.trim() == "lo" {
            continue;
        }
        let v: Vec<u64> = rest
            .split_whitespace()
            .filter_map(|x| x.parse().ok())
            .collect();
        raw.rx += v.first().copied().unwrap_or(0);
        raw.tx += v.get(8).copied().unwrap_or(0);
    }
    for l in get("disk") {
        let p: Vec<&str> = l.split_whitespace().collect();
        if p.len() < 10 {
            continue;
        }
        let name = p[2];
        // whole physical disks only (skip partitions, loop, ram devices)
        let whole = (name.starts_with("sd")
            || name.starts_with("vd")
            || name.starts_with("xvd")
            || name.starts_with("hd"))
            && !name
                .chars()
                .last()
                .map(|c| c.is_ascii_digit())
                .unwrap_or(true)
            || (name.starts_with("nvme") && !name.contains('p'))
            || (name.starts_with("mmcblk") && !name.contains('p'));
        if whole {
            raw.disk_read += p[5].parse::<u64>().unwrap_or(0) * 512;
            raw.disk_write += p[9].parse::<u64>().unwrap_or(0) * 512;
        }
    }
    if let Some(l) = get("load").first() {
        let v: Vec<f64> = l
            .split_whitespace()
            .take(3)
            .filter_map(|x| x.parse().ok())
            .collect();
        if v.len() == 3 {
            m.load = [v[0], v[1], v[2]];
        }
    }
    m.uptime_secs = get("uptime")
        .first()
        .and_then(|v| v.trim().parse().ok())
        .unwrap_or(0);
    m.cores = get("nproc")
        .first()
        .and_then(|v| v.trim().parse().ok())
        .unwrap_or(1);
    if let Some(l) = get("df").first() {
        let p: Vec<&str> = l.split_whitespace().collect();
        if p.len() >= 4 {
            m.disk_total = p[1].parse().unwrap_or(0);
            m.disk_used = p[2].parse().unwrap_or(0);
        }
    }
    m.temperature_c = get("temp")
        .iter()
        .filter_map(|v| v.trim().parse::<f64>().ok())
        .map(|v| v / 1000.0)
        .filter(|v| *v > 0.0 && *v < 150.0)
        .reduce(f64::max);
    (m, raw)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessInfo {
    pub pid: u32,
    pub ppid: u32,
    pub user: String,
    pub cpu: f64,
    pub mem: f64,
    pub rss: u64,
    pub elapsed_secs: u64,
    pub state: String,
    pub command: String,
    pub args: String,
}

pub fn parse_ps(out: &str) -> Vec<ProcessInfo> {
    out.lines()
        .filter_map(|l| {
            let mut p = l.split_whitespace();
            let pid = p.next()?.parse().ok()?;
            let ppid = p.next()?.parse().ok()?;
            let user = p.next()?.to_string();
            let cpu = p.next()?.parse().ok()?;
            let mem = p.next()?.parse().ok()?;
            let rss: u64 = p.next()?.parse().ok()?;
            let elapsed_secs = p.next()?.parse().ok()?;
            let state = p.next()?.to_string();
            let command = p.next()?.to_string();
            let args = p.collect::<Vec<_>>().join(" ");
            Some(ProcessInfo {
                pid,
                ppid,
                user,
                cpu,
                mem,
                rss: rss * 1024,
                elapsed_secs,
                state,
                command,
                args,
            })
        })
        .collect()
}

pub async fn processes(s: &ServerSession, limit: u32) -> AppResult<Vec<ProcessInfo>> {
    let c = format!("ps -eo pid=,ppid=,user=,pcpu=,pmem=,rss=,etimes=,stat=,comm=,args= --sort=-pcpu | head -n {}", limit.clamp(1, 1000));
    let out = s.exec(&c, ExecOptions::timeout(20)).await?.check()?;
    Ok(parse_ps(&out.stdout))
}

pub async fn kill(s: &ServerSession, pid: u32, signal: &str, sudo: bool) -> AppResult<()> {
    let sig = match signal {
        "TERM" | "KILL" | "HUP" | "INT" | "STOP" | "CONT" => signal,
        _ => {
            return Err(crate::core::error::AppError::Validation(
                "geçersiz sinyal".into(),
            ))
        }
    };
    if pid <= 1 {
        return Err(crate::core::error::AppError::Validation(
            "PID 1 veya daha düşük sonlandırılamaz".into(),
        ));
    }
    let c = format!("kill -s {sig} {pid}");
    let out = if sudo {
        s.exec_privileged(&c, ExecOptions::timeout(15)).await?
    } else {
        s.exec(&c, ExecOptions::timeout(15)).await?
    };
    out.check()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sample() {
        let out = "@@stat\ncpu  100 0 100 800 0 0 0 0 0 0\n@@mem\nMemTotal: 1000 kB\nMemAvailable: 400 kB\nSwapTotal: 100 kB\nSwapFree: 100 kB\n@@net\n  lo: 5 0 0 0 0 0 0 0 5 0 0 0 0 0 0 0\n eth0: 1000 0 0 0 0 0 0 0 2000 0 0 0 0 0 0 0\n@@disk\n   8       0 sda 1 0 10 0 1 0 20 0 0 0 0\n   8       1 sda1 1 0 10 0 1 0 20 0 0 0 0\n@@load\n0.50 0.40 0.30 1/100 123\n@@uptime\n500\n@@nproc\n2\n@@df\n/dev/sda1 1000 600 400 60% /\n@@temp\n45000\n";
        let (m, raw) = parse(out);
        assert_eq!(m.mem_total, 1000 * 1024);
        assert_eq!(m.mem_used, 600 * 1024);
        assert_eq!(raw.cpu_total, 1000);
        assert_eq!(raw.cpu_idle, 800);
        assert_eq!(raw.rx, 1000);
        assert_eq!(raw.tx, 2000);
        assert_eq!(raw.disk_read, 10 * 512);
        assert_eq!(m.disk_used, 600);
        assert_eq!(m.temperature_c, Some(45.0));
        assert_eq!(m.load[0], 0.5);
    }

    #[test]
    fn parses_ps() {
        let p =
            parse_ps("  123     1 www-data  12.5  1.2 20480 3600 S nginx nginx: worker process\n");
        assert_eq!(p[0].pid, 123);
        assert_eq!(p[0].rss, 20480 * 1024);
        assert_eq!(p[0].args, "nginx: worker process");
    }
}
