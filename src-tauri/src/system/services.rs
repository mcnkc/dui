//! systemd service management.

use crate::core::error::{AppError, AppResult};
use crate::security::shell::{cmd, quote};
use crate::security::validate;
use crate::ssh::{ExecOptions, ServerSession};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Service {
    pub name: String,
    pub load: String,
    pub active: String,
    pub sub: String,
    pub description: String,
    pub enabled: Option<String>,
}

pub fn parse_units(units: &str, files: &str) -> Vec<Service> {
    let enabled: HashMap<String, String> = files
        .lines()
        .filter_map(|l| {
            let mut p = l.split_whitespace();
            Some((p.next()?.to_string(), p.next()?.to_string()))
        })
        .collect();
    let mut out: Vec<Service> = units
        .lines()
        .filter_map(|l| {
            let l = l.trim_start_matches(['●', '*', ' ']);
            let mut p = l.split_whitespace();
            let name = p.next()?.to_string();
            if !name.ends_with(".service") {
                return None;
            }
            let load = p.next()?.to_string();
            let active = p.next()?.to_string();
            let sub = p.next()?.to_string();
            let description = p.collect::<Vec<_>>().join(" ");
            Some(Service {
                enabled: enabled.get(&name).cloned(),
                name,
                load,
                active,
                sub,
                description,
            })
        })
        .collect();
    // Include installed-but-not-loaded units (e.g. disabled services).
    for (name, state) in &enabled {
        if !out.iter().any(|s| &s.name == name) && !name.contains('@') {
            out.push(Service {
                name: name.clone(),
                load: "not-loaded".into(),
                active: "inactive".into(),
                sub: "dead".into(),
                description: String::new(),
                enabled: Some(state.clone()),
            });
        }
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

pub async fn list(s: &ServerSession) -> AppResult<Vec<Service>> {
    let units = s
        .exec(
            "systemctl list-units --type=service --all --no-legend --no-pager --plain",
            ExecOptions::timeout(30),
        )
        .await?
        .check()?;
    let files = s
        .exec(
            "systemctl list-unit-files --type=service --no-legend --no-pager",
            ExecOptions::timeout(30),
        )
        .await?;
    Ok(parse_units(&units.stdout, &files.stdout))
}

fn unit(name: &str) -> AppResult<String> {
    validate::identifier("servis", name)?;
    Ok(name.to_string())
}

pub async fn action(s: &ServerSession, name: &str, action: &str) -> AppResult<String> {
    let u = unit(name)?;
    match action {
        "start" | "stop" | "restart" | "reload" | "enable" | "disable" => {}
        _ => {
            return Err(AppError::Validation(format!(
                "bilinmeyen servis işlemi: {action}"
            )))
        }
    }
    if matches!(action, "stop" | "disable")
        && matches!(u.trim_end_matches(".service"), "ssh" | "sshd")
    {
        return Err(AppError::Validation(
            "SSH servisini durdurmak bu bağlantıyı keser; DUI bunu engeller".into(),
        ));
    }
    let out = s
        .exec_privileged(&cmd("systemctl", &[action, &u]), ExecOptions::timeout(120))
        .await?
        .check()?;
    Ok(out.stdout + &out.stderr)
}

pub async fn status(s: &ServerSession, name: &str) -> AppResult<String> {
    let u = unit(name)?;
    Ok(s.exec(
        &format!("systemctl status {} --no-pager -l 2>&1", quote(&u)),
        ExecOptions::timeout(30),
    )
    .await?
    .stdout)
}

pub async fn logs(s: &ServerSession, name: &str, lines: u32) -> AppResult<String> {
    let u = unit(name)?;
    let c = format!(
        "journalctl -u {} -n {} --no-pager -o short-iso 2>&1",
        quote(&u),
        lines.min(5000)
    );
    let out = s.exec(&c, ExecOptions::timeout(60)).await?;
    if out.stdout.contains("No journal files")
        || out.stdout.contains("insufficient permissions")
        || out.stdout.contains("not seeing messages")
    {
        return Ok(s
            .exec_privileged(&c, ExecOptions::timeout(60))
            .await?
            .stdout);
    }
    Ok(out.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses() {
        let units = "nginx.service loaded active running A high performance web server\n● foo.service loaded failed failed Foo\n";
        let files = "nginx.service enabled enabled\nfoo.service disabled enabled\nbar.service disabled enabled\n";
        let s = parse_units(units, files);
        assert_eq!(s.len(), 3);
        let n = s.iter().find(|x| x.name == "nginx.service").unwrap();
        assert_eq!(n.sub, "running");
        assert_eq!(n.enabled.as_deref(), Some("enabled"));
        assert_eq!(
            s.iter().find(|x| x.name == "foo.service").unwrap().active,
            "failed"
        );
    }
}
