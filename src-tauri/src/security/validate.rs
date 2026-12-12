//! Validation of user / AI supplied values before they reach a remote system.

use crate::core::error::{AppError, AppResult};

pub fn host(h: &str) -> AppResult<()> {
    let h = h.trim();
    if h.is_empty() || h.len() > 253 {
        return Err(AppError::Validation("Geçersiz ana makine adı".into()));
    }
    if !h.chars().all(|c| c.is_ascii_alphanumeric() || ".-:[]_".contains(c)) {
        return Err(AppError::Validation("Ana makine adı geçersiz karakter içeriyor".into()));
    }
    Ok(())
}

pub fn username(u: &str) -> AppResult<()> {
    let u = u.trim();
    if u.is_empty() || u.len() > 64 || !u.chars().all(|c| c.is_ascii_alphanumeric() || "._-$@".contains(c)) {
        return Err(AppError::Validation("Geçersiz kullanıcı adı".into()));
    }
    Ok(())
}

/// Validate a remote path. Requires an absolute path without NUL bytes or newlines.
pub fn remote_path(p: &str) -> AppResult<()> {
    if p.is_empty() || !p.starts_with('/') {
        return Err(AppError::Validation(format!("Uzak yol mutlak olmalı: {p}")));
    }
    if p.len() > 4096 || p.contains('\0') || p.contains('\n') || p.contains('\r') {
        return Err(AppError::Validation("Uzak yol geçersiz karakter içeriyor".into()));
    }
    Ok(())
}

/// Normalize a remote absolute path lexically (resolves `.` and `..`, collapses slashes).
pub fn normalize_remote(p: &str) -> AppResult<String> {
    remote_path(p)?;
    let mut parts: Vec<&str> = Vec::new();
    for seg in p.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            s => parts.push(s),
        }
    }
    Ok(format!("/{}", parts.join("/")))
}

/// Paths whose deletion / recursive modification must never be performed.
pub fn is_protected_path(p: &str) -> bool {
    const PROTECTED: &[&str] = &[
        "/", "/bin", "/boot", "/dev", "/etc", "/home", "/lib", "/lib64", "/opt", "/proc", "/root", "/run",
        "/sbin", "/srv", "/sys", "/usr", "/var", "/usr/bin", "/usr/lib", "/usr/local", "/var/lib", "/var/log",
    ];
    let n = normalize_remote(p).unwrap_or_else(|_| p.to_string());
    PROTECTED.contains(&n.as_str())
}

/// Simple identifier for services, PM2 apps, users etc.
pub fn identifier(kind: &str, s: &str) -> AppResult<()> {
    if s.is_empty() || s.len() > 128 || !s.chars().all(|c| c.is_ascii_alphanumeric() || "._-@:".contains(c)) {
        return Err(AppError::Validation(format!("Geçersiz {kind}: {s}")));
    }
    if s.starts_with('-') {
        return Err(AppError::Validation(format!("Geçersiz {kind}: '-' ile başlayamaz")));
    }
    Ok(())
}

pub fn octal_mode(m: &str) -> AppResult<u32> {
    if m.is_empty() || m.len() > 4 || !m.chars().all(|c| ('0'..='7').contains(&c)) {
        return Err(AppError::Validation(format!("Geçersiz izin kipi: {m}")));
    }
    u32::from_str_radix(m, 8).map_err(|_| AppError::Validation(format!("Geçersiz izin kipi: {m}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes() {
        assert_eq!(normalize_remote("/var//www/./a/../b").unwrap(), "/var/www/b");
        assert_eq!(normalize_remote("/../..").unwrap(), "/");
        assert!(normalize_remote("relative").is_err());
        assert!(remote_path("/a\nb").is_err());
    }

    #[test]
    fn protected() {
        assert!(is_protected_path("/"));
        assert!(is_protected_path("/etc/"));
        assert!(is_protected_path("/var/www/.."));
        assert!(!is_protected_path("/var/www/app"));
    }

    #[test]
    fn identifiers() {
        assert!(identifier("servis", "nginx.service").is_ok());
        assert!(identifier("servis", "a;rm").is_err());
        assert!(identifier("servis", "--help").is_err());
        assert_eq!(octal_mode("755").unwrap(), 0o755);
        assert!(octal_mode("8").is_err());
    }
}
