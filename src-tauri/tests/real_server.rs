//! Read-only smoke test against a real Linux server. Ignored by default; run with:
//!
//! ```text
//! DUI_REAL_HOST=1.2.3.4 DUI_REAL_USER=root DUI_REAL_KEY=~/.ssh/id_rsa \
//!   cargo test --test real_server -- --ignored --nocapture
//! ```
//!
//! Nothing on the server is modified: only listing, reading and status queries run.
//! The host key is trusted in an in-memory DB after the unknown-key error is observed,
//! and its fingerprint is printed so it can be compared with `ssh-keygen -lF <host>`.

use base64::Engine as _;
use dui_lib::core::error::AppError;
use dui_lib::core::events::{NoopEmitter, SharedEmitter};
use dui_lib::database::repo::{hosts, servers};
use dui_lib::database::Db;
use dui_lib::models::{AuthType, ServerInput};
use dui_lib::monitoring::{self, logs};
use dui_lib::network::tools;
use dui_lib::ssh::ConnectionManager;
use dui_lib::{pm2, sftp, system};
use russh::ChannelMsg;
use std::sync::Arc;
use std::time::Duration;

fn env(k: &str) -> Option<String> {
    std::env::var(k).ok().filter(|v| !v.is_empty())
}

fn short<T: std::fmt::Debug>(v: &T) -> String {
    let s = format!("{v:?}");
    if s.len() > 300 {
        format!(
            "{}…",
            &s[..s.char_indices().nth(300).map(|(i, _)| i).unwrap_or(s.len())]
        )
    } else {
        s
    }
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real server: set DUI_REAL_HOST"]
async fn real_server_read_only() {
    let host = env("DUI_REAL_HOST").expect("DUI_REAL_HOST");
    let user = env("DUI_REAL_USER").unwrap_or_else(|| "root".into());
    // Unset: key path left empty, so the default ~/.ssh identities are tried.
    let key = env("DUI_REAL_KEY");

    let db = Arc::new(Db::open_in_memory().unwrap());
    let emitter: SharedEmitter = Arc::new(NoopEmitter);
    let mgr = ConnectionManager::new(db.clone(), emitter);
    let input = ServerInput {
        name: "real".into(),
        host: host.clone(),
        port: 22,
        username: user,
        auth_type: AuthType::Key,
        key_path: key,
        group_name: None,
        tags: vec![],
        favorite: false,
        environment: None,
        ai_mode: None,
        auto_reconnect: Some(false),
        secret: None,
    };
    let id = db.with(|c| servers::insert(c, &input)).unwrap();
    let profile = db.with(|c| servers::get(c, &id)).unwrap();

    let mut failures: Vec<String> = Vec::new();
    macro_rules! check {
        ($name:expr, $fut:expr) => {{
            match tokio::time::timeout(Duration::from_secs(60), $fut).await {
                Ok(Ok(v)) => {
                    println!("OK   {:<22} {}", $name, short(&v));
                    Some(v)
                }
                Ok(Err(e)) => {
                    println!("FAIL {:<22} {e:?}", $name);
                    failures.push(format!("{}: {e}", $name));
                    None
                }
                Err(_) => {
                    println!("FAIL {:<22} timeout", $name);
                    failures.push(format!("{}: timeout", $name));
                    None
                }
            }
        }};
    }

    // 1. Host key: unknown first, never silently accepted.
    let info = match mgr.test(&profile, None).await {
        Err(AppError::HostKeyUnknown(i)) => i,
        other => panic!("expected HostKeyUnknown, got {other:?}"),
    };
    println!("host key {} {}", info.key_type, info.fingerprint);
    db.with(|c| {
        hosts::trust(
            c,
            &info.host,
            info.port,
            &info.key_type,
            &info.fingerprint,
            &info.public_key,
        )
    })
    .unwrap();

    // 2. Connect through the manager (the same path the UI uses).
    let st = mgr.connect(&id).await.expect("connect");
    println!("connected: {:?} latency {:?} ms", st.state, st.latency_ms);
    let s = mgr.get(&id).await.unwrap();

    // 3. Exec + privilege probe.
    check!("exec id", s.exec("id", Default::default()));
    check!(
        "exec_privileged",
        s.exec_privileged("id -u", Default::default())
    );

    // 4. System + monitoring.
    check!("system::info", system::info(&s));
    check!("system::disks", system::disks(&s));
    check!("system::meminfo", system::meminfo(&s));
    let m = monitoring::Monitor::new();
    check!("metrics #1", m.sample(&s));
    tokio::time::sleep(Duration::from_secs(2)).await;
    if let Some(v) = check!("metrics #2", m.sample(&s)) {
        assert!(v.cpu_percent.is_some(), "second sample must have cpu%");
    }
    check!("processes", monitoring::processes(&s, 10));
    check!("services::list", system::services::list(&s));
    check!("services::status ssh", system::services::status(&s, "ssh"));
    check!("users::list", system::users::list(&s));
    check!("crontab_get", system::crontab_get(&s, None));
    check!("timezones", system::timezones(&s));

    // 5. PM2.
    check!("pm2::status", pm2::status(&s));

    // 6. Network.
    check!("listening", tools::listening(&s));
    check!("connections", tools::connections(&s));
    check!("ufw_status", tools::ufw_status(&s));
    check!("ping", tools::ping(&s, "1.1.1.1", 2));
    check!("dns", tools::dns(&s, "github.com", "A"));

    // 7. Logs.
    check!(
        "logs journal",
        logs::query(
            &s,
            &logs::LogSource::Journal {
                unit: None,
                priority: None
            },
            20,
            None
        )
    );
    check!(
        "logs auth",
        logs::query(&s, &logs::LogSource::Auth, 20, None)
    );
    check!(
        "logs syslog",
        logs::query(&s, &logs::LogSource::Syslog, 20, None)
    );

    // 8. SFTP (read only).
    if let Some(home) = check!("sftp home", sftp::home(&s)) {
        check!("sftp list_dir ~", sftp::list_dir(&s, &home));
    }
    check!("sftp list_dir /etc", sftp::list_dir(&s, "/etc"));
    check!("sftp stat hostname", sftp::stat(&s, "/etc/hostname"));
    check!("sftp read_text", sftp::read_text(&s, "/etc/os-release"));
    check!(
        "sftp read_head",
        sftp::read_head(&s, "/etc/os-release", 200)
    );
    check!("sftp dir_size", sftp::dir_size(&s, "/etc/ssh"));
    check!(
        "sftp checksum",
        sftp::checksum(&s, "/etc/hostname", "sha256")
    );
    check!("sftp id_names", sftp::id_names(&s));

    // 9. Interactive PTY shell, as the terminal page opens it.
    let pty = async {
        let ch = s.handle.channel_open_session().await?;
        ch.request_pty(true, "xterm-256color", 120, 30, 0, 0, &[])
            .await?;
        ch.request_shell(true).await?;
        let (mut read, write) = ch.split();
        write
            .data(&b"echo DUI_$((40+2)); tput cols; exit\n"[..])
            .await?;
        let mut out = Vec::new();
        while let Some(msg) = read.wait().await {
            match msg {
                ChannelMsg::Data { data } => out.extend_from_slice(&data),
                ChannelMsg::Eof | ChannelMsg::Close => break,
                _ => {}
            }
        }
        let text = String::from_utf8_lossy(&out).to_string();
        if !text.contains("DUI_42") || !text.contains("120") {
            return Err(AppError::Internal(format!(
                "unexpected PTY output: {}",
                base64::engine::general_purpose::STANDARD.encode(&out)
            )));
        }
        Ok::<_, AppError>("DUI_42 + 120 cols")
    };
    check!("pty shell", pty);

    mgr.disconnect(&id).await.unwrap();
    println!("\n{} failure(s)", failures.len());
    assert!(failures.is_empty(), "failures: {failures:#?}");
}

/// Uploads a 10 MB file to /tmp through the transfer queue, verifies size + sha256,
/// then deletes it. Writes only under /tmp. Needs DUI_REAL_HOST.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real server: set DUI_REAL_HOST"]
async fn real_server_upload_tmp() {
    use dui_lib::sftp::transfer::JobState;
    use dui_lib::sftp::TransferManager;
    use sha2::Digest;

    let host = env("DUI_REAL_HOST").expect("DUI_REAL_HOST");
    let mb: usize = env("DUI_UPLOAD_MB")
        .and_then(|v| v.parse().ok())
        .unwrap_or(10);
    let db = Arc::new(Db::open_in_memory().unwrap());
    let emitter: SharedEmitter = Arc::new(NoopEmitter);
    let mgr = ConnectionManager::new(db.clone(), emitter.clone());
    let input = ServerInput {
        name: "real".into(),
        host,
        port: 22,
        username: env("DUI_REAL_USER").unwrap_or_else(|| "root".into()),
        auth_type: AuthType::Key,
        key_path: env("DUI_REAL_KEY"),
        group_name: None,
        tags: vec![],
        favorite: false,
        environment: None,
        ai_mode: None,
        auto_reconnect: Some(false),
        secret: None,
    };
    let id = db.with(|c| servers::insert(c, &input)).unwrap();
    let profile = db.with(|c| servers::get(c, &id)).unwrap();
    if let Err(AppError::HostKeyUnknown(i)) = mgr.test(&profile, None).await {
        db.with(|c| {
            hosts::trust(
                c,
                &i.host,
                i.port,
                &i.key_type,
                &i.fingerprint,
                &i.public_key,
            )
        })
        .unwrap();
    }
    mgr.connect(&id).await.expect("connect");

    // Pseudo-random, incompressible payload.
    let mut data = vec![0u8; mb * 1024 * 1024];
    let mut x: u64 = 0x9E3779B97F4A7C15;
    for b in data.iter_mut() {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        *b = x as u8;
    }
    let want = hex::encode(sha2::Sha256::digest(&data));
    let dir = std::env::temp_dir().join(format!("dui-up-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let local = dir.join("dui-upload-test.bin");
    std::fs::write(&local, &data).unwrap();

    let tm = TransferManager::new(mgr.clone(), db.clone(), emitter);
    let ids = tm
        .upload(&id, &[local.to_string_lossy().into_owned()], "/tmp")
        .await
        .unwrap();
    let started = std::time::Instant::now();
    let job = loop {
        tokio::time::sleep(Duration::from_millis(500)).await;
        let j = tm.list().into_iter().find(|j| j.id == ids[0]).unwrap();
        if matches!(
            j.state,
            JobState::Done | JobState::Error | JobState::Cancelled
        ) {
            break j;
        }
        assert!(
            started.elapsed() < Duration::from_secs(600),
            "upload hung: {j:?}"
        );
    };
    let secs = started.elapsed().as_secs_f64();
    println!(
        "upload {:?} in {secs:.1}s ({:.0} KB/s) err={:?}",
        job.state,
        (mb * 1024) as f64 / secs,
        job.error
    );
    let s = mgr
        .get(&id)
        .await
        .expect("session still alive after upload");
    let remote = "/tmp/dui-upload-test.bin";
    let got = s
        .exec(
            &format!("sha256sum {remote} | cut -d' ' -f1; stat -c %s {remote}; rm -f {remote}"),
            Default::default(),
        )
        .await
        .unwrap();
    println!("remote: {}", got.stdout.trim().replace('\n', " "));
    std::fs::remove_dir_all(&dir).ok();
    mgr.disconnect(&id).await.ok();
    assert_eq!(job.state, JobState::Done, "{:?}", job.error);
    assert!(got.stdout.starts_with(&want), "checksum mismatch");
}
