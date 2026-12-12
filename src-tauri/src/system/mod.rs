//! Linux system administration: info, systemd, cron, users, disks, packages.

pub mod packages;
pub mod services;
pub mod users;

use crate::core::error::{AppError, AppResult};
use crate::security::shell::quote;
use crate::security::validate;
use crate::ssh::{ExecOptions, ServerSession};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub hostname: String,
    pub distro_id: String,
    pub distro_like: String,
    pub distro_name: String,
    pub distro_version: String,
    pub kernel: String,
    pub arch: String,
    pub uptime_secs: u64,
    pub cpu_model: String,
    pub cpu_cores: u32,
    pub mem_total: u64,
    pub swap_total: u64,
    pub timezone: String,
    pub package_manager: Option<String>,
    pub has_systemd: bool,
    pub username: String,
    pub is_root: bool,
}

const INFO_SCRIPT: &str = r#"
echo "@@host"; hostname 2>/dev/null || cat /etc/hostname
echo "@@os"; cat /etc/os-release 2>/dev/null
echo "@@kernel"; uname -r; uname -m
echo "@@uptime"; cut -d. -f1 /proc/uptime
echo "@@cpu"; grep -m1 'model name' /proc/cpuinfo | cut -d: -f2; nproc
echo "@@mem"; grep -E '^(MemTotal|SwapTotal):' /proc/meminfo
echo "@@tz"; (timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null || date +%Z)
echo "@@pm"; for p in apt-get dnf yum pacman zypper apk; do command -v $p >/dev/null 2>&1 && echo $p && break; done
echo "@@systemd"; [ -d /run/systemd/system ] && echo yes || echo no
echo "@@user"; id -un; id -u
"#;

pub fn sections(out: &str) -> HashMap<String, Vec<String>> {
    let mut map: HashMap<String, Vec<String>> = HashMap::new();
    let mut cur = String::new();
    for line in out.lines() {
        if let Some(name) = line.strip_prefix("@@") {
            cur = name.trim().to_string();
            map.entry(cur.clone()).or_default();
        } else if !cur.is_empty() {
            map.entry(cur.clone()).or_default().push(line.to_string());
        }
    }
    map
}

pub fn parse_info(out: &str) -> SystemInfo {
    let s = sections(out);
    let get = |k: &str| s.get(k).cloned().unwrap_or_default();
    let mut info = SystemInfo {
        hostname: get("host")
            .first()
            .cloned()
            .unwrap_or_default()
            .trim()
            .into(),
        ..Default::default()
    };
    for l in get("os") {
        if let Some((k, v)) = l.split_once('=') {
            let v = v.trim_matches('"').to_string();
            match k {
                "ID" => info.distro_id = v,
                "ID_LIKE" => info.distro_like = v,
                "PRETTY_NAME" => info.distro_name = v,
                "VERSION_ID" => info.distro_version = v,
                _ => {}
            }
        }
    }
    let k = get("kernel");
    info.kernel = k.first().cloned().unwrap_or_default();
    info.arch = k.get(1).cloned().unwrap_or_default();
    info.uptime_secs = get("uptime")
        .first()
        .and_then(|v| v.trim().parse().ok())
        .unwrap_or(0);
    let cpu = get("cpu");
    if cpu.len() >= 2 {
        info.cpu_model = cpu[0].trim().into();
        info.cpu_cores = cpu[1].trim().parse().unwrap_or(0);
    } else if let Some(n) = cpu.first() {
        info.cpu_cores = n.trim().parse().unwrap_or(0);
    }
    for l in get("mem") {
        let kb = l
            .split_whitespace()
            .nth(1)
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0)
            * 1024;
        if l.starts_with("MemTotal") {
            info.mem_total = kb;
        } else {
            info.swap_total = kb;
        }
    }
    info.timezone = get("tz").first().cloned().unwrap_or_default().trim().into();
    info.package_manager = get("pm")
        .first()
        .map(|p| p.trim().replace("apt-get", "apt"))
        .filter(|p| !p.is_empty());
    info.has_systemd = get("systemd")
        .first()
        .map(|v| v.trim() == "yes")
        .unwrap_or(false);
    let u = get("user");
    info.username = u.first().cloned().unwrap_or_default();
    info.is_root = u.get(1).map(|v| v.trim() == "0").unwrap_or(false);
    info
}

pub async fn info(s: &ServerSession) -> AppResult<SystemInfo> {
    let out = s
        .exec(
            &format!("sh -c {}", quote(INFO_SCRIPT)),
            ExecOptions::timeout(30),
        )
        .await?;
    Ok(parse_info(&out.stdout))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskUsage {
    pub filesystem: String,
    pub fs_type: String,
    pub size: u64,
    pub used: u64,
    pub avail: u64,
    pub mount: String,
}

pub fn parse_df(out: &str) -> Vec<DiskUsage> {
    out.lines()
        .skip(1)
        .filter_map(|l| {
            let p: Vec<&str> = l.split_whitespace().collect();
            if p.len() < 7 {
                return None;
            }
            Some(DiskUsage {
                filesystem: p[0].into(),
                fs_type: p[1].into(),
                size: p[2].parse().ok()?,
                used: p[3].parse().ok()?,
                avail: p[4].parse().ok()?,
                mount: p[6..].join(" "),
            })
        })
        .filter(|d| {
            !matches!(
                d.fs_type.as_str(),
                "tmpfs" | "devtmpfs" | "squashfs" | "overlay" | "efivarfs"
            )
        })
        .collect()
}

pub async fn disks(s: &ServerSession) -> AppResult<(Vec<DiskUsage>, serde_json::Value)> {
    let df = s.exec("df -B1 -T -P", ExecOptions::timeout(30)).await?;
    let lsblk = s
        .exec(
            "lsblk -J -b -o NAME,SIZE,TYPE,MOUNTPOINT,FSTYPE,MODEL 2>/dev/null",
            ExecOptions::timeout(30),
        )
        .await?;
    let blk = serde_json::from_str(&lsblk.stdout).unwrap_or(serde_json::Value::Null);
    Ok((parse_df(&df.stdout), blk))
}

pub async fn meminfo(s: &ServerSession) -> AppResult<HashMap<String, u64>> {
    let out = s
        .exec("cat /proc/meminfo", ExecOptions::timeout(15))
        .await?
        .check()?;
    Ok(out
        .stdout
        .lines()
        .filter_map(|l| {
            let (k, v) = l.split_once(':')?;
            let n: u64 = v.split_whitespace().next()?.parse().ok()?;
            Some((k.to_string(), n * 1024))
        })
        .collect())
}

pub async fn set_hostname(s: &ServerSession, name: &str) -> AppResult<()> {
    if name.is_empty()
        || name.len() > 63
        || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        || name.starts_with('-')
    {
        return Err(AppError::Validation("geçersiz ana makine adı".into()));
    }
    s.exec_privileged(
        &format!("hostnamectl set-hostname {}", quote(name)),
        ExecOptions::timeout(30),
    )
    .await?
    .check()?;
    Ok(())
}

pub async fn set_timezone(s: &ServerSession, tz: &str) -> AppResult<()> {
    if tz.is_empty()
        || !tz
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "/_-+".contains(c))
    {
        return Err(AppError::Validation("geçersiz saat dilimi".into()));
    }
    s.exec_privileged(
        &format!("timedatectl set-timezone {}", quote(tz)),
        ExecOptions::timeout(30),
    )
    .await?
    .check()?;
    Ok(())
}

pub async fn timezones(s: &ServerSession) -> AppResult<Vec<String>> {
    let out = s
        .exec(
            "timedatectl list-timezones 2>/dev/null",
            ExecOptions::timeout(30),
        )
        .await?;
    Ok(out.stdout.lines().map(str::to_owned).collect())
}

// ---------- cron ----------

pub async fn crontab_get(s: &ServerSession, user: Option<&str>) -> AppResult<String> {
    let c = match user {
        Some(u) => {
            validate::identifier("kullanıcı", u)?;
            let out = s
                .exec_privileged(
                    &format!("crontab -l -u {}", quote(u)),
                    ExecOptions::timeout(20),
                )
                .await?;
            return Ok(if out.ok() { out.stdout } else { String::new() });
        }
        None => "crontab -l",
    };
    let out = s.exec(c, ExecOptions::timeout(20)).await?;
    // "no crontab for user" exits 1: treat as empty.
    Ok(if out.ok() { out.stdout } else { String::new() })
}

/// Validate each non-comment crontab line has a schedule + command.
pub fn validate_crontab(text: &str) -> AppResult<()> {
    for (i, line) in text.lines().enumerate() {
        let l = line.trim();
        if l.is_empty() || l.starts_with('#') {
            continue;
        }
        if l.contains('=') && !l.starts_with('@') && l.split_whitespace().count() == 1 {
            continue; // env assignment e.g. MAILTO=x
        }
        let fields: Vec<&str> = l.split_whitespace().collect();
        let ok = if l.starts_with('@') {
            fields.len() >= 2
        } else {
            fields.len() >= 6
        };
        if !ok {
            return Err(AppError::Validation(format!(
                "{}. satır geçersiz cron girdisi",
                i + 1
            )));
        }
    }
    Ok(())
}

pub async fn crontab_set(s: &ServerSession, user: Option<&str>, text: &str) -> AppResult<()> {
    validate_crontab(text)?;
    let mut body = text.to_string();
    if !body.ends_with('\n') {
        body.push('\n');
    }
    let opts = ExecOptions {
        stdin: Some(body.into_bytes()),
        ..ExecOptions::timeout(20)
    };
    match user {
        Some(u) => {
            validate::identifier("kullanıcı", u)?;
            // privileged path cannot share stdin with sudo -S, so stage through a temp file
            let tmp = format!("/tmp/.dui-cron-{}", &crate::models::new_id()[..8]);
            s.exec(&format!("umask 077; cat > {}", quote(&tmp)), opts)
                .await?
                .check()?;
            let res = s
                .exec_privileged(
                    &format!("crontab -u {} {}", quote(u), quote(&tmp)),
                    ExecOptions::timeout(20),
                )
                .await;
            let _ = s
                .exec(&format!("rm -f {}", quote(&tmp)), ExecOptions::timeout(10))
                .await;
            res?.check()?;
        }
        None => {
            s.exec("crontab -", opts).await?.check()?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_system_info() {
        let out = "@@host\nweb01\n@@os\nID=ubuntu\nPRETTY_NAME=\"Ubuntu 24.04 LTS\"\nVERSION_ID=\"24.04\"\n@@kernel\n6.8.0\nx86_64\n@@uptime\n3600\n@@cpu\n Intel Xeon\n4\n@@mem\nMemTotal:       8000000 kB\nSwapTotal:      1000 kB\n@@tz\nEurope/Istanbul\n@@pm\napt-get\n@@systemd\nyes\n@@user\ndeploy\n1000\n";
        let i = parse_info(out);
        assert_eq!(i.hostname, "web01");
        assert_eq!(i.distro_id, "ubuntu");
        assert_eq!(i.distro_name, "Ubuntu 24.04 LTS");
        assert_eq!(i.cpu_cores, 4);
        assert_eq!(i.mem_total, 8000000 * 1024);
        assert_eq!(i.package_manager.as_deref(), Some("apt"));
        assert!(i.has_systemd);
        assert!(!i.is_root);
    }

    #[test]
    fn crontab_validation() {
        assert!(
            validate_crontab("# c\nMAILTO=a\n*/5 * * * * /usr/bin/x\n@reboot /bin/y\n").is_ok()
        );
        assert!(validate_crontab("* * * /bin/x").is_err());
    }

    #[test]
    fn parses_df() {
        let out = "Filesystem Type 1-blocks Used Available Capacity Mounted on\n/dev/sda1 ext4 100 40 60 40% /\ntmpfs tmpfs 10 0 10 0% /run\n";
        let d = parse_df(out);
        assert_eq!(d.len(), 1);
        assert_eq!(d[0].mount, "/");
    }
}
