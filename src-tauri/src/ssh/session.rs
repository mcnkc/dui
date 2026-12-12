//! A live, authenticated connection to one server. All features open channels on it.

use super::handler::{ClientHandler, ForwardTable};
use crate::core::error::{AppError, AppResult};
use crate::security::shell::quote;
use russh::client::Handle;
use russh::ChannelMsg;
use russh_sftp::client::SftpSession;
use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(60);
const SFTP_CHECK_EVERY: Duration = Duration::from_secs(10);
const MAX_OUTPUT: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecOutput {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
    pub truncated: bool,
    pub duration_ms: u64,
}

impl ExecOutput {
    pub fn ok(&self) -> bool {
        self.exit_code == 0
    }
    /// Convert a non-zero exit into an error.
    pub fn check(self) -> AppResult<ExecOutput> {
        if self.ok() {
            Ok(self)
        } else {
            let msg = if self.stderr.trim().is_empty() {
                self.stdout.clone()
            } else {
                self.stderr.clone()
            };
            Err(AppError::Command {
                code: self.exit_code,
                stderr: msg.trim().chars().take(4000).collect(),
            })
        }
    }
}

#[derive(Clone)]
pub struct ExecOptions {
    pub timeout: Duration,
    pub cancel: Option<CancellationToken>,
    pub stdin: Option<Vec<u8>>,
}

impl Default for ExecOptions {
    fn default() -> Self {
        Self {
            timeout: DEFAULT_TIMEOUT,
            cancel: None,
            stdin: None,
        }
    }
}

impl ExecOptions {
    pub fn timeout(secs: u64) -> Self {
        Self {
            timeout: Duration::from_secs(secs),
            ..Default::default()
        }
    }
}

pub struct ServerSession {
    pub server_id: String,
    pub username: String,
    pub handle: Handle<ClientHandler>,
    pub forwards: ForwardTable,
    /// Cached SFTP session and when it was last known to be alive.
    sftp: Mutex<Option<(Arc<SftpSession>, Instant)>>,
    pub connected_at: Instant,
    latency_ms: AtomicU64,
    /// Cancelled when the session is torn down; child tasks (terminals, tunnels) watch it.
    pub shutdown: CancellationToken,
    sudo_password: Option<String>,
}

impl ServerSession {
    pub fn new(
        server_id: String,
        username: String,
        handle: Handle<ClientHandler>,
        forwards: ForwardTable,
        sudo_password: Option<String>,
    ) -> Self {
        Self {
            server_id,
            username,
            handle,
            forwards,
            sftp: Mutex::new(None),
            connected_at: Instant::now(),
            latency_ms: AtomicU64::new(0),
            shutdown: CancellationToken::new(),
            sudo_password,
        }
    }

    pub fn is_closed(&self) -> bool {
        self.handle.is_closed()
    }

    pub fn latency_ms(&self) -> u64 {
        self.latency_ms.load(Ordering::Relaxed)
    }

    /// Measure round-trip latency with a trivial command.
    pub async fn ping(&self) -> AppResult<u64> {
        let t = Instant::now();
        self.exec("true", ExecOptions::timeout(10)).await?;
        let ms = t.elapsed().as_millis() as u64;
        self.latency_ms.store(ms, Ordering::Relaxed);
        Ok(ms)
    }

    /// Run a command and collect its output. `command` must already be safely quoted.
    pub async fn exec(&self, command: &str, opts: ExecOptions) -> AppResult<ExecOutput> {
        let started = Instant::now();
        let mut ch = self.handle.channel_open_session().await?;
        ch.exec(true, command).await?;
        if let Some(input) = opts.stdin.as_deref() {
            ch.data(input).await?;
            ch.eof().await?;
        }
        let cancel = opts.cancel.clone().unwrap_or_default();
        let deadline = tokio::time::sleep(opts.timeout);
        tokio::pin!(deadline);
        let mut stdout = Vec::new();
        let mut stderr = Vec::new();
        let mut code: Option<u32> = None;
        let mut truncated = false;
        loop {
            tokio::select! {
                msg = ch.wait() => match msg {
                    Some(ChannelMsg::Data { data }) => {
                        if stdout.len() + data.len() <= MAX_OUTPUT { stdout.extend_from_slice(&data) } else { truncated = true }
                    }
                    Some(ChannelMsg::ExtendedData { data, .. }) => {
                        if stderr.len() + data.len() <= MAX_OUTPUT { stderr.extend_from_slice(&data) } else { truncated = true }
                    }
                    Some(ChannelMsg::ExitStatus { exit_status }) => code = Some(exit_status),
                    Some(ChannelMsg::ExitSignal { .. }) => { code.get_or_insert(255); }
                    Some(_) => {}
                    None => break,
                },
                _ = &mut deadline => {
                    let _ = ch.close().await;
                    return Err(AppError::Timeout);
                }
                _ = cancel.cancelled() => {
                    let _ = ch.signal(russh::Sig::INT).await;
                    let _ = ch.close().await;
                    return Err(AppError::Cancelled);
                }
                _ = self.shutdown.cancelled() => return Err(AppError::NotConnected),
            }
        }
        Ok(ExecOutput {
            stdout: String::from_utf8_lossy(&stdout).into_owned(),
            stderr: String::from_utf8_lossy(&stderr).into_owned(),
            exit_code: code.map(|c| c as i32).unwrap_or(-1),
            truncated,
            duration_ms: started.elapsed().as_millis() as u64,
        })
    }

    /// Run `sh -c <script>` with root privileges. Uses passwordless sudo when available.
    /// Otherwise the stored login password is validated by `sudo -S -k -v` (the only reader
    /// of stdin) and the script runs via `sudo -n` with stdin from /dev/null, so the password
    /// can never reach the script. The password never appears in argv.
    pub async fn exec_privileged(&self, script: &str, opts: ExecOptions) -> AppResult<ExecOutput> {
        if self.username == "root" {
            return self.exec(&format!("sh -c {}", quote(script)), opts).await;
        }
        let probe = self
            .exec("sudo -n sh -c true", ExecOptions::timeout(15))
            .await?;
        if probe.ok() {
            return self
                .exec(&format!("sudo -n sh -c {}", quote(script)), opts)
                .await;
        }
        let needs_pw =
            probe.stderr.contains("password") || probe.stderr.contains("terminal is required");
        match (&self.sudo_password, needs_pw) {
            (Some(pw), true) => {
                let mut stdin = pw.clone().into_bytes();
                stdin.push(b'\n');
                let opts = ExecOptions { stdin: Some(stdin), ..opts };
                // Validate the password (only reader of stdin), run the script with stdin
                // detached, then drop the cached sudo timestamp.
                let line = format!("sudo -S -k -v -p '' && {{ sudo -n sh -c {} </dev/null; rc=$?; sudo -k; exit $rc; }}", quote(script));
                let out = self.exec(&line, opts).await?;
                if out.stderr.contains("incorrect password") || out.stderr.contains("Sorry, try again") {
                    return Err(AppError::AuthFailed("sudo parolası reddedildi".into()));
                }
                Ok(out)
            }
            (None, true) => Err(AppError::AuthFailed(
                "sudo parola istiyor; parolasız sudo yapılandırın veya parola ile kimlik doğrulama kullanın".into(),
            )),
            _ => Err(AppError::AuthFailed(format!("sudo kullanılamıyor: {}", probe.stderr.trim()))),
        }
    }

    /// Lazily open (and cache) the SFTP subsystem.
    pub async fn sftp(&self) -> AppResult<Arc<SftpSession>> {
        let mut guard = self.sftp.lock().await;
        if let Some((s, checked)) = guard.as_mut() {
            // The SFTP channel can die while SSH stays up (it then fails every request with
            // "sender dropped"): re-check it at most every 10 s and reopen when it is gone.
            if checked.elapsed() < SFTP_CHECK_EVERY {
                return Ok(s.clone());
            }
            let alive = tokio::time::timeout(Duration::from_secs(5), s.canonicalize("."))
                .await
                .is_ok_and(|r| r.is_ok());
            if alive {
                *checked = Instant::now();
                return Ok(s.clone());
            }
            log::warn!("SFTP oturumu yanıt vermiyor, yeniden açılıyor");
            *guard = None;
        }
        let ch = self.handle.channel_open_session().await?;
        ch.request_subsystem(true, "sftp").await?;
        let s = Arc::new(SftpSession::new(ch.into_stream()).await?);
        s.set_timeout(30);
        *guard = Some((s.clone(), Instant::now()));
        Ok(s)
    }

    /// Drop the cached SFTP session (e.g. after a protocol error).
    pub async fn reset_sftp(&self) {
        *self.sftp.lock().await = None;
    }

    pub async fn close(&self) {
        self.shutdown.cancel();
        let _ = self
            .handle
            .disconnect(russh::Disconnect::ByApplication, "", "tr")
            .await;
    }
}

/// Wrap a command so it runs in a login shell (loads nvm/asdf PATH entries for pm2, node…).
pub fn login_shell(command: &str) -> String {
    let q = quote(command);
    format!("if command -v bash >/dev/null 2>&1; then exec bash -lc {q}; else exec sh -lc {q}; fi")
}
