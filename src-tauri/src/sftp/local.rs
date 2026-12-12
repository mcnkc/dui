//! Local filesystem browsing for the dual-pane file manager.

use super::{perm_string, EntryKind, FileEntry};
use crate::core::error::{AppError, AppResult};
use std::path::Path;

pub fn home() -> AppResult<String> {
    dirs::home_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .ok_or_else(|| AppError::NotFound("ana dizin".into()))
}

/// Filesystem roots (drive letters on Windows, `/` elsewhere).
pub fn roots() -> Vec<String> {
    #[cfg(windows)]
    {
        (b'A'..=b'Z')
            .map(|c| format!("{}:\\", c as char))
            .filter(|d| Path::new(d).exists())
            .collect()
    }
    #[cfg(not(windows))]
    {
        vec!["/".into()]
    }
}

pub fn list(path: &str) -> AppResult<Vec<FileEntry>> {
    let mut out = Vec::new();
    for e in std::fs::read_dir(path)? {
        let Ok(e) = e else { continue };
        let name = e.file_name().to_string_lossy().into_owned();
        let Ok(ft) = e.file_type() else { continue };
        let meta = e.metadata().ok();
        let kind = if ft.is_symlink() {
            EntryKind::Symlink
        } else if ft.is_dir() {
            EntryKind::Dir
        } else if ft.is_file() {
            EntryKind::File
        } else {
            EntryKind::Other
        };
        let mtime = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as u32);
        #[cfg(unix)]
        let mode = {
            use std::os::unix::fs::PermissionsExt;
            meta.as_ref()
                .map(|m| m.permissions().mode() & 0o7777)
                .unwrap_or(0)
        };
        #[cfg(not(unix))]
        let mode = if meta
            .as_ref()
            .map(|m| m.permissions().readonly())
            .unwrap_or(false)
        {
            0o444
        } else {
            0o644
        };
        let target_is_dir = kind == EntryKind::Symlink
            && std::fs::metadata(e.path())
                .map(|m| m.is_dir())
                .unwrap_or(false);
        out.push(FileEntry {
            hidden: name.starts_with('.'),
            path: e.path().to_string_lossy().into_owned(),
            name,
            kind,
            size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
            mode,
            permissions: perm_string(mode),
            mtime,
            uid: None,
            gid: None,
            link_target: None,
            target_is_dir,
        });
    }
    out.sort_by(|a, b| {
        let ad = a.kind == EntryKind::Dir || a.target_is_dir;
        let bd = b.kind == EntryKind::Dir || b.target_is_dir;
        bd.cmp(&ad)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(out)
}

pub fn parent(path: &str) -> Option<String> {
    Path::new(path)
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
}
