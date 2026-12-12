//! Release-based deployments.
//!
//! ```text
//! <directory>/repo.git/                         bare cache of the remote (fetched each deploy)
//! <directory>/releases/<UTC ts>-<short sha>/    one fresh checkout per deploy
//! <directory>/shared/                           persistent files (.env, uploads…), symlinked in
//! <directory>/current -> releases/<active>      switched atomically (temp symlink + mv -T)
//! ```
//!
//! Git strategy: the remote is fetched into a bare cache (`repo.git`, only the deployed
//! branch) and each release is a plain local `git clone` of that cache. A local clone
//! hard-links the object files, so it is fast and cheap on disk, yet the release is a
//! fully independent repository: unlike `git worktree` it leaves no metadata in the cache
//! that must be pruned when a release is deleted, and unlike `--reference`/alternates it
//! keeps working if the cache is garbage-collected, re-created or removed. The network
//! cost is an incremental fetch rather than a full (shallow) clone per deploy.
//!
//! Everything that deletes files is computed here in Rust from validated names: prune and
//! cleanup only ever `rm -rf` paths of the form `<directory>/releases/<release name>`.

use super::{env_file, Runner};
use crate::core::error::{AppError, AppResult};
use crate::models::Deployment;
use crate::security::shell::{cmd, quote};
use crate::security::validate;
use crate::ssh::session::login_shell;
use crate::ssh::{ExecOptions, ServerSession};
use chrono::{DateTime, NaiveDateTime, Utc};
use serde::Serialize;

pub const LAYOUT_INPLACE: &str = "inplace";
pub const LAYOUT_RELEASES: &str = "releases";

/// Length of the commit abbreviation in release names.
const SHORT_SHA: usize = 7;
const TS_FORMAT: &str = "%Y%m%dT%H%M%SZ";

pub const STEP_FETCH: &str = "Depoyu güncelle";
pub const STEP_CHECKOUT: &str = "Sürümü oluştur";
pub const STEP_SHARED: &str = "Paylaşılan dosyaları bağla";
pub const STEP_INSTALL: &str = "Bağımlılıkları kur";
pub const STEP_BUILD: &str = "Derle";
pub const STEP_ACTIVATE: &str = "Sürümü etkinleştir";
pub const STEP_PM2: &str = "PM2 ile yeniden yükle";
pub const STEP_HEALTH: &str = "Sağlık kontrolü";
pub const STEP_PRUNE: &str = "Eski sürümleri temizle";
pub const STEP_REVERT: &str = "Önceki sürüme dön";

// ---------- naming ----------

/// `20261212T101500Z-abc1234` — sorts chronologically as a plain string.
pub fn release_name(ts: DateTime<Utc>, commit: &str) -> AppResult<String> {
    if !is_commit(commit) {
        return Err(AppError::Validation("geçersiz commit".into()));
    }
    let name = format!(
        "{}-{}",
        ts.format(TS_FORMAT),
        commit[..SHORT_SHA].to_ascii_lowercase()
    );
    debug_assert!(is_release_name(&name));
    Ok(name)
}

/// Full commit id as printed by `git rev-parse` (SHA-1 or SHA-256).
pub fn is_commit(s: &str) -> bool {
    (s.len() == 40 || s.len() == 64) && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Exactly `YYYYMMDDTHHMMSSZ-<7..12 lowercase hex>`; nothing else is ever treated as a release.
pub fn is_release_name(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() < 17 + SHORT_SHA || b.len() > 17 + 12 {
        return false;
    }
    let digits = |r: std::ops::Range<usize>| b[r].iter().all(u8::is_ascii_digit);
    digits(0..8)
        && b[8] == b'T'
        && digits(9..15)
        && b[15] == b'Z'
        && b[16] == b'-'
        && b[17..]
            .iter()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(c))
        && release_time(s).is_some()
}

fn release_time(name: &str) -> Option<DateTime<Utc>> {
    NaiveDateTime::parse_from_str(name.get(..16)?, TS_FORMAT)
        .ok()
        .map(|t| t.and_utc())
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseInfo {
    pub name: String,
    pub commit: String,
    pub created_at: String,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseList {
    pub active: Option<String>,
    /// Newest first.
    pub releases: Vec<ReleaseInfo>,
}

/// Valid release names from a directory listing, newest first, deduplicated.
pub fn sorted_releases<S: AsRef<str>>(names: &[S]) -> Vec<String> {
    let mut v: Vec<String> = names
        .iter()
        .map(|s| s.as_ref().trim())
        .filter(|s| is_release_name(s))
        .map(str::to_owned)
        .collect();
    v.sort_unstable_by(|a, b| b.cmp(a));
    v.dedup();
    v
}

pub fn release_list<S: AsRef<str>>(names: &[S], active: Option<&str>) -> ReleaseList {
    let releases = sorted_releases(names)
        .into_iter()
        .map(|n| ReleaseInfo {
            commit: n[17..].to_string(),
            created_at: release_time(&n).map(|t| t.to_rfc3339()).unwrap_or_default(),
            active: Some(n.as_str()) == active,
            name: n,
        })
        .collect();
    ReleaseList {
        active: active.map(str::to_owned),
        releases,
    }
}

/// Release that `current` points to, from `readlink` output (`releases/<n>` or absolute).
pub fn parse_active(paths: &Paths, readlink: &str) -> Option<String> {
    let t = readlink.trim();
    let name = t
        .strip_prefix("releases/")
        .or_else(|| t.strip_prefix(&format!("{}/", paths.releases)))?;
    let name = name.trim_end_matches('/');
    is_release_name(name).then(|| name.to_string())
}

/// Release to return to by default: the newest one older than the active release
/// (or the newest one at all when nothing is active).
pub fn previous_release(sorted: &[String], active: Option<&str>) -> Option<String> {
    match active {
        Some(a) => sorted.iter().find(|n| n.as_str() < a).cloned(),
        None => sorted.first().cloned(),
    }
}

/// Releases to delete: everything except the newest `keep` and the active one.
pub fn select_prune(names: &[String], active: Option<&str>, keep: u32) -> Vec<String> {
    sorted_releases(names)
        .into_iter()
        .skip(keep.max(1) as usize)
        .filter(|n| Some(n.as_str()) != active)
        .collect()
}

// ---------- paths ----------

#[derive(Debug, Clone)]
pub struct Paths {
    pub dir: String,
    pub releases: String,
    pub shared: String,
    pub current: String,
    pub cache: String,
}

impl Paths {
    pub fn new(directory: &str) -> AppResult<Self> {
        let dir = validate::normalize_remote(directory)?;
        if dir != directory {
            return Err(AppError::Validation(
                "dağıtım dizini normalleştirilmiş mutlak bir yol olmalı".into(),
            ));
        }
        if validate::is_protected_path(&dir) {
            return Err(AppError::Validation(
                "dağıtım dizini bir sistem dizini olamaz".into(),
            ));
        }
        Ok(Self {
            releases: format!("{dir}/releases"),
            shared: format!("{dir}/shared"),
            current: format!("{dir}/current"),
            cache: format!("{dir}/repo.git"),
            dir,
        })
    }

    /// `<dir>/releases/<name>`, only for valid release names.
    pub fn release(&self, name: &str) -> AppResult<String> {
        if !is_release_name(name) {
            return Err(AppError::Validation(format!("geçersiz sürüm adı: {name}")));
        }
        let p = format!("{}/{name}", self.releases);
        // Defence in depth: the joined path must be normalized and directly inside releases/.
        if validate::normalize_remote(&p)? != p || crate::sftp::parent(&p) != self.releases {
            return Err(AppError::Validation(format!("geçersiz sürüm yolu: {p}")));
        }
        Ok(p)
    }

    /// Absolute paths to delete for the given release names (each re-validated).
    pub fn delete_targets(&self, names: &[String]) -> AppResult<Vec<String>> {
        names.iter().map(|n| self.release(n)).collect()
    }
}

// ---------- command construction ----------

/// Refuse to deploy over an in-place checkout, a real `current` directory or a symlinked
/// `releases/`; print the physical directory so symlinks into system paths are caught.
pub fn preflight_cmd(p: &Paths) -> String {
    let d = quote(&p.dir);
    let c = quote(&p.current);
    let r = quote(&p.releases);
    format!(
        "if [ -e {git} ]; then echo inplace; \
         elif [ -e {c} ] && [ ! -L {c} ]; then echo current-not-link; \
         elif [ -L {r} ]; then echo releases-link; \
         else echo ok; fi; \
         mkdir -p -- {d} && cd -- {d} && pwd -P",
        git = quote(&format!("{}/.git", p.dir)),
    )
}

pub fn fetch_cmd(p: &Paths, repo_url: &str, branch: &str) -> String {
    let git = |args: &[&str]| {
        let mut a = vec!["--git-dir", p.cache.as_str()];
        a.extend_from_slice(args);
        cmd("git", &a)
    };
    let refspec = format!("+refs/heads/{branch}:refs/heads/{branch}");
    format!(
        "mkdir -p -- {rel} {shared} && \
         if [ -d {cache} ]; then {set_url}; else {init} && {add}; fi && \
         GIT_TERMINAL_PROMPT=0 {fetch}",
        rel = quote(&p.releases),
        shared = quote(&p.shared),
        cache = quote(&p.cache),
        set_url = git(&["remote", "set-url", "origin", repo_url]),
        init = cmd("git", &["init", "--bare", "-q", p.cache.as_str()]),
        add = git(&["remote", "add", "origin", repo_url]),
        fetch = git(&["fetch", "--prune", "--no-tags", "origin", refspec.as_str()]),
    )
}

pub fn resolve_cmd(p: &Paths, branch: &str) -> String {
    cmd(
        "git",
        &[
            "--git-dir",
            p.cache.as_str(),
            "rev-parse",
            "--verify",
            "--quiet",
            &format!("refs/heads/{branch}^{{commit}}"),
        ],
    )
}

pub fn checkout_cmd(p: &Paths, release: &str, commit: &str) -> AppResult<String> {
    if !is_commit(commit) {
        return Err(AppError::Validation("geçersiz commit".into()));
    }
    let rel = p.release(release)?;
    Ok(format!(
        "{} && {}",
        cmd(
            "git",
            &["clone", "-q", "--no-checkout", "--", p.cache.as_str(), &rel]
        ),
        cmd("git", &["-C", &rel, "checkout", "-q", "--detach", commit])
    ))
}

/// Entry names in `shared/` that may be linked into a release.
pub fn is_shared_name(n: &str) -> bool {
    !n.is_empty()
        && n.len() <= 255
        && n != "."
        && n != ".."
        && n != ".git"
        && n.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-@+".contains(&b))
}

/// Replace `release/<name>` with a relative symlink to `../../shared/<name>` for each name.
pub fn link_shared_cmd(p: &Paths, release: &str, names: &[String]) -> AppResult<String> {
    let rel = p.release(release)?;
    let parts: Vec<String> = names
        .iter()
        .filter(|n| is_shared_name(n))
        .map(|n| {
            let target = format!("{rel}/{n}");
            format!(
                "rm -rf -- {t} && ln -s -- {src} {t}",
                t = quote(&target),
                src = quote(&format!("../../shared/{n}"))
            )
        })
        .collect();
    Ok(if parts.is_empty() {
        "true".into()
    } else {
        parts.join(" && ")
    })
}

/// Point `current` at `release` atomically: new symlink under a temp name, then rename.
pub fn switch_cmd(p: &Paths, release: &str) -> AppResult<String> {
    p.release(release)?;
    let tmp = format!("{}/.current.tmp-{release}", p.dir);
    Ok(format!(
        "{} && {}",
        cmd("ln", &["-sfn", &format!("releases/{release}"), &tmp]),
        cmd("mv", &["-Tf", &tmp, &p.current])
    ))
}

pub fn remove_cmd(targets: &[String]) -> Option<String> {
    (!targets.is_empty()).then(|| {
        let mut args = vec!["-rf", "--"];
        args.extend(targets.iter().map(String::as_str));
        cmd("rm", &args)
    })
}

#[derive(Debug, PartialEq)]
pub enum Pm2State {
    Missing,
    /// Running with `cwd == <dir>/current`.
    FromCurrent,
    /// Exists but runs from another directory (needs delete + start).
    Elsewhere(String),
}

/// Inspect `pm2 jlist` output for `name`.
pub fn pm2_state(jlist: &str, name: &str, current: &str) -> AppResult<Pm2State> {
    // pm2 may print "[PM2] …" notices before the JSON array: try each '[' in turn.
    let apps: Vec<serde_json::Value> = jlist
        .match_indices('[')
        .find_map(|(i, _)| {
            serde_json::Deserializer::from_str(&jlist[i..])
                .into_iter::<Vec<serde_json::Value>>()
                .next()?
                .ok()
        })
        .ok_or_else(|| AppError::Internal("pm2 jlist çıktısı okunamadı".into()))?;
    let app = apps
        .iter()
        .find(|a| a.get("name").and_then(|v| v.as_str()) == Some(name));
    Ok(match app {
        None => Pm2State::Missing,
        Some(a) => {
            let cwd = a
                .pointer("/pm2_env/pm_cwd")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim_end_matches('/');
            if cwd == current {
                Pm2State::FromCurrent
            } else {
                Pm2State::Elsewhere(cwd.to_string())
            }
        }
    })
}

pub fn pm2_cmd(p: &Paths, name: &str, state: &Pm2State) -> AppResult<String> {
    validate::identifier("PM2 uygulaması", name)?;
    let start = format!(
        "cd -- {cur} && {} && pm2 save",
        cmd(
            "pm2",
            &["start", "npm", "--name", name, "--cwd", &p.current, "--", "start"]
        ),
        cur = quote(&p.current),
    );
    Ok(match state {
        Pm2State::Missing => start,
        Pm2State::FromCurrent => format!(
            "cd -- {} && {} && pm2 save",
            quote(&p.current),
            cmd("pm2", &["reload", name, "--update-env"])
        ),
        Pm2State::Elsewhere(_) => format!("{} && {start}", cmd("pm2", &["delete", name])),
    })
}

pub fn health_cmd(url: &str) -> AppResult<String> {
    if !(url.starts_with("http://") || url.starts_with("https://"))
        || url.contains(char::is_whitespace)
    {
        return Err(AppError::Validation(
            "geçersiz sağlık kontrolü adresi".into(),
        ));
    }
    Ok(format!(
        "curl -s -o /dev/null -m 10 -w '%{{http_code}}' {}",
        quote(url)
    ))
}

// ---------- remote state ----------

async fn quiet(s: &ServerSession, script: &str, timeout: u64) -> AppResult<String> {
    Ok(s.exec(script, ExecOptions::timeout(timeout))
        .await?
        .check()?
        .stdout)
}

/// Release directory names and the active release, as found on the server.
async fn remote_state(s: &ServerSession, p: &Paths) -> AppResult<(Vec<String>, Option<String>)> {
    let out = quiet(
        s,
        &format!(
            "if [ -d {r} ]; then ls -1A -- {r}; fi; echo ::current::; readlink -- {c} || true",
            r = quote(&p.releases),
            c = quote(&p.current)
        ),
        20,
    )
    .await?;
    let (list, cur) = out.split_once("::current::").unwrap_or((&out, ""));
    let names: Vec<String> = list.lines().map(str::to_owned).collect();
    Ok((sorted_releases(&names), parse_active(p, cur)))
}

/// List releases of a release-layout deployment.
pub async fn list(s: &ServerSession, d: &Deployment) -> AppResult<ReleaseList> {
    if d.layout != LAYOUT_RELEASES {
        return Err(AppError::Validation(
            "bu dağıtım sürüm düzenini kullanmıyor".into(),
        ));
    }
    let p = Paths::new(&d.directory)?;
    let (names, active) = remote_state(s, &p).await?;
    Ok(release_list(&names, active.as_deref()))
}

// ---------- pipeline ----------

async fn preflight(r: &Runner<'_>, p: &Paths) -> AppResult<()> {
    let out = quiet(r.session, &preflight_cmd(p), 20).await?;
    let mut lines = out.lines();
    let verdict = lines.next().unwrap_or("").trim();
    let physical = lines.next().unwrap_or("").trim();
    let msg = match verdict {
        "ok" => None,
        "inplace" => Some(
            "dizin bir git çalışma kopyası (yerinde düzen); sürüm düzeni için başka bir dizin seçin",
        ),
        "current-not-link" => Some("'current' bir sembolik bağlantı değil; elle düzeltilmeli"),
        "releases-link" => Some("'releases' bir sembolik bağlantı olamaz"),
        _ => Some("dizin denetlenemedi"),
    };
    if let Some(m) = msg {
        return Err(AppError::Validation(m.into()));
    }
    if !physical.starts_with('/') || validate::is_protected_path(physical) {
        return Err(AppError::Validation(format!(
            "dağıtım dizini bir sistem dizinine çözümleniyor: {physical}"
        )));
    }
    Ok(())
}

async fn shared_names(r: &Runner<'_>, p: &Paths) -> AppResult<Vec<String>> {
    let out = quiet(r.session, &format!("ls -1A -- {}", quote(&p.shared)), 20).await?;
    let mut names = Vec::new();
    for n in out.lines() {
        if is_shared_name(n) {
            names.push(n.to_string());
        } else if !n.is_empty() {
            r.log(&format!(
                "! shared/ içindeki '{n}' atlandı (desteklenmeyen ad)\n"
            ));
        }
    }
    Ok(names)
}

async fn write_env(r: &Runner<'_>, d: &Deployment, p: &Paths) -> AppResult<()> {
    if d.env.is_empty() {
        return Ok(());
    }
    let path = format!("{}/.env", p.shared);
    let sftp = r.session.sftp().await?;
    sftp.write(path.clone(), env_file(&d.env).as_bytes())
        .await?;
    quiet(r.session, &cmd("chmod", &["600", path.as_str()]), 10).await?;
    r.log(&format!(
        "shared/.env yazıldı ({} değişken, değerler gizli)\n",
        d.env.len()
    ));
    Ok(())
}

async fn reload_pm2(
    r: &Runner<'_>,
    d: &Deployment,
    p: &Paths,
    label: &str,
    cancellable: bool,
) -> AppResult<()> {
    let Some(name) = d.pm2_name.as_deref().filter(|n| !n.is_empty()) else {
        return Ok(());
    };
    let jlist = r
        .session
        .exec(&login_shell("pm2 jlist"), ExecOptions::timeout(60))
        .await?
        .check()?;
    let state = pm2_state(&jlist.stdout, name, &p.current)?;
    if let Pm2State::Elsewhere(cwd) = &state {
        r.log(&format!(
            "PM2 uygulaması '{name}' {cwd} dizininden çalışıyor; {} üzerinden yeniden başlatılacak\n",
            p.current
        ));
    }
    r.sh_opts(label, &pm2_cmd(p, name, &state)?, 300, cancellable)
        .await?;
    Ok(())
}

async fn health(r: &Runner<'_>, d: &Deployment) -> AppResult<()> {
    let Some(url) = d.health_url.as_deref().filter(|u| !u.is_empty()) else {
        return Ok(());
    };
    let check = health_cmd(url)?;
    r.step(STEP_HEALTH, "running");
    for attempt in 1..=5 {
        if r.cancel.is_cancelled() {
            r.step(STEP_HEALTH, "error");
            return Err(AppError::Cancelled);
        }
        let out = r
            .session
            .exec(
                &check,
                ExecOptions {
                    cancel: Some(r.cancel.clone()),
                    ..ExecOptions::timeout(20)
                },
            )
            .await;
        let code = match out {
            Ok(o) => o.stdout.trim().to_string(),
            Err(AppError::Cancelled) => {
                r.step(STEP_HEALTH, "error");
                return Err(AppError::Cancelled);
            }
            Err(e) => format!("hata: {e}"),
        };
        r.log(&format!("Sağlık kontrolü {attempt}/5: HTTP {code}\n"));
        if code.starts_with('2') || code.starts_with('3') {
            r.step(STEP_HEALTH, "done");
            return Ok(());
        }
        tokio::select! {
            _ = r.cancel.cancelled() => {}
            _ = tokio::time::sleep(std::time::Duration::from_secs(3)) => {}
        }
    }
    r.step(STEP_HEALTH, "error");
    Err(AppError::Command {
        code: 1,
        stderr: "sağlık kontrolü başarısız".into(),
    })
}

/// Delete release directories (validated paths only). Not cancellable.
async fn remove_releases(
    r: &Runner<'_>,
    p: &Paths,
    names: &[String],
    label: &str,
) -> AppResult<()> {
    let targets = p.delete_targets(names)?;
    if let Some(c) = remove_cmd(&targets) {
        r.sh_opts(label, &c, 300, false).await?;
    }
    Ok(())
}

/// Activate `target`, reload PM2 and run the health check. On failure after the switch,
/// `current` is pointed back at `fallback` (if any) and PM2 reloaded again.
async fn activate(
    r: &Runner<'_>,
    d: &Deployment,
    p: &Paths,
    target: &str,
    fallback: Option<&str>,
) -> AppResult<()> {
    if r.cancel.is_cancelled() {
        return Err(AppError::Cancelled);
    }
    // Not cancellable: an interrupted rename would leave us unsure where `current` points.
    r.sh_opts(STEP_ACTIVATE, &switch_cmd(p, target)?, 30, false)
        .await?;
    let res = match reload_pm2(r, d, p, STEP_PM2, true).await {
        Ok(()) => health(r, d).await,
        Err(e) => Err(e),
    };
    let Err(err) = res else { return Ok(()) };
    match fallback {
        Some(prev) => {
            r.log(&format!(
                "\n✗ {target} doğrulanamadı ({err}); otomatik olarak {prev} sürümüne dönülüyor\n"
            ));
            // Recovery must finish even when the run was cancelled.
            r.sh_opts(STEP_REVERT, &switch_cmd(p, prev)?, 30, false)
                .await?;
            if let Err(e) = reload_pm2(r, d, p, "PM2 ile yeniden yükle (geri dönüş)", false).await {
                r.log(&format!("✗ Geri dönüşte PM2 yeniden yüklenemedi: {e}\n"));
            }
            r.log(&format!("↺ current yeniden {prev} sürümünü gösteriyor\n"));
        }
        None => r.log(&format!(
            "\n✗ {target} doğrulanamadı ({err}); dönülecek önceki sürüm yok, current {target} olarak kaldı\n"
        )),
    }
    Err(err)
}

pub(super) async fn deploy(r: &Runner<'_>, d: &Deployment) -> AppResult<String> {
    let p = Paths::new(&d.directory)?;
    preflight(r, &p).await?;
    r.sh(
        STEP_FETCH,
        &fetch_cmd(&p, d.repo_url.trim(), &d.branch),
        900,
    )
    .await?;
    let commit = quiet(r.session, &login_shell(&resolve_cmd(&p, &d.branch)), 20)
        .await?
        .trim()
        .to_string();
    if !is_commit(&commit) {
        return Err(AppError::Internal(format!(
            "dal çözümlenemedi: {}",
            d.branch
        )));
    }
    let (_, prev) = remote_state(r.session, &p).await?;
    let name = release_name(Utc::now(), &commit)?;
    let rel = p.release(&name)?;
    r.log(&format!(
        "Commit: {commit}\nYeni sürüm: {name}\nEtkin sürüm: {}\n",
        prev.as_deref().unwrap_or("—")
    ));

    // Everything up to the switch happens inside the new release; on failure it is removed
    // and `current` is never touched.
    let built: AppResult<()> = async {
        r.sh(STEP_CHECKOUT, &checkout_cmd(&p, &name, &commit)?, 600)
            .await?;
        r.step(STEP_SHARED, "running");
        let linked = async {
            write_env(r, d, &p).await?;
            let names = shared_names(r, &p).await?;
            r.sh_opts(STEP_SHARED, &link_shared_cmd(&p, &name, &names)?, 60, true)
                .await
        }
        .await;
        if let Err(e) = linked {
            r.step(STEP_SHARED, "error");
            return Err(e);
        }
        let qrel = quote(&rel);
        if let Some(c) = d.install_cmd.as_deref().filter(|c| !c.trim().is_empty()) {
            r.sh(STEP_INSTALL, &format!("cd -- {qrel} && {c}"), 1800)
                .await?;
        }
        if let Some(c) = d.build_cmd.as_deref().filter(|c| !c.trim().is_empty()) {
            r.sh(STEP_BUILD, &format!("cd -- {qrel} && {c}"), 1800)
                .await?;
        }
        Ok(())
    }
    .await;
    if let Err(e) = built {
        r.log("\ncurrent değiştirilmedi; yarım kalan sürüm siliniyor\n");
        if let Err(c) =
            remove_releases(r, &p, std::slice::from_ref(&name), "Yarım sürümü sil").await
        {
            r.log(&format!("! {name} silinemedi: {c}\n"));
        }
        return Err(e);
    }

    if let Err(e) = activate(r, d, &p, &name, prev.as_deref()).await {
        // Remove the failed release only once `current` provably no longer points at it.
        match remote_state(r.session, &p).await {
            Ok((_, active)) if active.as_deref() != Some(name.as_str()) => {
                if let Err(c) =
                    remove_releases(r, &p, std::slice::from_ref(&name), "Başarısız sürümü sil")
                        .await
                {
                    r.log(&format!("! {name} silinemedi: {c}\n"));
                }
            }
            _ => {}
        }
        return Err(e);
    }

    // Prune: failure here does not fail the deploy.
    match remote_state(r.session, &p).await {
        Ok((names, active)) => {
            let doomed = select_prune(&names, active.as_deref().or(Some(&name)), d.keep_releases);
            if doomed.is_empty() {
                r.log(&format!(
                    "\nSaklanan sürüm: {} (en fazla {} + etkin)\n",
                    names.len(),
                    d.keep_releases
                ));
            } else if let Err(e) = remove_releases(r, &p, &doomed, STEP_PRUNE).await {
                r.log(&format!("! Eski sürümler silinemedi: {e}\n"));
            }
        }
        Err(e) => r.log(&format!(
            "! Sürümler listelenemedi, temizlik atlandı: {e}\n"
        )),
    }
    r.log(&format!("Etkin sürüm: {name} ({commit})\n"));
    Ok(commit)
}

pub(super) async fn rollback(
    r: &Runner<'_>,
    d: &Deployment,
    target: Option<&str>,
) -> AppResult<String> {
    let p = Paths::new(&d.directory)?;
    preflight(r, &p).await?;
    let (names, active) = remote_state(r.session, &p).await?;
    let target = match target {
        Some(t) => {
            if !names.iter().any(|n| n == t) {
                return Err(AppError::Validation(format!("sürüm bulunamadı: {t}")));
            }
            t.to_string()
        }
        None => previous_release(&names, active.as_deref())
            .ok_or_else(|| AppError::Validation("dönülecek önceki sürüm yok".into()))?,
    };
    if active.as_deref() == Some(target.as_str()) {
        return Err(AppError::Validation(format!("{target} zaten etkin")));
    }
    r.log(&format!(
        "Geri alma: {} → {target}\n",
        active.as_deref().unwrap_or("—")
    ));
    activate(r, d, &p, &target, active.as_deref()).await?;
    r.log(&format!("Etkin sürüm: {target}\n"));
    Ok(target[17..].to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    const SHA: &str = "0123456789abcdef0123456789abcdef01234567";

    fn paths() -> Paths {
        Paths::new("/srv/api").unwrap()
    }

    fn names(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn naming() {
        let ts = Utc.with_ymd_and_hms(2026, 12, 12, 10, 15, 0).unwrap();
        assert_eq!(release_name(ts, SHA).unwrap(), "20261212T101500Z-0123456");
        assert_eq!(
            release_name(ts, &SHA.to_uppercase()).unwrap(),
            "20261212T101500Z-0123456"
        );
        assert!(release_name(ts, "0123456").is_err());
        assert!(release_name(ts, "zz23456789abcdef0123456789abcdef01234567").is_err());
        assert!(is_release_name("20261212T101500Z-0123456"));
        assert!(is_release_name("20261212T101500Z-0123456789ab"));
        for bad in [
            "",
            "current",
            "..",
            "20261212T101500Z-012345",
            "20261212T101500Z-0123456789abc",
            "20261212T101500Z-ABCDEF0",
            "20261312T101500Z-0123456",
            "20261212T101500Z-0123456/..",
            "20261212T101500Z-012345g",
            "20261212 101500Z-0123456",
            "x0261212T101500Z-0123456",
        ] {
            assert!(!is_release_name(bad), "{bad}");
        }
        // Lexical order == chronological order.
        let a = release_name(Utc.with_ymd_and_hms(2026, 1, 2, 3, 4, 5).unwrap(), SHA).unwrap();
        let b = release_name(Utc.with_ymd_and_hms(2026, 10, 1, 0, 0, 0).unwrap(), SHA).unwrap();
        assert!(a < b);
    }

    #[test]
    fn listing_and_active() {
        let p = paths();
        let raw = names(&[
            "20260101T000000Z-aaaaaaa",
            "notes.txt",
            "20260301T000000Z-ccccccc",
            "20260201T000000Z-bbbbbbb",
            ".current.tmp-x",
        ]);
        let l = release_list(&raw, Some("20260201T000000Z-bbbbbbb"));
        let got: Vec<_> = l.releases.iter().map(|r| r.name.as_str()).collect();
        assert_eq!(
            got,
            [
                "20260301T000000Z-ccccccc",
                "20260201T000000Z-bbbbbbb",
                "20260101T000000Z-aaaaaaa"
            ]
        );
        assert!(l.releases[1].active && !l.releases[0].active);
        assert_eq!(l.releases[0].commit, "ccccccc");
        assert_eq!(l.releases[0].created_at, "2026-03-01T00:00:00+00:00");

        assert_eq!(
            parse_active(&p, "releases/20260201T000000Z-bbbbbbb\n").as_deref(),
            Some("20260201T000000Z-bbbbbbb")
        );
        assert_eq!(
            parse_active(&p, "/srv/api/releases/20260201T000000Z-bbbbbbb").as_deref(),
            Some("20260201T000000Z-bbbbbbb")
        );
        assert_eq!(
            parse_active(&p, "/other/releases/20260201T000000Z-bbbbbbb"),
            None
        );
        assert_eq!(parse_active(&p, "releases/../etc"), None);
        assert_eq!(parse_active(&p, ""), None);

        let sorted = sorted_releases(&raw);
        assert_eq!(
            previous_release(&sorted, Some("20260301T000000Z-ccccccc")).as_deref(),
            Some("20260201T000000Z-bbbbbbb")
        );
        assert_eq!(
            previous_release(&sorted, Some("20260201T000000Z-bbbbbbb")).as_deref(),
            Some("20260101T000000Z-aaaaaaa")
        );
        assert_eq!(
            previous_release(&sorted, Some("20260101T000000Z-aaaaaaa")),
            None
        );
        assert_eq!(
            previous_release(&sorted, None).as_deref(),
            Some("20260301T000000Z-ccccccc")
        );
    }

    #[test]
    fn prune_selection() {
        let all = names(&[
            "20260101T000000Z-aaaaaaa",
            "20260201T000000Z-bbbbbbb",
            "20260301T000000Z-ccccccc",
            "20260401T000000Z-ddddddd",
            "20260501T000000Z-eeeeeee",
            "shared",
            "current",
            "..",
            "20260601T000000Z-NOTHEX0",
        ]);
        // Newest 2 kept + active kept, junk never selected.
        assert_eq!(
            select_prune(&all, Some("20260501T000000Z-eeeeeee"), 2),
            names(&[
                "20260301T000000Z-ccccccc",
                "20260201T000000Z-bbbbbbb",
                "20260101T000000Z-aaaaaaa"
            ])
        );
        // Active is an old release (after a rollback): it survives.
        assert_eq!(
            select_prune(&all, Some("20260101T000000Z-aaaaaaa"), 2),
            names(&["20260301T000000Z-ccccccc", "20260201T000000Z-bbbbbbb"])
        );
        // keep = 0 is treated as 1; fewer releases than keep → nothing.
        assert_eq!(select_prune(&all, None, 0).len(), 4);
        assert!(select_prune(&all, None, 10).is_empty());
        assert!(select_prune(&[], None, 3).is_empty());

        let p = paths();
        assert_eq!(
            p.delete_targets(&names(&["20260101T000000Z-aaaaaaa"]))
                .unwrap(),
            ["/srv/api/releases/20260101T000000Z-aaaaaaa"]
        );
        assert!(p.delete_targets(&names(&[".."])).is_err());
        assert!(p.delete_targets(&names(&["../shared"])).is_err());
        assert!(p.delete_targets(&names(&[""])).is_err());
    }

    #[test]
    fn paths_validated() {
        assert!(Paths::new("/").is_err());
        assert!(Paths::new("/etc").is_err());
        assert!(Paths::new("/srv").is_err());
        assert!(Paths::new("/srv/api/").is_err());
        assert!(Paths::new("/srv/./api").is_err());
        assert!(Paths::new("srv/api").is_err());
        let p = Paths::new("/srv/my app").unwrap();
        assert_eq!(p.current, "/srv/my app/current");
        assert_eq!(p.cache, "/srv/my app/repo.git");
    }

    #[test]
    fn commands_are_quoted() {
        let p = Paths::new("/srv/my app").unwrap();
        let rel = "20261212T101500Z-0123456";
        assert_eq!(
            switch_cmd(&p, rel).unwrap(),
            "ln -sfn releases/20261212T101500Z-0123456 '/srv/my app/.current.tmp-20261212T101500Z-0123456' \
             && mv -Tf '/srv/my app/.current.tmp-20261212T101500Z-0123456' '/srv/my app/current'"
        );
        assert!(switch_cmd(&p, "../x").is_err());
        assert_eq!(
            checkout_cmd(&p, rel, SHA).unwrap(),
            format!(
                "git clone -q --no-checkout -- '/srv/my app/repo.git' '/srv/my app/releases/{rel}' \
                 && git -C '/srv/my app/releases/{rel}' checkout -q --detach {SHA}"
            )
        );
        assert!(checkout_cmd(&p, rel, "HEAD;rm").is_err());

        let f = fetch_cmd(&p, "git@github.com:a/b.git", "feature/x");
        assert!(f.contains(
            "git --git-dir '/srv/my app/repo.git' remote set-url origin git@github.com:a/b.git"
        ));
        assert!(f.contains("git init --bare -q '/srv/my app/repo.git'"));
        assert!(f.ends_with(
            "GIT_TERMINAL_PROMPT=0 git --git-dir '/srv/my app/repo.git' fetch --prune --no-tags origin \
             +refs/heads/feature/x:refs/heads/feature/x"
        ));
        assert_eq!(
            resolve_cmd(&p, "main"),
            "git --git-dir '/srv/my app/repo.git' rev-parse --verify --quiet 'refs/heads/main^{commit}'"
        );

        let link = link_shared_cmd(
            &p,
            rel,
            &names(&[".env", "bad name", "..", ".git", "storage"]),
        )
        .unwrap();
        assert_eq!(
            link,
            format!(
                "rm -rf -- '/srv/my app/releases/{rel}/.env' && ln -s -- ../../shared/.env '/srv/my app/releases/{rel}/.env' \
                 && rm -rf -- '/srv/my app/releases/{rel}/storage' && ln -s -- ../../shared/storage '/srv/my app/releases/{rel}/storage'"
            )
        );
        assert_eq!(link_shared_cmd(&p, rel, &[]).unwrap(), "true");

        assert_eq!(remove_cmd(&[]), None);
        assert_eq!(
            remove_cmd(&p.delete_targets(&names(&[rel])).unwrap()).unwrap(),
            format!("rm -rf -- '/srv/my app/releases/{rel}'")
        );

        let pre = preflight_cmd(&p);
        assert!(pre.contains("[ -e '/srv/my app/.git' ]"));
        assert!(pre.ends_with("mkdir -p -- '/srv/my app' && cd -- '/srv/my app' && pwd -P"));

        assert_eq!(
            health_cmd("http://localhost:3000/h?a=1&b=2").unwrap(),
            "curl -s -o /dev/null -m 10 -w '%{http_code}' 'http://localhost:3000/h?a=1&b=2'"
        );
        assert!(health_cmd("file:///etc/passwd").is_err());
        assert!(health_cmd("http://x y").is_err());
    }

    #[test]
    fn pm2_handling() {
        let p = paths();
        let jlist = r#"[PM2] some warning
[{"name":"api","pm2_env":{"pm_cwd":"/srv/api/current"}},{"name":"old","pm2_env":{"pm_cwd":"/srv/old"}}]"#;
        assert_eq!(
            pm2_state(jlist, "api", &p.current).unwrap(),
            Pm2State::FromCurrent
        );
        assert_eq!(
            pm2_state(jlist, "old", &p.current).unwrap(),
            Pm2State::Elsewhere("/srv/old".into())
        );
        assert_eq!(
            pm2_state("[]", "api", &p.current).unwrap(),
            Pm2State::Missing
        );
        assert!(pm2_state("garbage", "api", &p.current).is_err());

        assert_eq!(
            pm2_cmd(&p, "api", &Pm2State::FromCurrent).unwrap(),
            "cd -- /srv/api/current && pm2 reload api --update-env && pm2 save"
        );
        assert_eq!(
            pm2_cmd(&p, "api", &Pm2State::Missing).unwrap(),
            "cd -- /srv/api/current && pm2 start npm --name api --cwd /srv/api/current -- start && pm2 save"
        );
        assert!(pm2_cmd(&p, "api", &Pm2State::Elsewhere("/x".into()))
            .unwrap()
            .starts_with("pm2 delete api && cd -- /srv/api/current && pm2 start"));
        assert!(pm2_cmd(&p, "a;b", &Pm2State::Missing).is_err());
    }
}
