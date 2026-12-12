use serde::Serialize;

/// Application-wide error type. Serialized to the frontend as `{ kind, message, data }`.
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Sunucuya bağlı değil")]
    NotConnected,
    #[error("Bilinmeyen ana makine anahtarı")]
    HostKeyUnknown(Box<HostKeyInfo>),
    #[error("Ana makine anahtarı değişti — olası ortadaki adam saldırısı")]
    HostKeyMismatch(Box<HostKeyInfo>),
    #[error("Kimlik doğrulama başarısız: {0}")]
    AuthFailed(String),
    #[error("SSH hatası: {0}")]
    Ssh(String),
    #[error("SFTP hatası: {0}")]
    Sftp(String),
    #[error("Veritabanı hatası: {0}")]
    Db(String),
    #[error("G/Ç hatası: {0}")]
    Io(String),
    #[error("Geçersiz girdi: {0}")]
    Validation(String),
    #[error("İşlem zaman aşımına uğradı")]
    Timeout,
    #[error("İşlem iptal edildi")]
    Cancelled,
    #[error("Bulunamadı: {0}")]
    NotFound(String),
    #[error("Çakışma: {0}")]
    Conflict(String),
    #[error("Kimlik deposu hatası: {0}")]
    Secret(String),
    #[error("AI hatası: {0}")]
    Ai(String),
    #[error("Desteklenmiyor: {0}")]
    Unsupported(String),
    #[error("Komut başarısız ({code}): {stderr}")]
    Command { code: i32, stderr: String },
    #[error("{0}")]
    Internal(String),
}

#[derive(Debug, Clone, Serialize, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HostKeyInfo {
    pub host: String,
    pub port: u16,
    pub key_type: String,
    pub fingerprint: String,
    pub public_key: String,
    /// Previously trusted fingerprint (only for mismatches).
    pub expected: Option<String>,
}

impl AppError {
    pub fn kind(&self) -> &'static str {
        match self {
            AppError::NotConnected => "notConnected",
            AppError::HostKeyUnknown(_) => "hostKeyUnknown",
            AppError::HostKeyMismatch(_) => "hostKeyMismatch",
            AppError::AuthFailed(_) => "authFailed",
            AppError::Ssh(_) => "ssh",
            AppError::Sftp(_) => "sftp",
            AppError::Db(_) => "db",
            AppError::Io(_) => "io",
            AppError::Validation(_) => "validation",
            AppError::Timeout => "timeout",
            AppError::Cancelled => "cancelled",
            AppError::NotFound(_) => "notFound",
            AppError::Conflict(_) => "conflict",
            AppError::Secret(_) => "secret",
            AppError::Ai(_) => "ai",
            AppError::Unsupported(_) => "unsupported",
            AppError::Command { .. } => "command",
            AppError::Internal(_) => "internal",
        }
    }
}

impl Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut st = s.serialize_struct("AppError", 3)?;
        st.serialize_field("kind", self.kind())?;
        st.serialize_field("message", &self.to_string())?;
        match self {
            AppError::HostKeyUnknown(i) | AppError::HostKeyMismatch(i) => {
                st.serialize_field("data", i)?
            }
            _ => st.serialize_field("data", &Option::<()>::None)?,
        }
        st.end()
    }
}

pub type AppResult<T> = Result<T, AppError>;

impl From<rusqlite::Error> for AppError {
    fn from(e: rusqlite::Error) -> Self {
        AppError::Db(e.to_string())
    }
}
impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError::Io(e.to_string())
    }
}
impl From<russh::Error> for AppError {
    fn from(e: russh::Error) -> Self {
        AppError::Ssh(e.to_string())
    }
}
impl From<russh_sftp::client::error::Error> for AppError {
    fn from(e: russh_sftp::client::error::Error) -> Self {
        AppError::Sftp(e.to_string())
    }
}
impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        AppError::Internal(format!("JSON: {e}"))
    }
}
impl From<keyring::Error> for AppError {
    fn from(e: keyring::Error) -> Self {
        AppError::Secret(e.to_string())
    }
}
impl From<reqwest::Error> for AppError {
    fn from(e: reqwest::Error) -> Self {
        // Never include the URL: it may carry an API key as a query parameter.
        AppError::Ai(e.without_url().to_string())
    }
}
impl From<tokio::time::error::Elapsed> for AppError {
    fn from(_: tokio::time::error::Elapsed) -> Self {
        AppError::Timeout
    }
}
