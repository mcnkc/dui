//! Package management for apt / dnf / yum / pacman / zypper / apk. Only operations
//! supported by the detected manager are exposed.

use crate::core::error::{AppError, AppResult};
use crate::security::shell::quote;
use crate::ssh::{ExecOptions, ServerSession};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageUpdate {
    pub name: String,
    pub current: Option<String>,
    pub available: String,
}

fn valid_pkg(name: &str) -> AppResult<()> {
    if name.is_empty()
        || name.len() > 128
        || name.starts_with('-')
        || !name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._+-:@".contains(c))
    {
        return Err(AppError::Validation(format!("geçersiz paket adı: {name}")));
    }
    Ok(())
}

fn manager(pm: &str) -> AppResult<&'static str> {
    Ok(match pm {
        "apt" => "apt",
        "dnf" => "dnf",
        "yum" => "yum",
        "pacman" => "pacman",
        "zypper" => "zypper",
        "apk" => "apk",
        _ => return Err(AppError::Unsupported(format!("paket yöneticisi: {pm}"))),
    })
}

pub fn parse_updates(pm: &str, out: &str) -> Vec<PackageUpdate> {
    match pm {
        "apt" => out
            .lines()
            .filter(|l| l.contains("[upgradable from:"))
            .filter_map(|l| {
                let name = l.split('/').next()?.to_string();
                let available = l.split_whitespace().nth(1)?.to_string();
                let current = l
                    .split("upgradable from: ")
                    .nth(1)
                    .map(|v| v.trim_end_matches(']').to_string());
                Some(PackageUpdate {
                    name,
                    current,
                    available,
                })
            })
            .collect(),
        "dnf" | "yum" => out
            .lines()
            .filter_map(|l| {
                let p: Vec<&str> = l.split_whitespace().collect();
                if p.len() != 3 || !p[0].contains('.') {
                    return None;
                }
                Some(PackageUpdate {
                    name: p[0].rsplit_once('.').map(|x| x.0).unwrap_or(p[0]).into(),
                    current: None,
                    available: p[1].into(),
                })
            })
            .collect(),
        "pacman" => out
            .lines()
            .filter_map(|l| {
                let p: Vec<&str> = l.split_whitespace().collect();
                if p.len() < 4 {
                    return None;
                }
                Some(PackageUpdate {
                    name: p[0].into(),
                    current: Some(p[1].into()),
                    available: p[3].into(),
                })
            })
            .collect(),
        _ => out
            .lines()
            .filter(|l| !l.trim().is_empty())
            .map(|l| PackageUpdate {
                name: l.trim().into(),
                current: None,
                available: String::new(),
            })
            .collect(),
    }
}

pub async fn check_updates(s: &ServerSession, pm: &str) -> AppResult<Vec<PackageUpdate>> {
    let pm = manager(pm)?;
    let out = match pm {
        "apt" => {
            // refreshing the index needs root; listing does not.
            let _ = s.exec_privileged("apt-get update -qq", ExecOptions::timeout(300)).await;
            s.exec("apt list --upgradable 2>/dev/null", ExecOptions::timeout(120)).await?
        }
        "dnf" | "yum" => s.exec(&format!("{pm} -q check-update 2>/dev/null; true"), ExecOptions::timeout(300)).await?,
        "pacman" => s.exec("(checkupdates 2>/dev/null || pacman -Qu 2>/dev/null); true", ExecOptions::timeout(300)).await?,
        "zypper" => s.exec("zypper -q list-updates 2>/dev/null | awk -F'|' 'NR>2{gsub(/ /,\"\",$3); print $3}'", ExecOptions::timeout(300)).await?,
        "apk" => s.exec("apk version -l '<' 2>/dev/null | tail -n +2 | awk '{print $1}'", ExecOptions::timeout(300)).await?,
        _ => unreachable!(),
    };
    Ok(parse_updates(pm, &out.stdout))
}

pub async fn operate(
    s: &ServerSession,
    pm: &str,
    op: &str,
    packages: &[String],
) -> AppResult<String> {
    let pm = manager(pm)?;
    for p in packages {
        valid_pkg(p)?;
    }
    let names = packages
        .iter()
        .map(|p| quote(p))
        .collect::<Vec<_>>()
        .join(" ");
    if op != "upgrade-all" && packages.is_empty() {
        return Err(AppError::Validation("paket seçilmedi".into()));
    }
    let script = match (pm, op) {
        ("apt", "install") => format!("DEBIAN_FRONTEND=noninteractive apt-get install -y {names}"),
        ("apt", "remove") => format!("DEBIAN_FRONTEND=noninteractive apt-get remove -y {names}"),
        ("apt", "upgrade") => {
            format!("DEBIAN_FRONTEND=noninteractive apt-get install -y --only-upgrade {names}")
        }
        ("apt", "upgrade-all") => "DEBIAN_FRONTEND=noninteractive apt-get upgrade -y".into(),
        ("dnf" | "yum", "install") => format!("{pm} install -y {names}"),
        ("dnf" | "yum", "remove") => format!("{pm} remove -y {names}"),
        ("dnf" | "yum", "upgrade") => format!("{pm} upgrade -y {names}"),
        ("dnf" | "yum", "upgrade-all") => format!("{pm} upgrade -y"),
        ("pacman", "install") => format!("pacman -S --noconfirm --needed {names}"),
        ("pacman", "remove") => format!("pacman -R --noconfirm {names}"),
        ("pacman", "upgrade") => format!("pacman -S --noconfirm {names}"),
        ("pacman", "upgrade-all") => "pacman -Syu --noconfirm".into(),
        ("zypper", "install") => format!("zypper -n install {names}"),
        ("zypper", "remove") => format!("zypper -n remove {names}"),
        ("zypper", "upgrade") => format!("zypper -n update {names}"),
        ("zypper", "upgrade-all") => "zypper -n update".into(),
        ("apk", "install") => format!("apk add {names}"),
        ("apk", "remove") => format!("apk del {names}"),
        ("apk", "upgrade") => format!("apk upgrade {names}"),
        ("apk", "upgrade-all") => "apk upgrade".into(),
        _ => {
            return Err(AppError::Validation(format!(
                "bilinmeyen paket işlemi: {op}"
            )))
        }
    };
    let out = s
        .exec_privileged(&script, ExecOptions::timeout(1800))
        .await?
        .check()?;
    Ok(out
        .stdout
        .chars()
        .rev()
        .take(8000)
        .collect::<String>()
        .chars()
        .rev()
        .collect())
}

pub async fn search(s: &ServerSession, pm: &str, query: &str) -> AppResult<String> {
    let pm = manager(pm)?;
    valid_pkg(query)?;
    let q = quote(query);
    let c = match pm {
        "apt" => format!("apt-cache search --names-only {q} | head -n 50"),
        "dnf" | "yum" => format!("{pm} -q search {q} 2>/dev/null | head -n 50"),
        "pacman" => format!("pacman -Ss {q} | head -n 100"),
        "zypper" => format!("zypper -q search {q} | head -n 60"),
        "apk" => format!("apk search {q} | head -n 50"),
        _ => unreachable!(),
    };
    Ok(s.exec(&c, ExecOptions::timeout(120)).await?.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn apt_updates() {
        let out = "Listing...\nnginx/noble-updates 1.24.0-2ubuntu7.1 amd64 [upgradable from: 1.24.0-2ubuntu7]\n";
        let u = parse_updates("apt", out);
        assert_eq!(u.len(), 1);
        assert_eq!(u[0].name, "nginx");
        assert_eq!(u[0].available, "1.24.0-2ubuntu7.1");
        assert_eq!(u[0].current.as_deref(), Some("1.24.0-2ubuntu7"));
    }

    #[test]
    fn pkg_names() {
        assert!(valid_pkg("libssl3").is_ok());
        assert!(valid_pkg("g++").is_ok());
        assert!(valid_pkg("a;rm").is_err());
        assert!(valid_pkg("-y").is_err());
    }
}
