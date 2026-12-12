//! Network diagnostics executed on the remote server.

use crate::core::error::{AppError, AppResult};
use crate::security::shell::{cmd, quote};
use crate::security::validate;
use crate::ssh::{ExecOptions, ServerSession};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Socket {
    pub proto: String,
    pub state: String,
    pub local: String,
    pub local_port: u16,
    pub peer: String,
    pub process: Option<String>,
    pub pid: Option<u32>,
}

fn split_addr(a: &str) -> (String, u16) {
    match a.rsplit_once(':') {
        Some((h, p)) => (
            h.trim_matches(['[', ']']).to_string(),
            p.parse().unwrap_or(0),
        ),
        None => (a.to_string(), 0),
    }
}

/// Parse `ss -tunapH` style output.
pub fn parse_ss(out: &str) -> Vec<Socket> {
    out.lines()
        .filter_map(|l| {
            let p: Vec<&str> = l.split_whitespace().collect();
            if p.len() < 5 {
                return None;
            }
            let (local, local_port) = split_addr(p[4]);
            let peer = p.get(5).copied().unwrap_or("").to_string();
            let users = p.get(6).copied().unwrap_or("");
            let process = users.split('"').nth(1).map(str::to_owned);
            let pid = users
                .split("pid=")
                .nth(1)
                .and_then(|r| r.split(',').next())
                .and_then(|n| n.parse().ok());
            Some(Socket {
                proto: p[0].into(),
                state: p[1].into(),
                local,
                local_port,
                peer,
                process,
                pid,
            })
        })
        .collect()
}

pub async fn listening(s: &ServerSession) -> AppResult<Vec<Socket>> {
    let c = "ss -tulpnH 2>/dev/null || ss -tulnH";
    let mut out = s.exec(c, ExecOptions::timeout(20)).await?;
    // process names require root for other users' sockets; try sudo silently.
    if !out.stdout.contains("users:") {
        if let Ok(o) = s
            .exec_privileged("ss -tulpnH", ExecOptions::timeout(20))
            .await
        {
            if o.ok() {
                out = o;
            }
        }
    }
    Ok(parse_ss(&out.stdout))
}

pub async fn connections(s: &ServerSession) -> AppResult<Vec<Socket>> {
    let out = s
        .exec(
            "ss -tunpH state established 2>/dev/null",
            ExecOptions::timeout(20),
        )
        .await?;
    // `state established` drops the state column; re-insert it for the common parser.
    let fixed: String = out
        .stdout
        .lines()
        .map(|l| {
            let mut p: Vec<&str> = l.split_whitespace().collect();
            if !p.is_empty() {
                p.insert(1, "ESTAB");
            }
            p.join(" ")
        })
        .collect::<Vec<_>>()
        .join("\n");
    Ok(parse_ss(&fixed))
}

fn target(host: &str) -> AppResult<()> {
    validate::host(host)?;
    if host.starts_with('-') {
        return Err(AppError::Validation("geçersiz hedef".into()));
    }
    Ok(())
}

pub async fn ping(s: &ServerSession, host: &str, count: u32) -> AppResult<String> {
    target(host)?;
    let out = s
        .exec(
            &cmd(
                "ping",
                &["-c", &count.clamp(1, 20).to_string(), "-W", "2", host],
            ),
            ExecOptions::timeout(60),
        )
        .await?;
    Ok(out.stdout + &out.stderr)
}

pub async fn traceroute(s: &ServerSession, host: &str) -> AppResult<String> {
    target(host)?;
    let h = quote(host);
    let c = format!("if command -v traceroute >/dev/null; then traceroute -m 20 -w 2 {h}; elif command -v tracepath >/dev/null; then tracepath -m 20 {h}; else echo 'traceroute/tracepath kurulu değil'; exit 127; fi 2>&1");
    Ok(
        s.exec(&format!("sh -c {}", quote(&c)), ExecOptions::timeout(120))
            .await?
            .stdout,
    )
}

pub async fn dns(s: &ServerSession, host: &str, record: &str) -> AppResult<String> {
    target(host)?;
    let rt = match record {
        "A" | "AAAA" | "MX" | "TXT" | "NS" | "CNAME" | "SOA" | "PTR" => record,
        _ => return Err(AppError::Validation("geçersiz kayıt türü".into())),
    };
    let h = quote(host);
    let c = format!("if command -v dig >/dev/null; then dig +noall +answer {h} {rt}; elif command -v nslookup >/dev/null; then nslookup -type={rt} {h}; else getent ahosts {h}; fi 2>&1");
    Ok(
        s.exec(&format!("sh -c {}", quote(&c)), ExecOptions::timeout(30))
            .await?
            .stdout,
    )
}

// ---------- UFW ----------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UfwStatus {
    pub installed: bool,
    pub active: bool,
    pub rules: Vec<UfwRule>,
    pub raw: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UfwRule {
    pub number: u32,
    pub to: String,
    pub action: String,
    pub from: String,
    pub v6: bool,
}

pub fn parse_ufw(out: &str) -> (bool, Vec<UfwRule>) {
    let active = out.lines().any(|l| l.trim() == "Status: active");
    let rules = out
        .lines()
        .filter_map(|l| {
            let l = l.trim();
            let rest = l.strip_prefix('[')?;
            let (num, rest) = rest.split_once(']')?;
            let number = num.trim().parse().ok()?;
            let rest = rest.trim();
            // columns are separated by 2+ spaces
            let cols: Vec<&str> = rest
                .split("  ")
                .map(str::trim)
                .filter(|c| !c.is_empty())
                .collect();
            if cols.len() < 3 {
                return None;
            }
            Some(UfwRule {
                number,
                to: cols[0].into(),
                action: cols[1].into(),
                from: cols[2..].join(" "),
                v6: rest.contains("(v6)"),
            })
        })
        .collect();
    (active, rules)
}

pub async fn ufw_status(s: &ServerSession) -> AppResult<UfwStatus> {
    let has = s
        .exec(
            "command -v ufw || ls /usr/sbin/ufw",
            ExecOptions::timeout(10),
        )
        .await?;
    if !has.ok() {
        return Ok(UfwStatus {
            installed: false,
            active: false,
            rules: vec![],
            raw: String::new(),
        });
    }
    let out = s
        .exec_privileged("ufw status numbered", ExecOptions::timeout(20))
        .await?
        .check()?;
    let (active, rules) = parse_ufw(&out.stdout);
    Ok(UfwStatus {
        installed: true,
        active,
        rules,
        raw: out.stdout,
    })
}

pub async fn ufw_set_enabled(s: &ServerSession, enabled: bool) -> AppResult<String> {
    let c = if enabled {
        // Make sure SSH stays reachable before turning the firewall on.
        "ufw allow OpenSSH >/dev/null 2>&1 || ufw allow 22/tcp >/dev/null; ufw --force enable"
    } else {
        "ufw disable"
    };
    Ok(s.exec_privileged(c, ExecOptions::timeout(30))
        .await?
        .check()?
        .stdout)
}

pub async fn ufw_add(
    s: &ServerSession,
    action: &str,
    port: &str,
    proto: Option<&str>,
    from: Option<&str>,
) -> AppResult<String> {
    let action = match action {
        "allow" | "deny" | "reject" | "limit" => action,
        _ => return Err(AppError::Validation("geçersiz eylem".into())),
    };
    if (port.is_empty() || !port.chars().all(|c| c.is_ascii_digit() || c == ':'))
        && (!port.chars().all(|c| c.is_ascii_alphanumeric() || c == ' ') || port.is_empty())
    {
        return Err(AppError::Validation("geçersiz port/uygulama".into()));
    }
    let proto = match proto {
        Some("tcp") => Some("tcp"),
        Some("udp") => Some("udp"),
        None | Some("") | Some("any") => None,
        _ => return Err(AppError::Validation("geçersiz protokol".into())),
    };
    let mut a: Vec<String> = vec![action.into()];
    if let Some(f) = from.filter(|f| !f.is_empty() && *f != "any") {
        if !f
            .chars()
            .all(|c| c.is_ascii_hexdigit() || ".:/".contains(c))
        {
            return Err(AppError::Validation("geçersiz kaynak adresi".into()));
        }
        a.extend([
            "from".into(),
            f.into(),
            "to".into(),
            "any".into(),
            "port".into(),
            port.into(),
        ]);
        if let Some(p) = proto {
            a.extend(["proto".into(), p.into()]);
        }
    } else {
        a.push(match proto {
            Some(p) => format!("{port}/{p}"),
            None => port.into(),
        });
    }
    Ok(s.exec_privileged(&cmd("ufw", &a), ExecOptions::timeout(30))
        .await?
        .check()?
        .stdout)
}

pub async fn ufw_delete(s: &ServerSession, number: u32) -> AppResult<String> {
    Ok(s.exec_privileged(
        &format!("ufw --force delete {number}"),
        ExecOptions::timeout(30),
    )
    .await?
    .check()?
    .stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ss() {
        let out = "tcp LISTEN 0 511 0.0.0.0:80 0.0.0.0:* users:((\"nginx\",pid=812,fd=6))\nudp UNCONN 0 0 [::]:53 [::]:*\n";
        let s = parse_ss(out);
        assert_eq!(s.len(), 2);
        assert_eq!(s[0].local_port, 80);
        assert_eq!(s[0].process.as_deref(), Some("nginx"));
        assert_eq!(s[0].pid, Some(812));
        assert_eq!(s[1].local, "::");
    }

    #[test]
    fn parses_ufw() {
        let out = "Status: active\n\n     To                         Action      From\n     --                         ------      ----\n[ 1] 22/tcp                     ALLOW IN    Anywhere\n[ 2] 80/tcp (v6)                ALLOW IN    Anywhere (v6)\n";
        let (active, rules) = parse_ufw(out);
        assert!(active);
        assert_eq!(rules.len(), 2);
        assert_eq!(rules[0].to, "22/tcp");
        assert_eq!(rules[0].action, "ALLOW IN");
        assert!(rules[1].v6);
    }
}
