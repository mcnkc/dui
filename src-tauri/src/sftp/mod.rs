//! Remote filesystem operations over SFTP (with exec fallbacks for things SFTP v3 cannot do).

pub mod local;
pub mod transfer;

pub use transfer::TransferManager;

use crate::core::error::{AppError, AppResult};
use crate::security::shell::{cmd, quote};
use crate::security::validate;
use crate::ssh::{ExecOptions, ServerSession};
use russh_sftp::protocol::{FileAttributes, OpenFlags};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

pub const MAX_EDIT_SIZE: u64 = 10 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum EntryKind {
    File,
    Dir,
    Symlink,
    Other,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub kind: EntryKind,
    pub size: u64,
    pub mode: u32,
    pub permissions: String,
    pub mtime: Option<u32>,
    pub uid: Option<u32>,
    pub gid: Option<u32>,
    pub link_target: Option<String>,
    /// For symlinks: whether the target is a directory.
    pub target_is_dir: bool,
    pub hidden: bool,
}

pub fn perm_string(mode: u32) -> String {
    let mut s = String::with_capacity(9);
    for shift in [6u32, 3, 0] {
        let bits = (mode >> shift) & 7;
        s.push(if bits & 4 != 0 { 'r' } else { '-' });
        s.push(if bits & 2 != 0 { 'w' } else { '-' });
        s.push(if bits & 1 != 0 { 'x' } else { '-' });
    }
    s
}

pub fn join(dir: &str, name: &str) -> String {
    if dir.ends_with('/') {
        format!("{dir}{name}")
    } else {
        format!("{dir}/{name}")
    }
}

pub fn parent(path: &str) -> String {
    match path.trim_end_matches('/').rsplit_once('/') {
        Some(("", _)) | None => "/".into(),
        Some((p, _)) => p.into(),
    }
}

fn kind_of(a: &FileAttributes) -> EntryKind {
    if a.is_symlink() {
        EntryKind::Symlink
    } else if a.is_dir() {
        EntryKind::Dir
    } else if a.is_regular() {
        EntryKind::File
    } else {
        EntryKind::Other
    }
}

fn entry_from(name: String, path: String, a: &FileAttributes) -> FileEntry {
    let mode = a.permissions.unwrap_or(0) & 0o7777;
    FileEntry {
        hidden: name.starts_with('.'),
        name,
        path,
        kind: kind_of(a),
        size: a.size.unwrap_or(0),
        mode,
        permissions: perm_string(mode),
        mtime: a.mtime,
        uid: a.uid,
        gid: a.gid,
        link_target: None,
        target_is_dir: false,
    }
}

pub async fn home(s: &ServerSession) -> AppResult<String> {
    let sftp = s.sftp().await?;
    Ok(sftp.canonicalize(".").await?.to_string())
}

pub async fn list_dir(s: &ServerSession, path: &str) -> AppResult<Vec<FileEntry>> {
    let path = validate::normalize_remote(path)?;
    let sftp = s.sftp().await?;
    let mut out = Vec::new();
    for e in sftp.read_dir(path.clone()).await? {
        let name = e.file_name().to_string();
        if name == "." || name == ".." {
            continue;
        }
        let full = join(&path, &name);
        let meta = e.metadata();
        let mut entry = entry_from(name, full.clone(), &meta);
        if entry.kind == EntryKind::Symlink {
            entry.link_target = sftp
                .read_link(full.clone())
                .await
                .ok()
                .map(|t| t.to_string());
            entry.target_is_dir = sftp
                .metadata(full)
                .await
                .map(|m| m.is_dir())
                .unwrap_or(false);
        }
        out.push(entry);
    }
    out.sort_by(|a, b| {
        let ad = a.kind == EntryKind::Dir || a.target_is_dir;
        let bd = b.kind == EntryKind::Dir || b.target_is_dir;
        bd.cmp(&ad)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(out)
}

pub async fn stat(s: &ServerSession, path: &str) -> AppResult<FileEntry> {
    let path = validate::normalize_remote(path)?;
    let sftp = s.sftp().await?;
    let meta = sftp.symlink_metadata(path.clone()).await?;
    let name = path.rsplit('/').next().unwrap_or("/").to_string();
    let mut e = entry_from(name, path.clone(), &meta);
    if e.kind == EntryKind::Symlink {
        e.link_target = sftp
            .read_link(path.clone())
            .await
            .ok()
            .map(|t| t.to_string());
        e.target_is_dir = sftp
            .metadata(path)
            .await
            .map(|m| m.is_dir())
            .unwrap_or(false);
    }
    Ok(e)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContent {
    pub path: String,
    pub content: String,
    pub binary: bool,
    pub size: u64,
    pub mtime: Option<u32>,
    pub sha256: String,
}

fn sha256_hex(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

pub async fn read_text(s: &ServerSession, path: &str) -> AppResult<FileContent> {
    let path = validate::normalize_remote(path)?;
    let sftp = s.sftp().await?;
    let meta = sftp.metadata(path.clone()).await?;
    if meta.is_dir() {
        return Err(AppError::Validation("bir dizin açılamaz".into()));
    }
    let size = meta.size.unwrap_or(0);
    if size > MAX_EDIT_SIZE {
        return Err(AppError::Validation(format!(
            "dosya düzenleyici için çok büyük ({} MB üstü)",
            MAX_EDIT_SIZE / 1024 / 1024
        )));
    }
    let data = sftp.read(path.clone()).await?;
    let sha = sha256_hex(&data);
    let binary = data.iter().take(8000).any(|b| *b == 0) || std::str::from_utf8(&data).is_err();
    Ok(FileContent {
        path,
        content: if binary {
            String::new()
        } else {
            String::from_utf8(data).unwrap_or_default()
        },
        binary,
        size,
        mtime: meta.mtime,
        sha256: sha,
    })
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteRequest {
    pub path: String,
    pub content: String,
    /// SHA-256 of the content the editor originally loaded. `None` for new files.
    pub expected_sha256: Option<String>,
    #[serde(default)]
    pub force: bool,
    #[serde(default)]
    pub backup: bool,
    #[serde(default)]
    pub create_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteResult {
    pub sha256: String,
    pub mtime: Option<u32>,
    pub size: u64,
    pub backup_path: Option<String>,
}

/// Safe write: detects remote modifications, optionally backs up, writes atomically
/// via a temp file + rename and preserves the original permissions.
pub async fn write_text(s: &ServerSession, req: &WriteRequest) -> AppResult<WriteResult> {
    let path = validate::normalize_remote(&req.path)?;
    let sftp = s.sftp().await?;
    let existing = sftp.metadata(path.clone()).await.ok();
    if req.create_only && existing.is_some() {
        return Err(AppError::Conflict(format!("{path} zaten var")));
    }
    let mut backup_path = None;
    let mut orig_perms = None;
    if let Some(meta) = &existing {
        if meta.is_dir() {
            return Err(AppError::Validation("hedef bir dizin".into()));
        }
        orig_perms = meta.permissions;
        let current = sftp.read(path.clone()).await?;
        if !req.force {
            if let Some(exp) = &req.expected_sha256 {
                if *exp != sha256_hex(&current) {
                    return Err(AppError::Conflict(
                        "dosya siz açtıktan sonra sunucuda değişti".into(),
                    ));
                }
            } else {
                return Err(AppError::Conflict("dosya zaten mevcut".into()));
            }
        }
        if req.backup {
            let ts = chrono::Utc::now().format("%Y%m%d%H%M%S");
            let bp = format!("{path}.dui-bak-{ts}");
            sftp.write(bp.clone(), &current).await?;
            backup_path = Some(bp);
        }
    }
    let name = path.rsplit('/').next().unwrap_or("file");
    let tmp = join(
        &parent(&path),
        &format!(".{name}.dui-tmp-{}", &crate::models::new_id()[..8]),
    );
    {
        let mut f = sftp
            .open_with_flags(
                tmp.clone(),
                OpenFlags::CREATE | OpenFlags::TRUNCATE | OpenFlags::WRITE,
            )
            .await?;
        f.write_all(req.content.as_bytes()).await?;
        f.flush().await?;
        f.shutdown().await.ok();
    }
    if let Some(p) = orig_perms {
        let attrs = FileAttributes {
            permissions: Some(p),
            ..FileAttributes::empty()
        };
        let _ = sftp.set_metadata(tmp.clone(), attrs).await;
    }
    let renamed = matches!(sftp.posix_rename(tmp.clone(), path.clone()).await, Ok(true));
    if !renamed {
        let _ = sftp.remove_file(path.clone()).await;
        if let Err(e) = sftp.rename(tmp.clone(), path.clone()).await {
            let _ = sftp.remove_file(tmp).await;
            return Err(e.into());
        }
    }
    let meta = sftp.metadata(path).await?;
    Ok(WriteResult {
        sha256: sha256_hex(req.content.as_bytes()),
        mtime: meta.mtime,
        size: meta.size.unwrap_or(0),
        backup_path,
    })
}

pub async fn mkdir(s: &ServerSession, path: &str) -> AppResult<()> {
    let path = validate::normalize_remote(path)?;
    s.sftp().await?.create_dir(path).await?;
    Ok(())
}

pub async fn mkdir_p(s: &ServerSession, path: &str) -> AppResult<()> {
    let path = validate::normalize_remote(path)?;
    s.exec(
        &cmd("mkdir", &["-p", "--", &path]),
        ExecOptions::timeout(30),
    )
    .await?
    .check()?;
    Ok(())
}

pub async fn delete(s: &ServerSession, paths: &[String]) -> AppResult<()> {
    let mut args = vec!["-rf".to_string(), "--".to_string()];
    for p in paths {
        let n = validate::normalize_remote(p)?;
        if validate::is_protected_path(&n) {
            return Err(AppError::Validation(format!(
                "{n} korumalı bir sistem dizini; silinemez"
            )));
        }
        args.push(n);
    }
    s.exec(&cmd("rm", &args), ExecOptions::timeout(300))
        .await?
        .check()?;
    Ok(())
}

pub async fn rename(s: &ServerSession, from: &str, to: &str) -> AppResult<()> {
    let from = validate::normalize_remote(from)?;
    let to = validate::normalize_remote(to)?;
    if validate::is_protected_path(&from) {
        return Err(AppError::Validation("korumalı dizin taşınamaz".into()));
    }
    let sftp = s.sftp().await?;
    if sftp.try_exists(to.clone()).await.unwrap_or(false) {
        return Err(AppError::Conflict(format!("{to} zaten var")));
    }
    sftp.rename(from, to).await?;
    Ok(())
}

/// Move or copy several entries into a destination directory.
pub async fn transfer_within(
    s: &ServerSession,
    paths: &[String],
    dest_dir: &str,
    copy: bool,
) -> AppResult<()> {
    let dest = validate::normalize_remote(dest_dir)?;
    let mut args: Vec<String> = if copy { vec!["-a".into()] } else { vec![] };
    args.push("-n".into());
    args.push("--".into());
    for p in paths {
        let n = validate::normalize_remote(p)?;
        if !copy && validate::is_protected_path(&n) {
            return Err(AppError::Validation(format!("{n} korumalı; taşınamaz")));
        }
        args.push(n);
    }
    args.push(dest);
    s.exec(
        &cmd(if copy { "cp" } else { "mv" }, &args),
        ExecOptions::timeout(600),
    )
    .await?
    .check()?;
    Ok(())
}

pub async fn chmod(
    s: &ServerSession,
    paths: &[String],
    mode: &str,
    recursive: bool,
    sudo: bool,
) -> AppResult<()> {
    validate::octal_mode(mode)?;
    let mut args: Vec<String> = Vec::new();
    if recursive {
        args.push("-R".into());
    }
    args.push(mode.into());
    args.push("--".into());
    for p in paths {
        let n = validate::normalize_remote(p)?;
        if recursive && validate::is_protected_path(&n) {
            return Err(AppError::Validation(format!(
                "{n} üzerinde özyinelemeli değişiklik engellendi"
            )));
        }
        args.push(n);
    }
    let c = cmd("chmod", &args);
    let out = if sudo {
        s.exec_privileged(&c, ExecOptions::timeout(120)).await?
    } else {
        s.exec(&c, ExecOptions::timeout(120)).await?
    };
    out.check()?;
    Ok(())
}

pub async fn chown(
    s: &ServerSession,
    paths: &[String],
    owner: &str,
    group: Option<&str>,
    recursive: bool,
) -> AppResult<()> {
    validate::identifier("kullanıcı", owner)?;
    if let Some(g) = group {
        validate::identifier("grup", g)?;
    }
    let spec = match group {
        Some(g) if !g.is_empty() => format!("{owner}:{g}"),
        _ => owner.to_string(),
    };
    let mut args: Vec<String> = Vec::new();
    if recursive {
        args.push("-R".into());
    }
    args.push(spec);
    args.push("--".into());
    for p in paths {
        let n = validate::normalize_remote(p)?;
        if recursive && validate::is_protected_path(&n) {
            return Err(AppError::Validation(format!(
                "{n} üzerinde özyinelemeli değişiklik engellendi"
            )));
        }
        args.push(n);
    }
    s.exec_privileged(&cmd("chown", &args), ExecOptions::timeout(120))
        .await?
        .check()?;
    Ok(())
}

pub async fn symlink(s: &ServerSession, target: &str, link_path: &str) -> AppResult<()> {
    let link_path = validate::normalize_remote(link_path)?;
    if target.is_empty() || target.contains('\0') {
        return Err(AppError::Validation("geçersiz hedef".into()));
    }
    s.exec(
        &cmd("ln", &["-s", "--", target, &link_path]),
        ExecOptions::timeout(30),
    )
    .await?
    .check()?;
    Ok(())
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ArchiveFormat {
    Zip,
    TarGz,
    Tar,
}

pub async fn compress(
    s: &ServerSession,
    paths: &[String],
    dest: &str,
    format: ArchiveFormat,
) -> AppResult<()> {
    let dest = validate::normalize_remote(dest)?;
    if paths.is_empty() {
        return Err(AppError::Validation("öğe seçilmedi".into()));
    }
    let base = parent(&validate::normalize_remote(&paths[0])?);
    let mut names = Vec::new();
    for p in paths {
        let n = validate::normalize_remote(p)?;
        if parent(&n) != base {
            return Err(AppError::Validation(
                "tüm öğeler aynı dizinde olmalı".into(),
            ));
        }
        names.push(n.rsplit('/').next().unwrap_or_default().to_string());
    }
    let quoted: Vec<String> = names.iter().map(|n| quote(n)).collect();
    let script = match format {
        ArchiveFormat::Zip => format!(
            "cd {} && zip -rq {} -- {}",
            quote(&base),
            quote(&dest),
            quoted.join(" ")
        ),
        ArchiveFormat::TarGz => format!(
            "cd {} && tar -czf {} -- {}",
            quote(&base),
            quote(&dest),
            quoted.join(" ")
        ),
        ArchiveFormat::Tar => format!(
            "cd {} && tar -cf {} -- {}",
            quote(&base),
            quote(&dest),
            quoted.join(" ")
        ),
    };
    s.exec(
        &format!("sh -c {}", quote(&script)),
        ExecOptions::timeout(1800),
    )
    .await?
    .check()?;
    Ok(())
}

pub async fn extract(s: &ServerSession, archive: &str, dest_dir: &str) -> AppResult<()> {
    let archive = validate::normalize_remote(archive)?;
    let dest = validate::normalize_remote(dest_dir)?;
    let lower = archive.to_lowercase();
    let c = if lower.ends_with(".zip") {
        cmd("unzip", &["-o", "-q", &archive, "-d", &dest])
    } else if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
        cmd("tar", &["-xzf", &archive, "-C", &dest])
    } else if lower.ends_with(".tar") {
        cmd("tar", &["-xf", &archive, "-C", &dest])
    } else if lower.ends_with(".gz") {
        cmd("gunzip", &["-k", &archive])
    } else {
        return Err(AppError::Unsupported("desteklenmeyen arşiv biçimi".into()));
    };
    s.exec(&c, ExecOptions::timeout(1800)).await?.check()?;
    Ok(())
}

pub async fn search(
    s: &ServerSession,
    root: &str,
    pattern: &str,
    content: bool,
    max: u32,
) -> AppResult<Vec<String>> {
    let root = validate::normalize_remote(root)?;
    if pattern.is_empty() || pattern.len() > 256 {
        return Err(AppError::Validation("geçersiz arama".into()));
    }
    let script = if content {
        format!("grep -rIl --exclude-dir=node_modules --exclude-dir=.git -e {} -- {} 2>/dev/null | head -n {}", quote(pattern), quote(&root), max)
    } else {
        format!("find {} -xdev -iname {} -not -path '*/node_modules/*' -not -path '*/.git/*' 2>/dev/null | head -n {}", quote(&root), quote(&format!("*{pattern}*")), max)
    };
    let out = s
        .exec(
            &format!("sh -c {}", quote(&script)),
            ExecOptions::timeout(120),
        )
        .await?;
    Ok(out
        .stdout
        .lines()
        .filter(|l| !l.is_empty())
        .map(str::to_owned)
        .collect())
}

pub async fn dir_size(s: &ServerSession, path: &str) -> AppResult<u64> {
    let path = validate::normalize_remote(path)?;
    let out = s
        .exec(
            &format!("du -sb -- {} 2>/dev/null", quote(&path)),
            ExecOptions::timeout(300),
        )
        .await?;
    out.stdout
        .split_whitespace()
        .next()
        .and_then(|n| n.parse().ok())
        .ok_or(AppError::Command {
            code: out.exit_code,
            stderr: out.stderr,
        })
}

pub async fn checksum(s: &ServerSession, path: &str, algo: &str) -> AppResult<String> {
    let path = validate::normalize_remote(path)?;
    let prog = match algo {
        "md5" => "md5sum",
        "sha1" => "sha1sum",
        "sha256" => "sha256sum",
        "sha512" => "sha512sum",
        _ => return Err(AppError::Validation("desteklenmeyen algoritma".into())),
    };
    let out = s
        .exec(&cmd(prog, &["--", &path]), ExecOptions::timeout(600))
        .await?
        .check()?;
    Ok(out
        .stdout
        .split_whitespace()
        .next()
        .unwrap_or_default()
        .to_string())
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct IdNames {
    pub users: std::collections::BTreeMap<u32, String>,
    pub groups: std::collections::BTreeMap<u32, String>,
}

pub async fn id_names(s: &ServerSession) -> AppResult<IdNames> {
    let out = s
        .exec(
            "getent passwd | cut -d: -f1,3; echo ---; getent group | cut -d: -f1,3",
            ExecOptions::timeout(20),
        )
        .await?;
    let mut res = IdNames::default();
    let mut groups = false;
    for line in out.stdout.lines() {
        if line == "---" {
            groups = true;
            continue;
        }
        if let Some((name, id)) = line.split_once(':') {
            if let Ok(id) = id.parse() {
                if groups {
                    res.groups.insert(id, name.into());
                } else {
                    res.users.insert(id, name.into());
                }
            }
        }
    }
    Ok(res)
}

/// Read up to `max` bytes of a file (used by the AI read_file tool).
pub async fn read_head(s: &ServerSession, path: &str, max: usize) -> AppResult<(String, bool)> {
    let path = validate::normalize_remote(path)?;
    let sftp = s.sftp().await?;
    let mut f = sftp.open(path).await?;
    let mut buf = vec![0u8; max + 1];
    let mut n = 0;
    while n < buf.len() {
        let r = f.read(&mut buf[n..]).await?;
        if r == 0 {
            break;
        }
        n += r;
    }
    let truncated = n > max;
    buf.truncate(n.min(max));
    Ok((String::from_utf8_lossy(&buf).into_owned(), truncated))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn perms() {
        assert_eq!(perm_string(0o755), "rwxr-xr-x");
        assert_eq!(perm_string(0o640), "rw-r-----");
    }

    #[test]
    fn paths() {
        assert_eq!(join("/var", "www"), "/var/www");
        assert_eq!(join("/", "etc"), "/etc");
        assert_eq!(parent("/var/www/app"), "/var/www");
        assert_eq!(parent("/var"), "/");
    }
}
