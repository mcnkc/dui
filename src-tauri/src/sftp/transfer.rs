//! Transfer queue: concurrent uploads/downloads with progress, pause/resume and cancel.

use super::{join, mkdir_p};
use crate::core::audit::{self, Audit};
use crate::core::error::{AppError, AppResult};
use crate::core::events::{SharedEmitter, TRANSFER_EVENT};
use crate::database::repo::transfers;
use crate::database::Db;
use crate::models::{new_id, now, TransferRecord};
use crate::security::validate;
use crate::ssh::ConnectionManager;
use russh_sftp::protocol::OpenFlags;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::sync::Semaphore;
use tokio_util::sync::CancellationToken;

const CHUNK: usize = 256 * 1024;
const CONCURRENCY: usize = 3;
/// Backoff (seconds) between automatic retries of a failed transfer.
const RETRY_DELAYS: [u64; 4] = [2, 5, 10, 20];

/// Temporary name a transfer writes to before the final rename.
/// The job id (a random UUID) makes the name unpredictable, so another user cannot plant
/// it in a shared directory such as /tmp before the transfer starts.
fn part_name(path: &str, job_id: &str) -> String {
    let nonce: String = job_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(12)
        .collect();
    format!("{path}.{nonce}.dui-part")
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Direction {
    Upload,
    Download,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum JobState {
    Queued,
    Running,
    Paused,
    Done,
    Error,
    Cancelled,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferJob {
    pub id: String,
    pub server_id: String,
    pub direction: Direction,
    pub local_path: String,
    pub remote_path: String,
    pub total: u64,
    pub transferred: u64,
    pub state: JobState,
    pub error: Option<String>,
    pub bytes_per_sec: u64,
    pub created_at: String,
    /// Owner uid of the remote part file this job created; resume requires it to match.
    #[serde(skip)]
    pub part_uid: Option<u32>,
}

struct JobCtl {
    job: TransferJob,
    cancel: CancellationToken,
    pause_requested: bool,
}

pub struct TransferManager {
    conn: Arc<ConnectionManager>,
    db: Arc<Db>,
    emitter: SharedEmitter,
    jobs: Mutex<HashMap<String, JobCtl>>,
    order: Mutex<Vec<String>>,
    sem: Arc<Semaphore>,
}

impl TransferManager {
    pub fn new(conn: Arc<ConnectionManager>, db: Arc<Db>, emitter: SharedEmitter) -> Arc<Self> {
        Arc::new(Self {
            conn,
            db,
            emitter,
            jobs: Mutex::new(HashMap::new()),
            order: Mutex::new(Vec::new()),
            sem: Arc::new(Semaphore::new(CONCURRENCY)),
        })
    }

    pub fn list(&self) -> Vec<TransferJob> {
        let jobs = self.jobs.lock().unwrap_or_else(|e| e.into_inner());
        let order = self.order.lock().unwrap_or_else(|e| e.into_inner());
        order
            .iter()
            .rev()
            .filter_map(|id| jobs.get(id).map(|c| c.job.clone()))
            .collect()
    }

    fn emit(&self, job: &TransferJob) {
        self.emitter.emit(
            TRANSFER_EVENT,
            serde_json::to_value(job).unwrap_or_default(),
        );
    }

    fn update<F: FnOnce(&mut TransferJob)>(&self, id: &str, f: F) -> Option<TransferJob> {
        let mut jobs = self.jobs.lock().ok()?;
        let ctl = jobs.get_mut(id)?;
        f(&mut ctl.job);
        Some(ctl.job.clone())
    }

    fn add_job(
        self: &Arc<Self>,
        server_id: &str,
        dir: Direction,
        local: String,
        remote: String,
        total: u64,
    ) -> String {
        let id = new_id();
        let job = TransferJob {
            id: id.clone(),
            server_id: server_id.into(),
            direction: dir,
            local_path: local,
            remote_path: remote,
            total,
            transferred: 0,
            state: JobState::Queued,
            error: None,
            bytes_per_sec: 0,
            created_at: now(),
            part_uid: None,
        };
        let _ = self.db.with(|c| {
            transfers::insert(
                c,
                &TransferRecord {
                    id: id.clone(),
                    server_id: job.server_id.clone(),
                    direction: if dir == Direction::Upload {
                        "upload".into()
                    } else {
                        "download".into()
                    },
                    local_path: job.local_path.clone(),
                    remote_path: job.remote_path.clone(),
                    size: total,
                    status: "queued".into(),
                    error: None,
                    started_at: now(),
                    finished_at: None,
                },
            )
        });
        self.emit(&job);
        self.jobs.lock().unwrap_or_else(|e| e.into_inner()).insert(
            id.clone(),
            JobCtl {
                job,
                cancel: CancellationToken::new(),
                pause_requested: false,
            },
        );
        self.order
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push(id.clone());
        self.spawn(id.clone());
        id
    }

    fn spawn(self: &Arc<Self>, id: String) {
        let mgr = self.clone();
        tokio::spawn(async move {
            let Ok(_permit) = mgr.sem.clone().acquire_owned().await else {
                return;
            };
            let token = match mgr
                .jobs
                .lock()
                .ok()
                .and_then(|j| j.get(&id).map(|c| c.cancel.clone()))
            {
                Some(t) => t,
                None => return,
            };
            if token.is_cancelled() {
                return;
            }
            if let Some(j) = mgr.update(&id, |j| j.state = JobState::Running) {
                mgr.emit(&j);
            }
            // Retry transport failures (SFTP channel dropped, timeouts, reconnects): the
            // next attempt resumes from the .dui-part file on a fresh SFTP session.
            let mut attempt = 0usize;
            let res = loop {
                let res = mgr.run(&id, token.clone()).await;
                match &res {
                    Err(e) if !matches!(e, AppError::Cancelled) && attempt < RETRY_DELAYS.len() => {
                        log::warn!("aktarım hatası, yeniden denenecek ({}): {e}", attempt + 1);
                        if let Some(sid) = mgr.update(&id, |_| {}).map(|j| j.server_id) {
                            if let Ok(s) = mgr.conn.get(&sid).await {
                                s.reset_sftp().await;
                            }
                        }
                        tokio::select! {
                            _ = tokio::time::sleep(std::time::Duration::from_secs(RETRY_DELAYS[attempt])) => {}
                            _ = token.cancelled() => break Err(AppError::Cancelled),
                        }
                        attempt += 1;
                    }
                    _ => break res,
                }
            };
            let paused = mgr
                .jobs
                .lock()
                .ok()
                .and_then(|j| j.get(&id).map(|c| c.pause_requested))
                .unwrap_or(false);
            let job = mgr.update(&id, |j| match &res {
                Ok(()) => {
                    j.state = JobState::Done;
                    j.transferred = j.total.max(j.transferred);
                }
                Err(AppError::Cancelled) if paused => j.state = JobState::Paused,
                Err(AppError::Cancelled) => j.state = JobState::Cancelled,
                Err(e) => {
                    j.state = JobState::Error;
                    j.error = Some(e.to_string());
                }
            });
            if let Some(j) = job {
                mgr.emit(&j);
                if j.state != JobState::Paused {
                    let status = match j.state {
                        JobState::Done => "done",
                        JobState::Cancelled => "cancelled",
                        _ => "error",
                    };
                    let _ = mgr.db.with(|c| {
                        transfers::finish(c, &j.id, status, j.transferred, j.error.as_deref())
                    });
                    let action = if j.direction == Direction::Upload {
                        "Dosya yüklendi"
                    } else {
                        "Dosya indirildi"
                    };
                    if j.state == JobState::Done {
                        audit::record(
                            &mgr.db,
                            &mgr.emitter,
                            Audit {
                                server_id: Some(&j.server_id),
                                category: "files",
                                action,
                                detail: Some(&j.remote_path),
                                status: "ok",
                                actor: "user",
                            },
                        );
                    }
                }
            }
        });
    }

    async fn run(&self, id: &str, token: CancellationToken) -> AppResult<()> {
        let job = self
            .jobs
            .lock()
            .ok()
            .and_then(|j| j.get(id).map(|c| c.job.clone()))
            .ok_or(AppError::NotFound("aktarım".into()))?;
        let session = self.conn.get(&job.server_id).await?;
        let sftp = session.sftp().await?;
        let started = Instant::now();
        let mut last_emit = Instant::now();
        let mut buf = vec![0u8; CHUNK];
        match job.direction {
            Direction::Upload => {
                // Write to "<name>.dui-part" and rename at the end, so an interrupted upload
                // never leaves a truncated file under the real name.
                let part = part_name(&job.remote_path, &job.id);
                // Resume only into the part file this job created: a regular file (lstat,
                // so never through a symlink) still owned by the uid recorded at creation.
                let lstat = match (job.transferred > 0, job.part_uid) {
                    (true, Some(uid)) => sftp
                        .symlink_metadata(part.clone())
                        .await
                        .ok()
                        .filter(|m| m.is_regular() && !m.is_symlink() && m.uid == Some(uid)),
                    _ => None,
                };
                // Open, then fstat the handle: if the entry was swapped between lstat and open
                // (e.g. for a symlink to another file), owner, size or mtime differ and we
                // restart with a fresh exclusive part file instead of writing into it.
                let mut resumed = None;
                if let Some(l) = lstat.filter(|l| l.size.unwrap_or(0) > 0) {
                    let f = sftp.open_with_flags(part.clone(), OpenFlags::WRITE).await?;
                    let fs = f.metadata().await?;
                    let same = fs.is_regular()
                        && fs.uid == l.uid
                        && fs.size == l.size
                        && fs.mtime == l.mtime;
                    if same {
                        resumed = Some((f, l.size.unwrap_or(0).min(job.total)));
                    } else {
                        log::warn!("parça dosyası değişmiş, aktarım baştan başlıyor: {part}");
                        let _ = f.close().await;
                    }
                }
                let offset = resumed.as_ref().map(|r| r.1).unwrap_or(0);
                let mut done = offset;
                let mut src = tokio::fs::File::open(&job.local_path).await?;
                let mut dst = if let Some((f, _)) = resumed {
                    f
                } else {
                    // Fresh start: drop any stale/planted entry (removes a symlink itself,
                    // not its target) and create exclusively, failing if it reappears.
                    let _ = sftp.remove_file(part.clone()).await;
                    let f = sftp
                        .open_with_flags(
                            part.clone(),
                            OpenFlags::CREATE | OpenFlags::EXCLUDE | OpenFlags::WRITE,
                        )
                        .await?;
                    let uid = sftp.symlink_metadata(part.clone()).await?.uid;
                    self.update(id, |j| j.part_uid = uid);
                    f
                };
                if offset > 0 {
                    src.seek(std::io::SeekFrom::Start(offset)).await?;
                    dst.seek(std::io::SeekFrom::Start(offset)).await?;
                }
                loop {
                    if token.is_cancelled() {
                        dst.flush().await.ok();
                        return Err(AppError::Cancelled);
                    }
                    let n = src.read(&mut buf).await?;
                    if n == 0 {
                        break;
                    }
                    dst.write_all(&buf[..n]).await?;
                    done += n as u64;
                    self.progress(id, done, offset, started, &mut last_emit);
                }
                dst.flush().await?;
                dst.shutdown().await?;
                drop(dst);
                let size = sftp.metadata(part.clone()).await?.size.unwrap_or(0);
                if size != job.total {
                    return Err(AppError::Sftp(format!(
                        "yüklenen boyut uyuşmuyor ({size} / {} bayt)",
                        job.total
                    )));
                }
                if !matches!(
                    sftp.posix_rename(part.clone(), job.remote_path.clone())
                        .await,
                    Ok(true)
                ) {
                    let _ = sftp.remove_file(job.remote_path.clone()).await;
                    sftp.rename(part, job.remote_path.clone()).await?;
                }
                self.update(id, |j| j.transferred = done);
                Ok(())
            }
            Direction::Download => {
                if let Some(p) = Path::new(&job.local_path).parent() {
                    tokio::fs::create_dir_all(p).await?;
                }
                let part = part_name(&job.local_path, &job.id);
                let offset = if job.transferred > 0 {
                    tokio::fs::metadata(&part)
                        .await
                        .map(|m| m.len())
                        .unwrap_or(0)
                        .min(job.total)
                } else {
                    0
                };
                let mut done = offset;
                let mut src = sftp.open(job.remote_path.clone()).await?;
                let mut dst = tokio::fs::OpenOptions::new()
                    .create(true)
                    .write(true)
                    .truncate(offset == 0)
                    .open(&part)
                    .await?;
                if offset > 0 {
                    src.seek(std::io::SeekFrom::Start(offset)).await?;
                    dst.seek(std::io::SeekFrom::Start(offset)).await?;
                }
                loop {
                    if token.is_cancelled() {
                        dst.flush().await.ok();
                        return Err(AppError::Cancelled);
                    }
                    let n = src.read(&mut buf).await?;
                    if n == 0 {
                        break;
                    }
                    dst.write_all(&buf[..n]).await?;
                    done += n as u64;
                    self.progress(id, done, offset, started, &mut last_emit);
                }
                dst.flush().await?;
                drop(dst);
                let size = tokio::fs::metadata(&part).await?.len();
                if size != job.total {
                    return Err(AppError::Sftp(format!(
                        "indirilen boyut uyuşmuyor ({size} / {} bayt)",
                        job.total
                    )));
                }
                tokio::fs::rename(&part, &job.local_path).await?;
                self.update(id, |j| j.transferred = done);
                Ok(())
            }
        }
    }

    fn progress(&self, id: &str, done: u64, offset: u64, started: Instant, last: &mut Instant) {
        if last.elapsed().as_millis() < 200 {
            return;
        }
        *last = Instant::now();
        let secs = started.elapsed().as_secs_f64().max(0.001);
        let speed = ((done - offset) as f64 / secs) as u64;
        if let Some(j) = self.update(id, |j| {
            j.transferred = done;
            j.bytes_per_sec = speed;
        }) {
            self.emit(&j);
        }
    }

    /// Queue uploads of local files/directories into `remote_dir`.
    pub async fn upload(
        self: &Arc<Self>,
        server_id: &str,
        local_paths: &[String],
        remote_dir: &str,
    ) -> AppResult<Vec<String>> {
        let remote_dir = validate::normalize_remote(remote_dir)?;
        let session = self.conn.get(server_id).await?;
        let mut ids = Vec::new();
        for lp in local_paths {
            let p = PathBuf::from(lp);
            let name = p
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .ok_or_else(|| AppError::Validation("geçersiz yerel yol".into()))?;
            let meta = tokio::fs::metadata(&p).await?;
            if meta.is_dir() {
                let base_remote = join(&remote_dir, &name);
                let files = tokio::task::spawn_blocking(move || walk_local(&p))
                    .await
                    .map_err(|e| AppError::Internal(e.to_string()))??;
                let mut dirs: Vec<String> = vec![base_remote.clone()];
                for (rel, _) in &files {
                    if let Some(parent) = Path::new(rel).parent() {
                        let rp = parent.to_string_lossy().replace('\\', "/");
                        if !rp.is_empty() {
                            dirs.push(join(&base_remote, &rp));
                        }
                    }
                }
                dirs.sort();
                dirs.dedup();
                for d in dirs {
                    mkdir_p(&session, &d).await?;
                }
                for (rel, size) in files {
                    let local = Path::new(lp).join(&rel).to_string_lossy().into_owned();
                    ids.push(self.add_job(
                        server_id,
                        Direction::Upload,
                        local,
                        join(&base_remote, &rel.replace('\\', "/")),
                        size,
                    ));
                }
            } else {
                ids.push(self.add_job(
                    server_id,
                    Direction::Upload,
                    lp.clone(),
                    join(&remote_dir, &name),
                    meta.len(),
                ));
            }
        }
        Ok(ids)
    }

    /// Queue downloads of remote files/directories into `local_dir`.
    pub async fn download(
        self: &Arc<Self>,
        server_id: &str,
        remote_paths: &[String],
        local_dir: &str,
    ) -> AppResult<Vec<String>> {
        let session = self.conn.get(server_id).await?;
        let sftp = session.sftp().await?;
        let mut ids = Vec::new();
        for rp in remote_paths {
            let rp = validate::normalize_remote(rp)?;
            let name = rp
                .rsplit('/')
                .next()
                .filter(|n| safe_component(n))
                .unwrap_or("indirilen")
                .to_string();
            let meta = sftp.metadata(rp.clone()).await?;
            if meta.is_dir() {
                let mut stack = vec![rp.clone()];
                while let Some(dir) = stack.pop() {
                    for e in sftp.read_dir(dir.clone()).await? {
                        let n = e.file_name().to_string();
                        if n == "." || n == ".." {
                            continue;
                        }
                        // The server controls entry names: never let them escape local_dir.
                        if !safe_component(&n) {
                            log::warn!("güvensiz uzak dosya adı atlandı: {n:?}");
                            continue;
                        }
                        let full = join(&dir, &n);
                        let m = e.metadata();
                        if m.is_dir() {
                            stack.push(full);
                        } else if m.is_regular() {
                            let rel = full
                                .trim_start_matches(&rp)
                                .trim_start_matches('/')
                                .to_string();
                            if !rel.split('/').all(safe_component) {
                                continue;
                            }
                            let local = Path::new(local_dir)
                                .join(&name)
                                .join(rel)
                                .to_string_lossy()
                                .into_owned();
                            ids.push(self.add_job(
                                server_id,
                                Direction::Download,
                                local,
                                full,
                                m.size.unwrap_or(0),
                            ));
                        }
                    }
                }
            } else {
                let local = Path::new(local_dir)
                    .join(&name)
                    .to_string_lossy()
                    .into_owned();
                ids.push(self.add_job(
                    server_id,
                    Direction::Download,
                    local,
                    rp,
                    meta.size.unwrap_or(0),
                ));
            }
        }
        Ok(ids)
    }

    pub fn pause(&self, id: &str) -> AppResult<()> {
        let mut jobs = self
            .jobs
            .lock()
            .map_err(|_| AppError::Internal("kilit".into()))?;
        let ctl = jobs
            .get_mut(id)
            .ok_or(AppError::NotFound("aktarım".into()))?;
        if matches!(ctl.job.state, JobState::Running | JobState::Queued) {
            ctl.pause_requested = true;
            ctl.cancel.cancel();
            if ctl.job.state == JobState::Queued {
                ctl.job.state = JobState::Paused;
                let j = ctl.job.clone();
                drop(jobs);
                self.emit(&j);
            }
        }
        Ok(())
    }

    pub fn resume(self: &Arc<Self>, id: &str) -> AppResult<()> {
        {
            let mut jobs = self
                .jobs
                .lock()
                .map_err(|_| AppError::Internal("kilit".into()))?;
            let ctl = jobs
                .get_mut(id)
                .ok_or(AppError::NotFound("aktarım".into()))?;
            if !matches!(ctl.job.state, JobState::Paused | JobState::Error) {
                return Ok(());
            }
            ctl.pause_requested = false;
            ctl.cancel = CancellationToken::new();
            ctl.job.state = JobState::Queued;
            ctl.job.error = None;
            self.emit(&ctl.job);
        }
        self.spawn(id.to_string());
        Ok(())
    }

    pub fn cancel(&self, id: &str) -> AppResult<()> {
        let mut jobs = self
            .jobs
            .lock()
            .map_err(|_| AppError::Internal("kilit".into()))?;
        if let Some(ctl) = jobs.get_mut(id) {
            ctl.pause_requested = false;
            ctl.cancel.cancel();
            if matches!(ctl.job.state, JobState::Queued | JobState::Paused) {
                ctl.job.state = JobState::Cancelled;
                let j = ctl.job.clone();
                drop(jobs);
                self.emit(&j);
            }
        }
        Ok(())
    }

    /// Remove finished jobs from the in-memory queue.
    pub fn clear_finished(&self) {
        let mut jobs = self.jobs.lock().unwrap_or_else(|e| e.into_inner());
        jobs.retain(|_, c| {
            matches!(
                c.job.state,
                JobState::Queued | JobState::Running | JobState::Paused
            )
        });
        self.order
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .retain(|id| jobs.contains_key(id));
    }
}

/// A single path component that cannot traverse or address another root.
pub fn safe_component(n: &str) -> bool {
    !n.is_empty()
        && n != "."
        && n != ".."
        && !n.contains(['/', '\\', ':', '\0'])
        && std::path::Path::new(n)
            .components()
            .all(|c| matches!(c, std::path::Component::Normal(_)))
}

/// Walk a local directory, returning (relative path, size) for every regular file.
fn walk_local(root: &Path) -> AppResult<Vec<(String, u64)>> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for e in std::fs::read_dir(&dir)? {
            let e = e?;
            let ft = e.file_type()?;
            let p = e.path();
            if ft.is_dir() {
                stack.push(p);
            } else if ft.is_file() {
                let rel = p
                    .strip_prefix(root)
                    .map_err(|e| AppError::Internal(e.to_string()))?
                    .to_string_lossy()
                    .into_owned();
                out.push((rel, e.metadata()?.len()));
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::safe_component;

    #[test]
    fn rejects_traversal_names() {
        assert!(safe_component("file.txt"));
        assert!(!safe_component(".."));
        assert!(!safe_component("a/b"));
        assert!(!safe_component("..\\x"));
        assert!(!safe_component("C:evil"));
        assert!(!safe_component(""));
    }
}
