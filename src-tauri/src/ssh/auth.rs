//! Authentication strategies.

use super::handler::ClientHandler;
use crate::core::error::{AppError, AppResult};
use crate::models::{AuthType, ServerProfile};
use russh::client::Handle;
use russh::keys::PrivateKeyWithHashAlg;
use std::sync::Arc;

pub async fn authenticate(
    handle: &mut Handle<ClientHandler>,
    profile: &ServerProfile,
    secret: Option<&str>,
) -> AppResult<()> {
    let user = profile.username.clone();
    let ok = match profile.auth_type {
        AuthType::Password => {
            let pw = secret.ok_or_else(|| AppError::AuthFailed("parola kayıtlı değil".into()))?;
            handle.authenticate_password(user, pw).await?.success()
        }
        AuthType::Key => {
            let pass = secret.filter(|s| !s.is_empty());
            match profile
                .key_path
                .as_deref()
                .map(str::trim)
                .filter(|p| !p.is_empty())
            {
                Some(p) => {
                    let path = expand_home(p);
                    let key = russh::keys::load_secret_key(&path, pass).map_err(|e| {
                        AppError::AuthFailed(format!("anahtar okunamadı ({}): {e}", path.display()))
                    })?;
                    try_key(handle, &user, key).await?
                }
                // No key file chosen: try the default identities, like OpenSSH does.
                None => {
                    let mut tried = false;
                    let mut ok = false;
                    for name in DEFAULT_KEYS {
                        let path = expand_home(&format!("~/.ssh/{name}"));
                        if !path.is_file() {
                            continue;
                        }
                        let Ok(key) = russh::keys::load_secret_key(&path, pass) else {
                            continue;
                        };
                        tried = true;
                        if try_key(handle, &user, key).await? {
                            ok = true;
                            break;
                        }
                    }
                    if !tried {
                        return Err(AppError::AuthFailed(
                            "~/.ssh altında okunabilir varsayılan anahtar yok (id_ed25519, id_ecdsa, id_rsa)"
                                .into(),
                        ));
                    }
                    ok
                }
            }
        }
        AuthType::Agent => agent_auth(handle, &user).await?,
    };
    if ok {
        Ok(())
    } else {
        Err(AppError::AuthFailed(
            "sunucu kimlik bilgilerini reddetti".into(),
        ))
    }
}

/// Identities tried, in OpenSSH order, when a key-auth profile has no key file.
const DEFAULT_KEYS: [&str; 3] = ["id_ed25519", "id_ecdsa", "id_rsa"];

async fn try_key(
    handle: &mut Handle<ClientHandler>,
    user: &str,
    key: russh::keys::PrivateKey,
) -> AppResult<bool> {
    let hash = handle.best_supported_rsa_hash().await?.flatten();
    Ok(handle
        .authenticate_publickey(user, PrivateKeyWithHashAlg::new(Arc::new(key), hash))
        .await?
        .success())
}

pub fn expand_home(p: &str) -> std::path::PathBuf {
    if let Some(rest) = p.strip_prefix("~/").or_else(|| p.strip_prefix("~\\")) {
        if let Some(h) = dirs::home_dir() {
            return h.join(rest);
        }
    }
    std::path::PathBuf::from(p)
}

#[cfg(unix)]
async fn agent_auth(handle: &mut Handle<ClientHandler>, user: &str) -> AppResult<bool> {
    let mut agent = russh::keys::agent::client::AgentClient::connect_env()
        .await
        .map_err(|e| AppError::AuthFailed(format!("SSH ajanına bağlanılamadı: {e}")))?;
    try_agent(handle, user, &mut agent).await
}

#[cfg(windows)]
async fn agent_auth(handle: &mut Handle<ClientHandler>, user: &str) -> AppResult<bool> {
    match russh::keys::agent::client::AgentClient::connect_named_pipe(r"\\.\pipe\openssh-ssh-agent")
        .await
    {
        Ok(mut agent) => try_agent(handle, user, &mut agent).await,
        Err(_) => {
            let mut agent = russh::keys::agent::client::AgentClient::connect_pageant()
                .await
                .map_err(|e| AppError::AuthFailed(format!("SSH ajanı/Pageant bulunamadı: {e}")))?;
            try_agent(handle, user, &mut agent).await
        }
    }
}

async fn try_agent<S>(
    handle: &mut Handle<ClientHandler>,
    user: &str,
    agent: &mut russh::keys::agent::client::AgentClient<S>,
) -> AppResult<bool>
where
    S: russh::keys::agent::client::AgentStream + Send + Unpin + 'static,
{
    let ids = agent
        .request_identities()
        .await
        .map_err(|e| AppError::AuthFailed(format!("ajan anahtarları alınamadı: {e}")))?;
    if ids.is_empty() {
        return Err(AppError::AuthFailed("SSH ajanında anahtar yok".into()));
    }
    let hash = handle.best_supported_rsa_hash().await?.flatten();
    for id in ids {
        let key = id.public_key().into_owned();
        match handle
            .authenticate_publickey_with(user, key, hash, agent)
            .await
        {
            Ok(r) if r.success() => return Ok(true),
            _ => continue,
        }
    }
    Ok(false)
}
