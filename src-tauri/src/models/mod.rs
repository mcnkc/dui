//! Shared data transfer objects exchanged with the frontend.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AuthType {
    Password,
    Key,
    Agent,
}

impl AuthType {
    pub fn as_str(&self) -> &'static str {
        match self {
            AuthType::Password => "password",
            AuthType::Key => "key",
            AuthType::Agent => "agent",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "key" => AuthType::Key,
            "agent" => AuthType::Agent,
            _ => AuthType::Password,
        }
    }
}

/// AI permission mode, configurable per server.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AiMode {
    /// Ask before every modifying operation.
    Ask,
    /// Auto-allow classified read-only operations; ask by risk otherwise.
    Smart,
    /// AI only plans; the user triggers each step manually.
    Manual,
    /// Auto-run when the independent safety review scores the step as safe; anything the
    /// review doubts (or cannot judge) falls back to an approval.
    Auto,
}

impl AiMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            AiMode::Ask => "ask",
            AiMode::Smart => "smart",
            AiMode::Manual => "manual",
            AiMode::Auto => "auto",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "smart" => AiMode::Smart,
            "manual" => AiMode::Manual,
            "auto" => AiMode::Auto,
            _ => AiMode::Ask,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerProfile {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_type: AuthType,
    pub key_path: Option<String>,
    pub group_name: Option<String>,
    pub tags: Vec<String>,
    pub favorite: bool,
    pub environment: Option<String>,
    pub ai_mode: AiMode,
    pub auto_reconnect: bool,
    pub created_at: String,
    pub updated_at: String,
    pub last_connected_at: Option<String>,
    /// Whether a password / passphrase is stored in the credential store.
    pub has_secret: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInput {
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_type: AuthType,
    pub key_path: Option<String>,
    pub group_name: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub favorite: bool,
    pub environment: Option<String>,
    pub ai_mode: Option<AiMode>,
    pub auto_reconnect: Option<bool>,
    /// Password (password auth) or key passphrase (key auth). `None` keeps the stored one,
    /// empty string clears it.
    pub secret: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownHost {
    pub host: String,
    pub port: u16,
    pub key_type: String,
    pub fingerprint: String,
    pub public_key: String,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityEntry {
    pub id: i64,
    pub ts: String,
    pub server_id: Option<String>,
    pub category: String,
    pub action: String,
    pub detail: Option<String>,
    pub status: String,
    pub actor: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snippet {
    pub id: String,
    pub name: String,
    pub command: String,
    pub server_id: Option<String>,
    pub favorite: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum TunnelKind {
    Local,
    Remote,
    Dynamic,
}

impl TunnelKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            TunnelKind::Local => "local",
            TunnelKind::Remote => "remote",
            TunnelKind::Dynamic => "dynamic",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "remote" => TunnelKind::Remote,
            "dynamic" => TunnelKind::Dynamic,
            _ => TunnelKind::Local,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelConfig {
    pub id: String,
    pub server_id: String,
    pub name: String,
    pub kind: TunnelKind,
    pub bind_host: String,
    pub bind_port: u16,
    pub dest_host: Option<String>,
    pub dest_port: Option<u16>,
    pub auto_start: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Deployment {
    pub id: String,
    pub server_id: String,
    pub name: String,
    pub repo_url: String,
    pub branch: String,
    pub directory: String,
    pub install_cmd: Option<String>,
    pub build_cmd: Option<String>,
    pub pm2_name: Option<String>,
    pub env: std::collections::BTreeMap<String, String>,
    pub health_url: Option<String>,
    pub keep_releases: u32,
    /// `inplace` (legacy: `directory` is a git checkout updated in place) or `releases`
    /// (`directory/releases/<name>` + `directory/current` symlink). Fixed at creation.
    #[serde(default = "default_layout")]
    pub layout: String,
    pub created_at: String,
    pub updated_at: String,
}

fn default_layout() -> String {
    "releases".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeploymentRun {
    pub id: String,
    pub deployment_id: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub status: String,
    pub commit_hash: Option<String>,
    pub log: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Conversation {
    pub id: String,
    pub server_id: Option<String>,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferRecord {
    pub id: String,
    pub server_id: String,
    pub direction: String,
    pub local_path: String,
    pub remote_path: String,
    pub size: u64,
    pub status: String,
    pub error: Option<String>,
    pub started_at: String,
    pub finished_at: Option<String>,
}

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339()
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}
