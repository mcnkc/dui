//! OS-native secure credential storage (Windows Credential Manager, macOS Keychain,
//! Secret Service on Linux). Secrets never touch SQLite or logs.

use crate::core::error::{AppError, AppResult};

const SERVICE: &str = "app.dui.client";

fn entry(account: &str) -> AppResult<keyring::Entry> {
    keyring::Entry::new(SERVICE, account).map_err(AppError::from)
}

pub fn set(account: &str, secret: &str) -> AppResult<()> {
    entry(account)?.set_password(secret)?;
    Ok(())
}

pub fn get(account: &str) -> AppResult<Option<String>> {
    match entry(account)?.get_password() {
        Ok(s) => Ok(Some(s)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn delete(account: &str) -> AppResult<()> {
    match entry(account)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    }
}

pub fn server_account(server_id: &str) -> String {
    format!("server:{server_id}")
}

pub const GEMINI_ACCOUNT: &str = "ai:gemini";
