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
            let path = profile
                .key_path
                .as_deref()
                .ok_or_else(|| AppError::AuthFailed("anahtar dosyası yok".into()))?;
            let path = expand_home(path);
            let key = russh::keys::load_secret_key(&path, secret.filter(|s| !s.is_empty()))
                .map_err(|e| {
                    AppError::AuthFailed(format!("anahtar okunamadı ({}): {e}", path.display()))
                })?;
            let hash = handle.best_supported_rsa_hash().await?.flatten();
            handle
                .authenticate_publickey(user, PrivateKeyWithHashAlg::new(Arc::new(key), hash))
                .await?
                .success()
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
