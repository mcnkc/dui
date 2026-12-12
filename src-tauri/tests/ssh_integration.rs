//! End-to-end SSH tests against an in-process russh server: host key verification,
//! password authentication and command execution over the real protocol.

use dui_lib::core::error::AppError;
use dui_lib::core::events::{NoopEmitter, SharedEmitter};
use dui_lib::database::repo::hosts;
use dui_lib::database::Db;
use dui_lib::models::{AiMode, AuthType, ServerProfile};
use dui_lib::ssh::ConnectionManager;
use russh::server::{Auth, Msg, Server as _, Session};
use russh::{Channel, ChannelId};
use std::sync::Arc;
use tokio::net::TcpListener;

#[derive(Clone)]
struct TestServer;

impl russh::server::Server for TestServer {
    type Handler = Self;
    fn new_client(&mut self, _: Option<std::net::SocketAddr>) -> Self {
        self.clone()
    }
}

impl russh::server::Handler for TestServer {
    type Error = russh::Error;

    async fn auth_password(&mut self, user: &str, password: &str) -> Result<Auth, Self::Error> {
        Ok(if user == "deploy" && password == "s3cret" {
            Auth::Accept
        } else {
            Auth::reject()
        })
    }

    async fn channel_open_session(
        &mut self,
        _: Channel<Msg>,
        reply: russh::server::ChannelOpenHandle,
        _: &mut Session,
    ) -> Result<(), Self::Error> {
        reply.accept().await;
        Ok(())
    }

    async fn exec_request(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        session: &mut Session,
    ) -> Result<(), Self::Error> {
        session.channel_success(channel)?;
        let cmd = String::from_utf8_lossy(data).to_string();
        let code = if cmd == "true" { 0 } else { 1 };
        if cmd != "true" {
            session.data(channel, format!("unknown: {cmd}\n").into_bytes())?;
        }
        session.exit_status_request(channel, code)?;
        session.eof(channel)?;
        session.close(channel)?;
        Ok(())
    }
}

async fn start_server() -> u16 {
    let key =
        russh::keys::PrivateKey::random(&mut rand::rng(), russh::keys::Algorithm::Ed25519).unwrap();
    let config = Arc::new(russh::server::Config {
        keys: vec![key],
        auth_rejection_time: std::time::Duration::from_millis(10),
        auth_rejection_time_initial: Some(std::time::Duration::from_millis(0)),
        ..Default::default()
    });
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        let mut s = TestServer;
        let _ = s.run_on_socket(config, &listener).await;
    });
    port
}

fn profile(port: u16) -> ServerProfile {
    ServerProfile {
        id: "it".into(),
        name: "it".into(),
        host: "127.0.0.1".into(),
        port,
        username: "deploy".into(),
        auth_type: AuthType::Password,
        key_path: None,
        group_name: None,
        tags: vec![],
        favorite: false,
        environment: None,
        ai_mode: AiMode::Ask,
        auto_reconnect: false,
        created_at: String::new(),
        updated_at: String::new(),
        last_connected_at: None,
        has_secret: true,
    }
}

#[tokio::test]
async fn host_key_flow_auth_and_exec() {
    let port = start_server().await;
    let db = Arc::new(Db::open_in_memory().unwrap());
    let emitter: SharedEmitter = Arc::new(NoopEmitter);
    let mgr = ConnectionManager::new(db.clone(), emitter);
    let p = profile(port);

    // 1. Unknown host key is never accepted silently.
    let info = match mgr.test(&p, Some("s3cret")).await {
        Err(AppError::HostKeyUnknown(i)) => i,
        other => panic!("beklenen HostKeyUnknown, gelen {other:?}"),
    };
    assert!(info.fingerprint.starts_with("SHA256:"));

    // 2. After explicit trust, password auth + exec work.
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
    let latency = mgr
        .test(&p, Some("s3cret"))
        .await
        .expect("bağlantı başarılı olmalı");
    assert!(latency < 5_000);

    // 3. Wrong password is reported as an authentication failure.
    assert!(matches!(
        mgr.test(&p, Some("wrong")).await,
        Err(AppError::AuthFailed(_))
    ));

    // 4. A changed key for a known host is a mismatch.
    db.with(|c| {
        hosts::remove(c, &info.host, info.port)?;
        hosts::trust(
            c,
            &info.host,
            info.port,
            &info.key_type,
            "SHA256:different",
            "x",
        )
    })
    .unwrap();
    match mgr.test(&p, Some("s3cret")).await {
        Err(AppError::HostKeyMismatch(i)) => {
            assert_eq!(i.expected.as_deref(), Some("SHA256:different"))
        }
        other => panic!("beklenen HostKeyMismatch, gelen {other:?}"),
    }
}
