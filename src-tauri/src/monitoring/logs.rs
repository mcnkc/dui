//! Log querying (journalctl / log files) and live log streaming over SSH channels.

use crate::core::error::{AppError, AppResult};
use crate::security::shell::{cmd, quote};
use crate::security::validate;
use crate::ssh::session::login_shell;
use crate::ssh::{ConnectionManager, ExecOptions, ServerSession};
use russh::ChannelMsg;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LogSource {
    /// systemd journal, optionally filtered by unit.
    Journal {
        unit: Option<String>,
        priority: Option<u8>,
    },
    /// Authentication log (journal `sshd`/`sudo` or /var/log/auth.log).
    Auth,
    /// Syslog file.
    Syslog,
    /// Arbitrary log file.
    File { path: String },
    /// PM2 application logs.
    Pm2 { name: String },
}

fn journal_args(unit: &Option<String>, priority: Option<u8>) -> AppResult<Vec<String>> {
    let mut a = vec!["--no-pager".to_string(), "-o".into(), "short-iso".into()];
    if let Some(u) = unit.as_deref().filter(|u| !u.is_empty()) {
        validate::identifier("servis", u)?;
        a.extend(["-u".into(), u.into()]);
    }
    if let Some(p) = priority {
        a.extend(["-p".into(), p.min(7).to_string()]);
    }
    Ok(a)
}

fn build(src: &LogSource, lines: u32, follow: bool) -> AppResult<String> {
    let n = lines.clamp(1, 20000).to_string();
    let f = if follow { " -f" } else { "" };
    Ok(match src {
        LogSource::Journal { unit, priority } => {
            let mut a = journal_args(unit, *priority)?;
            a.extend(["-n".into(), n]);
            if follow {
                a.push("-f".into());
            }
            format!("{} 2>&1", cmd("journalctl", &a))
        }
        LogSource::Auth => format!(
            "if [ -r /var/log/auth.log ]; then tail -n {n}{f} /var/log/auth.log; elif [ -r /var/log/secure ]; then tail -n {n}{f} /var/log/secure; else journalctl --no-pager -o short-iso -n {n}{f} _COMM=sshd _COMM=sudo; fi 2>&1"
        ),
        LogSource::Syslog => format!(
            "if [ -r /var/log/syslog ]; then tail -n {n}{f} /var/log/syslog; elif [ -r /var/log/messages ]; then tail -n {n}{f} /var/log/messages; else journalctl --no-pager -o short-iso -n {n}{f}; fi 2>&1"
        ),
        LogSource::File { path } => {
            let p = validate::normalize_remote(path)?;
            format!("tail -n {n}{f} -- {} 2>&1", quote(&p))
        }
        LogSource::Pm2 { name } => {
            validate::identifier("PM2 uygulaması", name)?;
            let mut a = vec!["logs".to_string(), name.clone(), "--raw".into(), "--lines".into(), n];
            if !follow {
                a.push("--nostream".into());
            }
            login_shell(&cmd("pm2", &a))
        }
    })
}

/// One-shot log query with optional server-side grep filter.
pub async fn query(
    s: &ServerSession,
    src: &LogSource,
    lines: u32,
    grep: Option<&str>,
) -> AppResult<String> {
    let mut c = build(src, lines, false)?;
    if let Some(g) = grep.filter(|g| !g.is_empty()) {
        c = format!("{{ {c}; }} | grep -i -e {}", quote(g));
    }
    let script = format!("sh -c {}", quote(&c));
    let out = s.exec(&script, ExecOptions::timeout(60)).await?;
    let needs_root = out.stdout.contains("Permission denied")
        || out.stdout.contains("insufficient permissions")
        || out.stdout.contains("No journal files were opened");
    if needs_root {
        if let Ok(o) = s.exec_privileged(&c, ExecOptions::timeout(60)).await {
            if o.ok() {
                return Ok(o.stdout);
            }
        }
    }
    Ok(out.stdout)
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum StreamEvent {
    Data { text: String },
    End { reason: String },
}

/// Live log streams (`journalctl -f`, `tail -f`, `pm2 logs`).
pub struct LogStreams {
    conn: Arc<ConnectionManager>,
    streams: Mutex<HashMap<String, CancellationToken>>,
}

impl LogStreams {
    pub fn new(conn: Arc<ConnectionManager>) -> Arc<Self> {
        Arc::new(Self {
            conn,
            streams: Mutex::new(HashMap::new()),
        })
    }

    pub async fn start(
        self: &Arc<Self>,
        server_id: &str,
        src: &LogSource,
        lines: u32,
        on_event: Channel<StreamEvent>,
    ) -> AppResult<String> {
        let session = self.conn.get(server_id).await?;
        let c = build(src, lines, true)?;
        let mut ch = session.handle.channel_open_session().await?;
        ch.exec(true, format!("sh -c {}", quote(&c))).await?;
        let id = crate::models::new_id();
        let token = CancellationToken::new();
        self.streams
            .lock()
            .map_err(|_| AppError::Internal("kilit".into()))?
            .insert(id.clone(), token.clone());
        let this = Arc::downgrade(self);
        let sid = id.clone();
        let shutdown = session.shutdown.clone();
        tokio::spawn(async move {
            let mut pending: Vec<u8> = Vec::new();
            let reason = loop {
                tokio::select! {
                    msg = ch.wait() => match msg {
                        Some(ChannelMsg::Data { data }) | Some(ChannelMsg::ExtendedData { data, .. }) => {
                            pending.extend_from_slice(&data);
                            // emit only complete UTF-8 prefix
                            let valid = match std::str::from_utf8(&pending) { Ok(_) => pending.len(), Err(e) => e.valid_up_to() };
                            if valid > 0 {
                                let text = String::from_utf8_lossy(&pending[..valid]).into_owned();
                                pending.drain(..valid);
                                if on_event.send(StreamEvent::Data { text }).is_err() { break "görünüm kapandı".to_string() }
                            }
                        }
                        Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => break "akış sona erdi".to_string(),
                        Some(_) => {}
                    },
                    _ = token.cancelled() => { let _ = ch.close().await; break "durduruldu".into() }
                    _ = shutdown.cancelled() => break "bağlantı kesildi".into(),
                }
            };
            let _ = on_event.send(StreamEvent::End { reason });
            if let Some(t) = this.upgrade() {
                if let Ok(mut m) = t.streams.lock() {
                    m.remove(&sid);
                }
            }
        });
        Ok(id)
    }

    pub fn stop(&self, id: &str) {
        if let Some(t) = self.streams.lock().ok().and_then(|mut m| m.remove(id)) {
            t.cancel();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_safe_commands() {
        let c = build(
            &LogSource::Journal {
                unit: Some("nginx.service".into()),
                priority: Some(3),
            },
            100,
            true,
        )
        .unwrap();
        assert_eq!(
            c,
            "journalctl --no-pager -o short-iso -u nginx.service -p 3 -n 100 -f 2>&1"
        );
        assert!(build(
            &LogSource::Journal {
                unit: Some("x;rm".into()),
                priority: None
            },
            10,
            false
        )
        .is_err());
        let f = build(
            &LogSource::File {
                path: "/var/log/my app.log".into(),
            },
            10,
            false,
        )
        .unwrap();
        assert!(f.contains("'/var/log/my app.log'"));
        assert!(build(
            &LogSource::File {
                path: "relative".into()
            },
            10,
            false
        )
        .is_err());
    }
}
