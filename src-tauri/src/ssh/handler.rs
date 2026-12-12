//! russh client handler: host key verification and remote-forward channel routing.

use crate::core::error::HostKeyInfo;
use crate::models::KnownHost;
use russh::client::{self, Msg, Session};
use russh::keys::{HashAlg, PublicKeyOrCertificate};
use russh::Channel;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone)]
pub enum HostKeyOutcome {
    Trusted,
    Unknown(HostKeyInfo),
    Mismatch(HostKeyInfo),
}

/// Remote port forward routing table: remote bound port -> local (host, port).
pub type ForwardTable = Arc<Mutex<HashMap<u32, (String, u16)>>>;

pub struct ClientHandler {
    pub host: String,
    pub port: u16,
    pub known: Vec<KnownHost>,
    pub outcome: Arc<Mutex<Option<HostKeyOutcome>>>,
    pub forwards: ForwardTable,
}

pub fn describe_key(key: &PublicKeyOrCertificate) -> (String, String, String) {
    let key_data = match key {
        PublicKeyOrCertificate::PublicKey { key, .. } => key.key_data().clone(),
        PublicKeyOrCertificate::Certificate(cert) => cert.public_key().clone(),
    };
    let algo = key_data.algorithm().to_string();
    let fp = key_data.fingerprint(HashAlg::Sha256).to_string();
    let pk = russh::keys::PublicKey::from(key_data)
        .to_openssh()
        .unwrap_or_default();
    (algo, fp, pk)
}

/// Pure decision function, unit-tested separately from the network layer.
pub fn evaluate(
    host: &str,
    port: u16,
    known: &[KnownHost],
    algo: &str,
    fp: &str,
    pk: &str,
) -> HostKeyOutcome {
    let info = |expected: Option<String>| HostKeyInfo {
        host: host.to_string(),
        port,
        key_type: algo.to_string(),
        fingerprint: fp.to_string(),
        public_key: pk.to_string(),
        expected,
    };
    if known.iter().any(|k| k.fingerprint == fp) {
        return HostKeyOutcome::Trusted;
    }
    if let Some(prev) = known.iter().find(|k| k.key_type == algo) {
        return HostKeyOutcome::Mismatch(info(Some(prev.fingerprint.clone())));
    }
    if let Some(prev) = known.first() {
        // Host known with a different key type: treat as mismatch, never silently accept.
        return HostKeyOutcome::Mismatch(info(Some(prev.fingerprint.clone())));
    }
    HostKeyOutcome::Unknown(info(None))
}

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let (algo, fp, pk) = describe_key(key);
        let outcome = evaluate(&self.host, self.port, &self.known, &algo, &fp, &pk);
        let ok = matches!(outcome, HostKeyOutcome::Trusted);
        if let Ok(mut slot) = self.outcome.lock() {
            *slot = Some(outcome);
        }
        Ok(ok)
    }

    async fn server_channel_open_forwarded_tcpip(
        &mut self,
        channel: Channel<Msg>,
        _connected_address: &str,
        connected_port: u32,
        _originator_address: &str,
        _originator_port: u32,
        reply: client::ChannelOpenHandle,
        _session: &mut Session,
    ) -> Result<(), Self::Error> {
        let target = self
            .forwards
            .lock()
            .ok()
            .and_then(|t| t.get(&connected_port).cloned());
        let Some((lhost, lport)) = target else {
            reply
                .reject(russh::ChannelOpenFailure::AdministrativelyProhibited)
                .await;
            return Ok(());
        };
        reply.accept().await;
        tokio::spawn(async move {
            match tokio::net::TcpStream::connect((lhost.as_str(), lport)).await {
                Ok(mut sock) => {
                    let mut stream = channel.into_stream();
                    let _ = tokio::io::copy_bidirectional(&mut sock, &mut stream).await;
                }
                Err(e) => {
                    log::warn!("uzak yönlendirme hedefi bağlanamadı {lhost}:{lport}: {e}");
                    let _ = channel.close().await;
                }
            }
        });
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kh(t: &str, fp: &str) -> KnownHost {
        KnownHost {
            host: "h".into(),
            port: 22,
            key_type: t.into(),
            fingerprint: fp.into(),
            public_key: String::new(),
            added_at: String::new(),
        }
    }

    #[test]
    fn unknown_host_is_not_trusted() {
        assert!(matches!(
            evaluate("h", 22, &[], "ssh-ed25519", "SHA256:a", ""),
            HostKeyOutcome::Unknown(_)
        ));
    }

    #[test]
    fn matching_fingerprint_trusted() {
        assert!(matches!(
            evaluate(
                "h",
                22,
                &[kh("ssh-ed25519", "SHA256:a")],
                "ssh-ed25519",
                "SHA256:a",
                ""
            ),
            HostKeyOutcome::Trusted
        ));
    }

    #[test]
    fn changed_key_is_mismatch() {
        match evaluate(
            "h",
            22,
            &[kh("ssh-ed25519", "SHA256:a")],
            "ssh-ed25519",
            "SHA256:b",
            "",
        ) {
            HostKeyOutcome::Mismatch(i) => assert_eq!(i.expected.as_deref(), Some("SHA256:a")),
            other => panic!("beklenmeyen: {other:?}"),
        }
        assert!(matches!(
            evaluate(
                "h",
                22,
                &[kh("ssh-rsa", "SHA256:a")],
                "ssh-ed25519",
                "SHA256:b",
                ""
            ),
            HostKeyOutcome::Mismatch(_)
        ));
    }
}
