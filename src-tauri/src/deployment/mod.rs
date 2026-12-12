//! Git-based deployment pipelines: fetch → env → install → build → PM2 → health check,
//! with logged history and rollback.
//!
//! Two layouts exist (column `deployments.layout`):
//! - `inplace` (legacy): `directory` is a git checkout updated in place; rollback resets it
//!   to an earlier commit. Kept unchanged for deployments created before v3.
//! - `releases`: one fresh checkout per deploy under `directory/releases/`, switched
//!   atomically via the `directory/current` symlink (see [`releases`]).

pub mod releases;

use crate::core::audit::{self, Audit};
use crate::core::error::{AppError, AppResult};
use crate::core::events::{SharedEmitter, DEPLOY_EVENT};
use crate::database::repo::deployments as repo;
use crate::database::Db;
use crate::models::Deployment;
use crate::security::shell::{cmd, quote};
use crate::security::validate;
use crate::ssh::session::login_shell;
use crate::ssh::{ConnectionManager, ExecOptions, ServerSession};
use serde_json::json;
use std::sync::Arc;
use tokio_util::sync::CancellationToken;

pub fn validate_deployment(d: &Deployment) -> AppResult<()> {
    if d.name.trim().is_empty() {
        return Err(AppError::Validation("ad gerekli".into()));
    }
    let url = d.repo_url.trim();
    let ok_url = url.starts_with("https://")
        || url.starts_with("ssh://")
        || url.starts_with("git@")
        || url.starts_with("http://");
    if !ok_url || url.contains(char::is_whitespace) {
        return Err(AppError::Validation("geçersiz depo adresi".into()));
    }
    if d.branch.is_empty()
        || d.branch.starts_with('-')
        || !d
            .branch
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._/-".contains(c))
    {
        return Err(AppError::Validation("geçersiz dal adı".into()));
    }
    let dir = validate::normalize_remote(&d.directory)?;
    match d.layout.as_str() {
        releases::LAYOUT_INPLACE => {}
        releases::LAYOUT_RELEASES => {
            if dir != d.directory {
                return Err(AppError::Validation(format!(
                    "dağıtım dizini normalleştirilmiş mutlak bir yol olmalı (ör. {dir})"
                )));
            }
            if !(1..=50).contains(&d.keep_releases) {
                return Err(AppError::Validation(
                    "saklanacak sürüm sayısı 1–50 olmalı".into(),
                ));
            }
        }
        _ => return Err(AppError::Validation("geçersiz dağıtım düzeni".into())),
    }
    if validate::is_protected_path(&dir) {
        return Err(AppError::Validation(
            "dağıtım dizini bir sistem dizini olamaz".into(),
        ));
    }
    if let Some(n) = d.pm2_name.as_deref().filter(|n| !n.is_empty()) {
        validate::identifier("PM2 uygulaması", n)?;
    }
    for k in d.env.keys() {
        if k.is_empty() || !k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            return Err(AppError::Validation(format!(
                "geçersiz ortam değişkeni adı: {k}"
            )));
        }
    }
    Ok(())
}

pub fn env_file(env: &std::collections::BTreeMap<String, String>) -> String {
    env.iter()
        .map(|(k, v)| {
            let needs_quote = v
                .chars()
                .any(|c| c.is_whitespace() || "\"'#$`\\".contains(c));
            if needs_quote {
                format!(
                    "{k}=\"{}\"\n",
                    v.replace('\\', "\\\\")
                        .replace('"', "\\\"")
                        .replace('$', "\\$")
                        .replace('`', "\\`")
                )
            } else {
                format!("{k}={v}\n")
            }
        })
        .collect()
}

struct Runner<'a> {
    db: &'a Db,
    emitter: &'a SharedEmitter,
    session: &'a ServerSession,
    run_id: String,
    deployment_id: String,
    cancel: CancellationToken,
}

impl Runner<'_> {
    fn log(&self, text: &str) {
        let _ = self.db.with(|c| repo::append_log(c, &self.run_id, text));
        self.emitter.emit(DEPLOY_EVENT, json!({ "type": "log", "runId": self.run_id, "deploymentId": self.deployment_id, "text": text }));
    }

    fn step(&self, name: &str, status: &str) {
        self.emitter.emit(DEPLOY_EVENT, json!({ "type": "step", "runId": self.run_id, "deploymentId": self.deployment_id, "step": name, "status": status }));
    }

    async fn sh(&self, label: &str, script: &str, timeout: u64) -> AppResult<String> {
        self.sh_opts(label, script, timeout, true).await
    }

    /// Like [`Runner::sh`]; with `cancellable == false` the command ignores the run's
    /// cancellation token (used for recovery steps that must finish, e.g. switching back).
    async fn sh_opts(
        &self,
        label: &str,
        script: &str,
        timeout: u64,
        cancellable: bool,
    ) -> AppResult<String> {
        self.step(label, "running");
        self.log(&format!("\n▸ {label}\n$ {script}\n"));
        let opts = ExecOptions {
            cancel: cancellable.then(|| self.cancel.clone()),
            ..ExecOptions::timeout(timeout)
        };
        let out = self.session.exec(&login_shell(script), opts).await;
        match out {
            Ok(o) => {
                if !o.stdout.is_empty() {
                    self.log(&o.stdout);
                }
                if !o.stderr.is_empty() {
                    self.log(&o.stderr);
                }
                if o.ok() {
                    self.step(label, "done");
                    Ok(o.stdout)
                } else {
                    self.step(label, "error");
                    Err(AppError::Command {
                        code: o.exit_code,
                        stderr: format!("{label} başarısız"),
                    })
                }
            }
            Err(e) => {
                self.step(label, "error");
                self.log(&format!("✗ {e}\n"));
                Err(e)
            }
        }
    }
}

pub async fn run(
    conn: Arc<ConnectionManager>,
    db: Arc<Db>,
    emitter: SharedEmitter,
    deployment_id: String,
    rollback_to: Option<String>,
    cancel: CancellationToken,
) -> AppResult<String> {
    let d = db.with(|c| repo::get(c, &deployment_id))?;
    let action = match (d.layout.as_str(), rollback_to) {
        (releases::LAYOUT_RELEASES, Some(r)) => Action::RollbackRelease(Some(r)),
        (_, Some(c)) => Action::RollbackCommit(c),
        (_, None) => Action::Deploy,
    };
    start(conn, db, emitter, d, action, cancel).await
}

/// Roll a release-layout deployment back to `release` (default: the one before the active).
pub async fn rollback_release(
    conn: Arc<ConnectionManager>,
    db: Arc<Db>,
    emitter: SharedEmitter,
    deployment_id: String,
    release: Option<String>,
    cancel: CancellationToken,
) -> AppResult<String> {
    let d = db.with(|c| repo::get(c, &deployment_id))?;
    if d.layout != releases::LAYOUT_RELEASES {
        return Err(AppError::Validation(
            "bu dağıtım sürüm düzenini kullanmıyor".into(),
        ));
    }
    start(
        conn,
        db,
        emitter,
        d,
        Action::RollbackRelease(release),
        cancel,
    )
    .await
}

enum Action {
    Deploy,
    /// In-place layout: `git reset --hard <commit>`.
    RollbackCommit(String),
    /// Release layout: switch `current` to the named release (None = previous one).
    RollbackRelease(Option<String>),
}

/// Deployments with a run in progress (one run per deployment at a time).
static RUNNING: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

struct RunningGuard(String);

impl RunningGuard {
    fn acquire(id: &str) -> AppResult<Self> {
        let mut m = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        if m.iter().any(|x| x == id) {
            return Err(AppError::Validation(
                "bu dağıtım için zaten çalışan bir işlem var".into(),
            ));
        }
        m.push(id.to_string());
        Ok(Self(id.to_string()))
    }
}

impl Drop for RunningGuard {
    fn drop(&mut self) {
        let mut m = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        m.retain(|x| x != &self.0);
    }
}

async fn start(
    conn: Arc<ConnectionManager>,
    db: Arc<Db>,
    emitter: SharedEmitter,
    d: Deployment,
    action: Action,
    cancel: CancellationToken,
) -> AppResult<String> {
    validate_deployment(&d)?;
    let deployment_id = d.id.clone();
    let guard = RunningGuard::acquire(&deployment_id)?;
    let session = conn.get(&d.server_id).await?;
    let run_id = db.with(|c| repo::start_run(c, &deployment_id))?;
    emitter.emit(
        DEPLOY_EVENT,
        json!({ "type": "started", "runId": run_id, "deploymentId": deployment_id }),
    );
    let rid = run_id.clone();
    let task_db = db.clone();
    let task_em = emitter.clone();
    tokio::spawn(async move {
        let _guard = guard;
        let r = Runner {
            db: &task_db,
            emitter: &task_em,
            session: &session,
            run_id: rid.clone(),
            deployment_id: d.id.clone(),
            cancel,
        };
        let is_rollback = !matches!(action, Action::Deploy);
        let result = match (d.layout.as_str(), action) {
            (releases::LAYOUT_RELEASES, Action::Deploy) => releases::deploy(&r, &d).await,
            (releases::LAYOUT_RELEASES, Action::RollbackRelease(rel)) => {
                releases::rollback(&r, &d, rel.as_deref()).await
            }
            (_, Action::RollbackCommit(c)) => pipeline(&r, &d, Some(&c)).await,
            (_, Action::RollbackRelease(_)) => Err(AppError::Validation(
                "bu dağıtım sürüm düzenini kullanmıyor".into(),
            )),
            (_, Action::Deploy) => pipeline(&r, &d, None).await,
        };
        let (status, commit) = match &result {
            Ok(c) => ("success", Some(c.clone())),
            Err(AppError::Cancelled) => ("cancelled", None),
            Err(_) => ("failed", None),
        };
        if let Err(e) = &result {
            r.log(&format!("\n✗ Dağıtım başarısız: {e}\n"));
        } else {
            r.log("\n✓ Dağıtım tamamlandı\n");
        }
        let _ = task_db.with(|c| repo::finish_run(c, &rid, status, commit.as_deref()));
        task_em.emit(
            DEPLOY_EVENT,
            json!({ "type": "finished", "runId": rid, "deploymentId": d.id, "status": status }),
        );
        audit::record(
            &task_db,
            &task_em,
            Audit {
                server_id: Some(&d.server_id),
                category: "deploy",
                action: if is_rollback {
                    "Geri alma"
                } else {
                    "Dağıtım"
                },
                detail: Some(&format!("{} · {}", d.name, status)),
                status: if status == "success" { "ok" } else { "error" },
                actor: "user",
            },
        );
    });
    Ok(run_id)
}

async fn pipeline(r: &Runner<'_>, d: &Deployment, rollback_to: Option<&str>) -> AppResult<String> {
    let dir = validate::normalize_remote(&d.directory)?;
    let qdir = quote(&dir);
    let exists = r
        .session
        .exec(
            &format!("test -d {}", quote(&format!("{dir}/.git"))),
            ExecOptions::timeout(15),
        )
        .await?
        .ok();
    if !exists {
        let parent = crate::sftp::parent(&dir);
        r.sh(
            "Depoyu klonla",
            &format!(
                "mkdir -p {} && {}",
                quote(&parent),
                cmd(
                    "git",
                    &[
                        "clone",
                        "--branch",
                        &d.branch,
                        "--",
                        d.repo_url.trim(),
                        &dir
                    ]
                )
            ),
            900,
        )
        .await?;
    }
    let prev = r
        .session
        .exec(
            &format!("git -C {qdir} rev-parse HEAD"),
            ExecOptions::timeout(15),
        )
        .await?
        .stdout
        .trim()
        .to_string();
    if !prev.is_empty() {
        r.log(&format!("Önceki sürüm: {prev}\n"));
    }
    match rollback_to {
        Some(commit) => {
            if !commit.chars().all(|c| c.is_ascii_hexdigit()) || commit.len() < 7 {
                return Err(AppError::Validation("geçersiz commit".into()));
            }
            r.sh(
                "Önceki sürüme dön",
                &format!(
                    "cd {qdir} && git fetch --all --prune && git reset --hard {}",
                    quote(commit)
                ),
                300,
            )
            .await?;
        }
        None if exists => {
            r.sh(
                "Değişiklikleri çek",
                &format!("cd {qdir} && git fetch --prune origin && git checkout {b} && git pull --ff-only origin {b}", b = quote(&d.branch)),
                600,
            )
            .await?;
        }
        None => {}
    }
    if !d.env.is_empty() {
        r.step("Ortam değişkenlerini yaz", "running");
        let sftp = r.session.sftp().await?;
        sftp.write(format!("{dir}/.env"), env_file(&d.env).as_bytes())
            .await?;
        let _ = r
            .session
            .exec(
                &format!("chmod 600 {}", quote(&format!("{dir}/.env"))),
                ExecOptions::timeout(10),
            )
            .await;
        r.log(&format!(
            "\n▸ .env yazıldı ({} değişken, değerler gizli)\n",
            d.env.len()
        ));
        r.step("Ortam değişkenlerini yaz", "done");
    }
    if let Some(c) = d.install_cmd.as_deref().filter(|c| !c.trim().is_empty()) {
        r.sh("Bağımlılıkları kur", &format!("cd {qdir} && {c}"), 1800)
            .await?;
    }
    if let Some(c) = d.build_cmd.as_deref().filter(|c| !c.trim().is_empty()) {
        r.sh("Derle", &format!("cd {qdir} && {c}"), 1800).await?;
    }
    if let Some(name) = d.pm2_name.as_deref().filter(|c| !c.is_empty()) {
        let qn = quote(name);
        r.sh(
            "PM2 ile yeniden yükle",
            &format!("cd {qdir} && if pm2 describe {qn} >/dev/null 2>&1; then pm2 reload {qn} --update-env; else pm2 start npm --name {qn} -- start; fi && pm2 save"),
            300,
        )
        .await?;
    }
    if let Some(url) = d.health_url.as_deref().filter(|c| !c.is_empty()) {
        if !(url.starts_with("http://") || url.starts_with("https://"))
            || url.contains(char::is_whitespace)
        {
            return Err(AppError::Validation(
                "geçersiz sağlık kontrolü adresi".into(),
            ));
        }
        r.step("Sağlık kontrolü", "running");
        let mut healthy = false;
        for attempt in 1..=5 {
            if r.cancel.is_cancelled() {
                return Err(AppError::Cancelled);
            }
            let out = r
                .session
                .exec(
                    &format!(
                        "curl -s -o /dev/null -m 10 -w '%{{http_code}}' {}",
                        quote(url)
                    ),
                    ExecOptions::timeout(20),
                )
                .await?;
            let code = out.stdout.trim().to_string();
            r.log(&format!("Sağlık kontrolü {attempt}/5: HTTP {code}\n"));
            if code.starts_with('2') || code.starts_with('3') {
                healthy = true;
                break;
            }
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
        }
        if !healthy {
            r.step("Sağlık kontrolü", "error");
            return Err(AppError::Command {
                code: 1,
                stderr: "sağlık kontrolü başarısız".into(),
            });
        }
        r.step("Sağlık kontrolü", "done");
    }
    let head = r
        .session
        .exec(
            &format!("git -C {qdir} rev-parse HEAD"),
            ExecOptions::timeout(15),
        )
        .await?
        .stdout
        .trim()
        .to_string();
    r.log(&format!("Yeni sürüm: {head}\n"));
    Ok(head)
}

pub async fn remote_branches(s: &ServerSession, repo_url: &str) -> AppResult<Vec<String>> {
    if repo_url.contains(char::is_whitespace) || repo_url.starts_with('-') {
        return Err(AppError::Validation("geçersiz depo adresi".into()));
    }
    let out = s
        .exec(
            &login_shell(&format!(
                "GIT_TERMINAL_PROMPT=0 {}",
                cmd("git", &["ls-remote", "--heads", "--", repo_url])
            )),
            ExecOptions::timeout(60),
        )
        .await?
        .check()?;
    Ok(out
        .stdout
        .lines()
        .filter_map(|l| l.split("refs/heads/").nth(1).map(str::to_owned))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    fn dep() -> Deployment {
        Deployment {
            id: String::new(),
            server_id: "s".into(),
            name: "api".into(),
            repo_url: "git@github.com:acme/api.git".into(),
            branch: "main".into(),
            directory: "/srv/api".into(),
            install_cmd: None,
            build_cmd: None,
            pm2_name: Some("api".into()),
            env: BTreeMap::new(),
            health_url: None,
            keep_releases: 3,
            layout: "releases".into(),
            created_at: String::new(),
            updated_at: String::new(),
        }
    }

    #[test]
    fn validates() {
        assert!(validate_deployment(&dep()).is_ok());
        assert!(validate_deployment(&Deployment {
            directory: "/etc".into(),
            ..dep()
        })
        .is_err());
        assert!(validate_deployment(&Deployment {
            branch: "--upload-pack=x".into(),
            ..dep()
        })
        .is_err());
        assert!(validate_deployment(&Deployment {
            repo_url: "file:///etc".into(),
            ..dep()
        })
        .is_err());
    }

    #[test]
    fn validates_layout() {
        // Release layout requires a normalized absolute directory.
        for bad in [
            "/srv/api/",
            "/srv//api",
            "/srv/x/../api",
            "srv/api",
            "/var/www/..",
        ] {
            assert!(
                validate_deployment(&Deployment {
                    directory: bad.into(),
                    ..dep()
                })
                .is_err(),
                "{bad}"
            );
        }
        // Legacy in-place rows keep the old (lenient) directory handling.
        assert!(validate_deployment(&Deployment {
            directory: "/srv/api/".into(),
            layout: "inplace".into(),
            ..dep()
        })
        .is_ok());
        assert!(validate_deployment(&Deployment {
            layout: "other".into(),
            ..dep()
        })
        .is_err());
        for keep in [0, 51] {
            assert!(validate_deployment(&Deployment {
                keep_releases: keep,
                ..dep()
            })
            .is_err());
        }
    }

    #[test]
    fn one_run_per_deployment() {
        let g = RunningGuard::acquire("dep-a").unwrap();
        assert!(RunningGuard::acquire("dep-a").is_err());
        assert!(RunningGuard::acquire("dep-b").is_ok());
        drop(g);
        assert!(RunningGuard::acquire("dep-a").is_ok());
    }

    #[test]
    fn env_quoting() {
        let mut e = BTreeMap::new();
        e.insert("A".into(), "plain".into());
        e.insert("B".into(), "has space $X".into());
        assert_eq!(env_file(&e), "A=plain\nB=\"has space \\$X\"\n");
    }
}
