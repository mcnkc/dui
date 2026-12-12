//! PM2 process manager integration through the pm2 CLI over SSH (no remote agent).

use crate::core::error::{AppError, AppResult};
use crate::security::shell::{cmd, quote};
use crate::security::validate;
use crate::ssh::session::login_shell;
use crate::ssh::{ExecOptions, ServerSession};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pm2App {
    pub pm_id: i64,
    pub name: String,
    pub pid: Option<i64>,
    pub status: String,
    pub cpu: f64,
    pub memory: u64,
    pub uptime_since: Option<i64>,
    pub restarts: i64,
    pub unstable_restarts: i64,
    pub exec_mode: String,
    pub instances: Option<i64>,
    pub script: Option<String>,
    pub cwd: Option<String>,
    pub interpreter: Option<String>,
    pub node_version: Option<String>,
    pub out_log: Option<String>,
    pub err_log: Option<String>,
    pub watch: bool,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pm2Status {
    pub installed: bool,
    pub version: Option<String>,
    pub apps: Vec<Pm2App>,
}

async fn run(s: &ServerSession, c: &str, timeout: u64) -> AppResult<crate::ssh::ExecOutput> {
    s.exec(&login_shell(c), ExecOptions::timeout(timeout)).await
}

pub fn parse_jlist(json: &str) -> AppResult<Vec<Pm2App>> {
    // pm2 may print warnings before the JSON array; locate the array start.
    let start = json
        .find('[')
        .ok_or_else(|| AppError::Internal("pm2 jlist çıktısı çözümlenemedi".into()))?;
    let arr: Vec<Value> = serde_json::from_str(json[start..].trim())?;
    let s = |v: &Value| v.as_str().map(str::to_owned);
    Ok(arr
        .iter()
        .map(|a| {
            let env = &a["pm2_env"];
            Pm2App {
                pm_id: a["pm_id"].as_i64().unwrap_or(-1),
                name: a["name"].as_str().unwrap_or("?").to_string(),
                pid: a["pid"].as_i64().filter(|p| *p > 0),
                status: env["status"].as_str().unwrap_or("unknown").to_string(),
                cpu: a["monit"]["cpu"].as_f64().unwrap_or(0.0),
                memory: a["monit"]["memory"].as_u64().unwrap_or(0),
                uptime_since: env["pm_uptime"].as_i64(),
                restarts: env["restart_time"].as_i64().unwrap_or(0),
                unstable_restarts: env["unstable_restarts"].as_i64().unwrap_or(0),
                exec_mode: env["exec_mode"]
                    .as_str()
                    .unwrap_or("fork_mode")
                    .replace("_mode", ""),
                instances: env["instances"].as_i64(),
                script: s(&env["pm_exec_path"]),
                cwd: s(&env["pm_cwd"]),
                interpreter: s(&env["exec_interpreter"]),
                node_version: s(&env["node_version"]),
                out_log: s(&env["pm_out_log_path"]),
                err_log: s(&env["pm_err_log_path"]),
                watch: env["watch"].as_bool().unwrap_or(false),
                version: s(&env["version"]),
            }
        })
        .collect())
}

pub async fn status(s: &ServerSession) -> AppResult<Pm2Status> {
    let v = run(s, "pm2 --version", 30).await?;
    if !v.ok() {
        return Ok(Pm2Status {
            installed: false,
            version: None,
            apps: vec![],
        });
    }
    let version = v.stdout.lines().last().map(|l| l.trim().to_string());
    let out = run(s, "pm2 jlist", 30).await?.check()?;
    Ok(Pm2Status {
        installed: true,
        version,
        apps: parse_jlist(&out.stdout)?,
    })
}

fn target(t: &str) -> AppResult<String> {
    if t == "all" || t.parse::<u32>().is_ok() {
        return Ok(t.to_string());
    }
    validate::identifier("PM2 uygulaması", t)?;
    Ok(t.to_string())
}

pub async fn action(s: &ServerSession, name: &str, action: &str) -> AppResult<String> {
    let t = target(name)?;
    let c = match action {
        "start" | "stop" | "restart" | "delete" | "reset" | "flush" => cmd("pm2", &[action, &t]),
        "reload" => cmd("pm2", &["reload", &t, "--update-env"]),
        _ => {
            return Err(AppError::Validation(format!(
                "bilinmeyen PM2 işlemi: {action}"
            )))
        }
    };
    Ok(run(s, &c, 120).await?.check()?.stdout)
}

pub async fn scale(s: &ServerSession, name: &str, instances: u32) -> AppResult<String> {
    let t = target(name)?;
    if instances == 0 || instances > 256 {
        return Err(AppError::Validation("örnek sayısı 1-256 olmalı".into()));
    }
    Ok(
        run(s, &cmd("pm2", &["scale", &t, &instances.to_string()]), 120)
            .await?
            .check()?
            .stdout,
    )
}

pub async fn logs(s: &ServerSession, name: &str, lines: u32, kind: &str) -> AppResult<String> {
    let t = target(name)?;
    let mut args = vec![
        "logs".to_string(),
        t,
        "--nostream".into(),
        "--raw".into(),
        "--lines".into(),
        lines.min(5000).to_string(),
    ];
    match kind {
        "out" => args.push("--out".into()),
        "err" => args.push("--err".into()),
        _ => {}
    }
    Ok(run(s, &cmd("pm2", &args), 60).await?.stdout)
}

pub async fn env(s: &ServerSession, pm_id: i64) -> AppResult<BTreeMap<String, String>> {
    let out = run(s, "pm2 jlist", 30).await?.check()?;
    let start = out.stdout.find('[').unwrap_or(0);
    let arr: Vec<Value> = serde_json::from_str(out.stdout[start..].trim())?;
    let app = arr
        .iter()
        .find(|a| a["pm_id"].as_i64() == Some(pm_id))
        .ok_or(AppError::NotFound("PM2 uygulaması".into()))?;
    let mut map = BTreeMap::new();
    if let Some(obj) = app["pm2_env"]["env"].as_object() {
        for (k, v) in obj {
            let val = match v {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            map.insert(k.clone(), val);
        }
    }
    Ok(map)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewApp {
    pub name: String,
    pub script: String,
    pub cwd: Option<String>,
    pub args: Option<String>,
    pub interpreter: Option<String>,
    pub instances: Option<u32>,
    #[serde(default)]
    pub cluster: bool,
    #[serde(default)]
    pub watch: bool,
    pub max_memory: Option<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
}

pub fn build_start(app: &NewApp) -> AppResult<String> {
    validate::identifier("uygulama adı", &app.name)?;
    if app.script.trim().is_empty() || app.script.contains('\n') {
        return Err(AppError::Validation("betik gerekli".into()));
    }
    let mut a: Vec<String> = vec![
        "start".into(),
        app.script.clone(),
        "--name".into(),
        app.name.clone(),
    ];
    if let Some(cwd) = app.cwd.as_deref().filter(|c| !c.is_empty()) {
        validate::remote_path(cwd)?;
        a.extend(["--cwd".into(), cwd.into()]);
    }
    if let Some(i) = app.interpreter.as_deref().filter(|c| !c.is_empty()) {
        validate::identifier("yorumlayıcı", i)?;
        a.extend(["--interpreter".into(), i.into()]);
    }
    if app.cluster || app.instances.is_some() {
        a.extend([
            "-i".into(),
            app.instances
                .map(|n| n.to_string())
                .unwrap_or_else(|| "max".into()),
        ]);
    }
    if app.watch {
        a.push("--watch".into());
    }
    if let Some(m) = app.max_memory.as_deref().filter(|c| !c.is_empty()) {
        if !m.chars().all(|c| c.is_ascii_alphanumeric()) {
            return Err(AppError::Validation("geçersiz bellek sınırı".into()));
        }
        a.extend(["--max-memory-restart".into(), m.into()]);
    }
    let mut line = String::new();
    for (k, v) in &app.env {
        if !k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') || k.is_empty() {
            return Err(AppError::Validation(format!(
                "geçersiz ortam değişkeni adı: {k}"
            )));
        }
        line.push_str(&format!("{k}={} ", quote(v)));
    }
    line.push_str(&cmd("pm2", &a));
    if let Some(args) = app.args.as_deref().filter(|c| !c.trim().is_empty()) {
        line.push_str(" -- ");
        line.push_str(
            &args
                .split_whitespace()
                .map(quote)
                .collect::<Vec<_>>()
                .join(" "),
        );
    }
    Ok(line)
}

pub async fn create(s: &ServerSession, app: &NewApp) -> AppResult<String> {
    let line = build_start(app)?;
    Ok(run(s, &line, 120).await?.check()?.stdout)
}

pub async fn start_ecosystem(s: &ServerSession, path: &str) -> AppResult<String> {
    validate::remote_path(path)?;
    let dir = crate::sftp::parent(path);
    Ok(run(
        s,
        &format!("cd {} && {}", quote(&dir), cmd("pm2", &["start", path])),
        180,
    )
    .await?
    .check()?
    .stdout)
}

pub async fn global(s: &ServerSession, op: &str) -> AppResult<String> {
    match op {
        "save" | "resurrect" | "update" => {
            Ok(run(s, &cmd("pm2", &[op]), 120).await?.check()?.stdout)
        }
        "startup" => {
            // `pm2 startup` prints the privileged command to run; execute it through sudo.
            let out = run(s, "pm2 startup systemd", 60).await?;
            let line = out
                .stdout
                .lines()
                .find(|l| l.trim_start().starts_with("sudo ") && l.contains("pm2"))
                .map(|l| l.trim().trim_start_matches("sudo ").to_string());
            match line {
                Some(l) => Ok(s
                    .exec_privileged(&l, ExecOptions::timeout(120))
                    .await?
                    .check()?
                    .stdout),
                None => Ok(out.stdout),
            }
        }
        "unstartup" => Ok(s
            .exec_privileged(
                &login_shell("pm2 unstartup systemd"),
                ExecOptions::timeout(120),
            )
            .await?
            .check()?
            .stdout),
        _ => Err(AppError::Validation(format!("bilinmeyen PM2 işlemi: {op}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_jlist_with_noise() {
        let json = r#">>>> In-memory PM2 is out-of-date
[{"pm_id":0,"name":"api","pid":123,"monit":{"cpu":1.5,"memory":1048576},"pm2_env":{"status":"online","restart_time":2,"exec_mode":"cluster_mode","pm_uptime":1700000000000}}]"#;
        let apps = parse_jlist(json).unwrap();
        assert_eq!(apps.len(), 1);
        assert_eq!(apps[0].name, "api");
        assert_eq!(apps[0].exec_mode, "cluster");
        assert_eq!(apps[0].memory, 1048576);
    }

    #[test]
    fn builds_start_command_safely() {
        let mut env = BTreeMap::new();
        env.insert("PORT".into(), "3000".into());
        let app = NewApp {
            name: "api".into(),
            script: "dist/main.js".into(),
            cwd: Some("/srv/api".into()),
            args: Some("--port 3000".into()),
            interpreter: None,
            instances: Some(2),
            cluster: true,
            watch: false,
            max_memory: Some("300M".into()),
            env,
        };
        let line = build_start(&app).unwrap();
        assert!(line.starts_with("PORT=3000 pm2 start dist/main.js --name api --cwd /srv/api -i 2"));
        assert!(line.ends_with("-- --port 3000"));
        let bad = NewApp {
            name: "a;b".into(),
            ..app
        };
        assert!(build_start(&bad).is_err());
    }
}
