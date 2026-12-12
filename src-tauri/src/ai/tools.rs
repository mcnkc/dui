//! Tool Registry: the only operations the AI can request. Each tool declares its schema,
//! is assessed for risk *before* execution and runs through typed Rust code — the model
//! never gets an unrestricted shell; `execute_command` is risk-classified and gated.

use super::provider::ToolDeclaration;
use crate::core::error::{AppError, AppResult};
use crate::database::repo::ai as repo;
use crate::database::repo::tunnels as tunnel_repo;
use crate::database::Db;
use crate::models::{TunnelConfig, TunnelKind};
use crate::monitoring::Monitor;
use crate::network::TunnelManager;
use crate::security::risk::{self, Risk};
use crate::security::shell::quote;
use crate::security::validate;
use crate::sftp::{self, TransferManager, WriteRequest};
use crate::ssh::session::login_shell;
use crate::ssh::{ExecOptions, ServerSession};
use crate::{monitoring, network, pm2, system};
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;
use tokio_util::sync::CancellationToken;

const MAX_TOOL_OUTPUT: usize = 20_000;

pub struct ToolContext {
    pub session: Arc<ServerSession>,
    pub db: Arc<Db>,
    pub monitor: Arc<Monitor>,
    pub transfers: Arc<TransferManager>,
    pub tunnels: Arc<TunnelManager>,
    pub cancel: CancellationToken,
    /// Step and conversation this call belongs to (recorded with file backups for undo).
    pub step_id: String,
    pub conversation_id: Option<String>,
}

/// Previous content larger than this is not kept locally (undo is then unavailable).
pub const MAX_BACKUP_BYTES: u64 = 5 * 1024 * 1024;

/// Tools that only touch DUI's local database and never the server.
pub fn is_local(name: &str) -> bool {
    matches!(name, "remember_note" | "app_action")
}

/// Pages `app_action` may open.
pub const APP_PAGES: &[&str] = &[
    "overview",
    "files",
    "terminal",
    "editor",
    "monitoring",
    "processes",
    "network",
    "system",
    "deployments",
    "activity",
];

/// Check an `app_action` call; returns the event payload the UI acts on. It only moves the
/// user's view (or pre-types a command they must run themselves): nothing runs on the server.
pub fn app_action(args: &Value) -> AppResult<Value> {
    let action = arg_str(args, "action")?;
    let path = args["path"].as_str().unwrap_or("").trim();
    let need_path = || -> AppResult<String> {
        validate::remote_path(path)?;
        Ok(path.to_string())
    };
    Ok(match action {
        "open_file" | "open_folder" | "refresh_files" => {
            json!({ "action": action, "path": need_path()? })
        }
        "open_page" => {
            let page = arg_str(args, "page")?;
            if !APP_PAGES.contains(&page) {
                return Err(AppError::Validation(format!("bilinmeyen sayfa: {page}")));
            }
            json!({ "action": action, "page": page })
        }
        "type_in_terminal" => {
            let cmd = arg_str(args, "command")?;
            // No control characters at all (newline, ESC sequences, C1): the text must reach
            // the terminal as plain typing the user still has to confirm with Enter.
            if cmd.trim().is_empty() || cmd.len() > 2000 || cmd.chars().any(char::is_control) {
                return Err(AppError::Validation(
                    "komut tek satır, kontrol karakteri içermeyen düz metin olmalı".into(),
                ));
            }
            json!({ "action": action, "command": cmd })
        }
        other => return Err(AppError::Validation(format!("bilinmeyen eylem: {other}"))),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolPlan {
    pub title: String,
    /// Exact command or operation description shown on the approval card.
    pub preview: String,
    pub risk: Risk,
    pub reasons: Vec<String>,
}

fn obj(props: Value, required: &[&str]) -> Value {
    json!({ "type": "object", "properties": props, "required": required })
}

pub fn declarations() -> Vec<ToolDeclaration> {
    let d = |name: &str, description: &str, parameters: Value| ToolDeclaration {
        name: name.into(),
        description: description.into(),
        parameters,
    };
    let s = |desc: &str| json!({ "type": "string", "description": desc });
    let i = |desc: &str| json!({ "type": "integer", "description": desc });
    let b = |desc: &str| json!({ "type": "boolean", "description": desc });
    vec![
        d("propose_plan", "Birden fazla adımlı veya sunucuyu değiştiren bir görevden ÖNCE çağır. Kullanıcıya gösterilecek görev planını bildirir; hiçbir şey çalıştırmaz.",
          obj(json!({ "title": s("Planın kısa başlığı"), "steps": { "type": "array", "items": { "type": "string" }, "description": "Sırasıyla planlanan adımlar" } }), &["title", "steps"])),
        d("list_directory", "Uzak bir dizinin içeriğini listeler.", obj(json!({ "path": s("Mutlak yol") }), &["path"])),
        d("read_file", "Uzak bir metin dosyasını okur (en fazla 64 KB).", obj(json!({ "path": s("Mutlak yol"), "max_bytes": i("Okunacak en fazla bayt") }), &["path"])),
        d("search_remote_files", "Dosya adına veya içeriğe göre uzak dosya arar.", obj(json!({ "root": s("Aramanın başlayacağı mutlak dizin"), "pattern": s("Ad parçası veya içerik metni"), "content": b("true ise dosya içeriğinde arar") }), &["root", "pattern"])),
        d("get_system_info", "Dağıtım, çekirdek, CPU, bellek, saat dilimi ve paket yöneticisi bilgisini döndürür.", obj(json!({}), &[])),
        d("get_resource_usage", "Anlık CPU, bellek, swap, disk, ağ ve yük bilgisini döndürür.", obj(json!({}), &[])),
        d("list_processes", "CPU kullanımına göre sıralı süreç listesi.", obj(json!({ "limit": i("En fazla süreç sayısı (varsayılan 25)") }), &[])),
        d("list_pm2_apps", "PM2 uygulamalarını durum, CPU ve bellekle listeler.", obj(json!({}), &[])),
        d("get_pm2_logs", "Bir PM2 uygulamasının son log satırlarını döndürür.", obj(json!({ "name": s("Uygulama adı veya id"), "lines": i("Satır sayısı") }), &["name"])),
        d("get_service_status", "Bir systemd servisinin durumunu döndürür.", obj(json!({ "name": s("Servis adı, örn. nginx") }), &["name"])),
        d("get_service_logs", "Bir systemd servisinin journal loglarını döndürür.", obj(json!({ "name": s("Servis adı"), "lines": i("Satır sayısı") }), &["name"])),
        d("list_listening_ports", "Dinleyen TCP/UDP portlarını ve süreçleri listeler.", obj(json!({}), &[])),
        d("create_directory", "Uzak dizin oluşturur (gerekirse üst dizinlerle).", obj(json!({ "path": s("Mutlak yol") }), &["path"])),
        d("create_file", "Yeni bir uzak dosya oluşturur. Dosya zaten varsa başarısız olur.", obj(json!({ "path": s("Mutlak yol"), "content": s("Dosya içeriği") }), &["path", "content"])),
        d("write_file", "Mevcut bir uzak dosyanın içeriğini tamamen değiştirir (önce otomatik yedek alınır).", obj(json!({ "path": s("Mutlak yol"), "content": s("Yeni içeriğin tamamı") }), &["path", "content"])),
        d("execute_command", "Uzak sunucuda etkileşimsiz bir kabuk komutu çalıştırır. Etkileşimli programlar (vim, nano, top) kullanma; -y gibi etkileşimsiz bayraklar kullan.",
          obj(json!({ "command": s("Çalıştırılacak komut"), "sudo": b("Yönetici yetkisi gerekiyorsa true"), "timeout_secs": i("Zaman aşımı (varsayılan 120, en fazla 1800)"), "cwd": s("Çalışma dizini (mutlak)") }), &["command"])),
        d("pm2_manage", "PM2 uygulamasında işlem yapar.", obj(json!({ "name": s("Uygulama adı, id veya 'all'"), "action": { "type": "string", "enum": ["start", "stop", "restart", "reload", "delete", "flush"] } }), &["name", "action"])),
        d("manage_service", "systemd servisinde işlem yapar.", obj(json!({ "name": s("Servis adı"), "action": { "type": "string", "enum": ["start", "stop", "restart", "reload", "enable", "disable"] } }), &["name", "action"])),
        d("install_packages", "Algılanan paket yöneticisiyle paket kurar.", obj(json!({ "packages": { "type": "array", "items": { "type": "string" } } }), &["packages"])),
        d("create_ssh_tunnel", "SSH yerel port yönlendirmesi oluşturur ve başlatır (yerel makine portu → sunucudan erişilen hedef).",
          obj(json!({ "local_port": i("Yerel port"), "dest_host": s("Sunucudan görülen hedef, örn. 127.0.0.1"), "dest_port": i("Hedef port"), "name": s("Tünel adı") }), &["local_port", "dest_host", "dest_port"])),
        d("remember_note", "Bu sunucu hakkında sonraki sohbetlerde de hatırlanacak kısa bir gerçeği kaydeder (örn. 'X uygulaması /opt/x içinde, PM2 ile yönetiliyor'). Yalnızca kalıcı ve yararlı bilgiler için kullan. ASLA parola, anahtar, belirteç veya başka gizli bilgi yazma; bunlar reddedilir.",
          obj(json!({ "note": s("Tek satırlık kısa not (en fazla 300 karakter)") }), &["note"])),
        d("app_action", "DUI arayüzünde kullanıcının görünümünü değiştirir; sunucuda hiçbir şey çalıştırmaz. open_file: dosyayı kod editöründe açar. open_folder: klasörü dosya yöneticisinde açar. refresh_files: dosya yöneticisindeki klasörü yeniler. open_page: bir sayfaya geçer. type_in_terminal: komutu kullanıcının terminaline ÇALIŞTIRMADAN yazar (kullanıcı Enter'a basar). Komut çalıştırıp sonucunu almak için execute_command kullan.",
          obj(json!({ "action": { "type": "string", "enum": ["open_file", "open_folder", "refresh_files", "open_page", "type_in_terminal"] }, "path": s("open_file / open_folder / refresh_files için mutlak uzak yol"), "page": { "type": "string", "enum": APP_PAGES }, "command": s("type_in_terminal için tek satırlık komut") }), &["action"])),
        d("transfer_file", "Yerel makine ile sunucu arasında dosya aktarır.",
          obj(json!({ "direction": { "type": "string", "enum": ["upload", "download"] }, "local_path": s("Yerel yol (upload: dosya, download: hedef dizin)"), "remote_path": s("Uzak yol (upload: hedef dizin, download: dosya)") }), &["direction", "local_path", "remote_path"])),
    ]
}

fn arg_str<'a>(args: &'a Value, k: &str) -> AppResult<&'a str> {
    args[k]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::Validation(format!("'{k}' parametresi gerekli")))
}

fn ro(title: String, preview: String) -> ToolPlan {
    ToolPlan {
        title,
        preview,
        risk: Risk::ReadOnly,
        reasons: vec![],
    }
}

/// Assess a tool call before execution.
pub fn plan(name: &str, args: &Value) -> AppResult<ToolPlan> {
    let p = |k: &str| args[k].as_str().unwrap_or("").to_string();
    Ok(match name {
        "propose_plan" => ro(p("title"), String::new()),
        "list_directory" => ro(
            format!("{} dizinini listele", p("path")),
            format!("ls {}", quote(&p("path"))),
        ),
        "read_file" => {
            let path = validate::normalize_remote(arg_str(args, "path")?)?;
            let mut plan = ro(
                format!("{path} dosyasını oku"),
                format!("cat {}", quote(&path)),
            );
            if validate::is_sensitive_read(&path) {
                plan.risk = Risk::Medium;
                plan.reasons
                    .push("gizli bilgi içerebilir; içerik AI sağlayıcısına gönderilir".into());
            }
            plan
        }
        "search_remote_files" => ro(
            format!("\"{}\" ara", p("pattern")),
            format!("{} içinde ara", p("root")),
        ),
        "get_system_info" => ro(
            "Sistem bilgisini al".into(),
            "uname, /etc/os-release, /proc".into(),
        ),
        "get_resource_usage" => ro(
            "Kaynak kullanımını ölç".into(),
            "/proc/stat, /proc/meminfo, df".into(),
        ),
        "list_processes" => ro("Süreçleri listele".into(), "ps -eo … --sort=-pcpu".into()),
        "list_pm2_apps" => ro("PM2 uygulamalarını listele".into(), "pm2 jlist".into()),
        "get_pm2_logs" => ro(
            format!("{} loglarını oku", p("name")),
            format!("pm2 logs {} --nostream", quote(&p("name"))),
        ),
        "get_service_status" => ro(
            format!("{} durumunu incele", p("name")),
            format!("systemctl status {}", quote(&p("name"))),
        ),
        "get_service_logs" => ro(
            format!("{} loglarını oku", p("name")),
            format!("journalctl -u {}", quote(&p("name"))),
        ),
        "list_listening_ports" => ro("Dinleyen portları listele".into(), "ss -tulpn".into()),
        "create_directory" => {
            let path = arg_str(args, "path")?;
            ToolPlan {
                title: format!("{path} dizinini oluştur"),
                preview: format!("mkdir -p {}", quote(path)),
                risk: Risk::Low,
                reasons: vec!["dizin oluşturur".into()],
            }
        }
        "create_file" => {
            let path = validate::normalize_remote(arg_str(args, "path")?)?;
            let content = args["content"].as_str().unwrap_or("");
            let (risk, mut reasons) = (Risk::Low, vec!["yeni dosya oluşturur".to_string()]);
            let risk = if validate::is_sensitive_write(&path) {
                reasons.push("sistem/kimlik doğrulama açısından hassas konum".into());
                Risk::High
            } else {
                risk
            };
            ToolPlan {
                title: format!("{path} dosyasını oluştur"),
                preview: format!(
                    "{path} ({} bayt)\n{}",
                    content.len(),
                    content.chars().take(600).collect::<String>()
                ),
                risk,
                reasons,
            }
        }
        "write_file" => {
            let path = validate::normalize_remote(arg_str(args, "path")?)?;
            let content = args["content"].as_str().unwrap_or("");
            let mut risk = Risk::Medium;
            let mut reasons = vec!["mevcut dosyanın üzerine yazar (yedek alınır)".to_string()];
            if validate::is_sensitive_write(&path) {
                risk = Risk::High;
                reasons.push("sistem/kimlik doğrulama açısından hassas konum".into());
            }
            ToolPlan {
                title: format!("{path} dosyasını düzenle"),
                preview: format!(
                    "{path} ({} bayt)\n{}",
                    content.len(),
                    content.chars().take(600).collect::<String>()
                ),
                risk,
                reasons,
            }
        }
        "execute_command" => {
            let c = arg_str(args, "command")?;
            let sudo = args["sudo"].as_bool().unwrap_or(false);
            let mut a = risk::classify(c);
            if sudo && a.risk < Risk::Medium {
                a.risk = Risk::Medium;
                a.reasons.push("yönetici yetkisiyle çalışır".into());
            }
            let preview = format!(
                "{}{}{c}",
                if sudo { "sudo " } else { "" },
                args["cwd"]
                    .as_str()
                    .map(|d| format!("cd {d} && "))
                    .unwrap_or_default()
            );
            ToolPlan {
                title: "Komut çalıştır".into(),
                preview,
                risk: a.risk,
                reasons: a.reasons,
            }
        }
        "pm2_manage" => {
            let action = arg_str(args, "action")?;
            let risk = if matches!(action, "delete" | "stop") || p("name") == "all" {
                Risk::High
            } else {
                Risk::Medium
            };
            ToolPlan {
                title: format!("PM2: {} {}", p("name"), action),
                preview: format!("pm2 {action} {}", quote(&p("name"))),
                risk,
                reasons: vec!["PM2 uygulamasını etkiler".into()],
            }
        }
        "manage_service" => {
            let action = arg_str(args, "action")?;
            let risk = if matches!(action, "start" | "enable") {
                Risk::Medium
            } else {
                Risk::High
            };
            ToolPlan {
                title: format!("{} servisini {action}", p("name")),
                preview: format!("sudo systemctl {action} {}", quote(&p("name"))),
                risk,
                reasons: vec!["servisi etkiler".into()],
            }
        }
        "install_packages" => {
            let pkgs: Vec<String> = args["packages"]
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            ToolPlan {
                title: format!("Paket kur: {}", pkgs.join(", ")),
                preview: format!("<paket yöneticisi> install {}", pkgs.join(" ")),
                risk: Risk::Medium,
                reasons: vec!["yazılım kurar (sudo)".into()],
            }
        }
        "create_ssh_tunnel" => ToolPlan {
            title: "SSH tüneli oluştur".into(),
            preview: format!(
                "127.0.0.1:{} → {}:{}",
                args["local_port"],
                p("dest_host"),
                args["dest_port"]
            ),
            risk: Risk::Medium,
            reasons: vec!["yerel makinede port açar".into()],
        },
        "app_action" => ToolPlan {
            title: match p("action").as_str() {
                "open_file" => "Dosyayı editörde aç".into(),
                "open_folder" => "Klasörü dosya yöneticisinde aç".into(),
                "refresh_files" => "Dosya yöneticisini yenile".into(),
                "type_in_terminal" => "Komutu terminale yaz (çalıştırmaz)".into(),
                _ => "Sayfaya geç".into(),
            },
            preview: [p("path"), p("page"), p("command")]
                .into_iter()
                .filter(|x| !x.is_empty())
                .collect::<Vec<_>>()
                .join(" "),
            // Typing into the user's shell is one Enter away from running, so it is
            // approved and reviewed like the command it contains.
            risk: if p("action") == "type_in_terminal" {
                risk::classify(&p("command")).risk.max(Risk::Medium)
            } else {
                Risk::ReadOnly
            },
            reasons: if p("action") == "type_in_terminal" {
                vec!["komutu kullanıcının terminaline yazar (Enter ile çalışır)".into()]
            } else {
                vec!["yalnızca DUI arayüzünü değiştirir".into()]
            },
        },
        "remember_note" => ToolPlan {
            title: "Sunucu notu kaydet".into(),
            preview: p("note"),
            risk: Risk::Low,
            reasons: vec!["yalnızca DUI'nin yerel veritabanına yazar".into()],
        },
        "transfer_file" => ToolPlan {
            title: if p("direction") == "upload" {
                "Dosya yükle".into()
            } else {
                "Dosya indir".into()
            },
            preview: format!("{} ⇄ {}", p("local_path"), p("remote_path")),
            risk: Risk::High,
            reasons: vec!["yerel dosya sistemine erişir".into()],
        },
        other => return Err(AppError::Validation(format!("bilinmeyen araç: {other}"))),
    })
}

fn sha256_hex(data: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    hex::encode(Sha256::digest(data))
}

/// State of a remote file before the AI writes it.
struct Snapshot {
    existed: bool,
    size: u64,
    /// Previous text, when kept.
    content: Option<String>,
    /// SHA-256 of the previous bytes, when they were read.
    sha256: Option<String>,
    skipped_reason: Option<String>,
}

async fn snapshot(s: &ServerSession, path: &str) -> AppResult<Snapshot> {
    let sftp = s.sftp().await?;
    let Ok(meta) = sftp.metadata(path.to_string()).await else {
        return Ok(Snapshot {
            existed: false,
            size: 0,
            content: None,
            sha256: None,
            skipped_reason: None,
        });
    };
    if meta.is_dir() {
        return Err(AppError::Validation("hedef bir dizin".into()));
    }
    let size = meta.size.unwrap_or(0);
    if size > MAX_BACKUP_BYTES {
        return Ok(Snapshot {
            existed: true,
            size,
            content: None,
            sha256: None,
            skipped_reason: Some(format!(
                "önceki içerik {} MB'tan büyük; yerel yedek alınmadı, geri alınamaz",
                MAX_BACKUP_BYTES / 1024 / 1024
            )),
        });
    }
    let data = sftp.read(path.to_string()).await?;
    let sha = sha256_hex(&data);
    let size = data.len() as u64;
    Ok(match String::from_utf8(data) {
        Ok(text) => Snapshot {
            existed: true,
            size,
            content: Some(text),
            sha256: Some(sha),
            skipped_reason: None,
        },
        Err(_) => Snapshot {
            existed: true,
            size,
            content: None,
            sha256: Some(sha),
            skipped_reason: Some("önceki içerik metin değil; geri alınamaz".into()),
        },
    })
}

/// What the UI shows about a step's file backup.
#[derive(Debug, Clone, Serialize, serde::Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BackupView {
    pub id: String,
    pub path: String,
    pub existed: bool,
    /// Undo is possible (content kept, not yet restored).
    pub available: bool,
    pub skipped_reason: Option<String>,
    pub restored_at: Option<String>,
}

pub fn backup_view(b: &repo::FileBackup) -> BackupView {
    BackupView {
        id: b.id.clone(),
        path: b.path.clone(),
        existed: b.existed,
        available: b.restored_at.is_none() && (!b.existed || b.content.is_some()),
        skipped_reason: b.skipped_reason.clone(),
        restored_at: b.restored_at.clone(),
    }
}

fn truncate(s: String) -> (String, bool) {
    if s.len() <= MAX_TOOL_OUTPUT {
        return (s, false);
    }
    let mut cut = MAX_TOOL_OUTPUT;
    while !s.is_char_boundary(cut) {
        cut -= 1;
    }
    (format!("{}\n…[kısaltıldı]", &s[..cut]), true)
}

/// Resolve an AI-supplied path on the server before touching it. Rejects `..`, symlinked
/// leaves and any path whose real location is more sensitive than the one that was
/// approved (the approval card was based on the lexical path).
pub(crate) async fn resolve_ai_path(
    s: &ServerSession,
    raw: &str,
    write: bool,
) -> AppResult<String> {
    validate::remote_path(raw)?;
    if raw.split('/').any(|seg| seg == "..") {
        return Err(AppError::Validation(
            "'..' içeren yollar AI araçlarında kabul edilmez".into(),
        ));
    }
    let lexical = validate::normalize_remote(raw)?;
    let sftp = s.sftp().await?;
    // Canonicalize the deepest existing ancestor, then append the not-yet-existing tail.
    let segs: Vec<&str> = lexical.split('/').filter(|x| !x.is_empty()).collect();
    let mut resolved: Option<String> = None;
    for cut in (0..segs.len()).rev() {
        let ancestor = format!("/{}", segs[..cut].join("/"));
        match sftp.canonicalize(ancestor.clone()).await {
            Ok(real) => {
                let mut p = real.to_string();
                for seg in &segs[cut..] {
                    p = sftp::join(&p, seg);
                }
                resolved = Some(p);
                break;
            }
            Err(_) => {
                if sftp.try_exists(ancestor.clone()).await.unwrap_or(true) {
                    // exists but cannot be resolved → fail closed
                    return Err(AppError::Validation(format!("{ancestor} çözümlenemedi")));
                }
            }
        }
    }
    let resolved = resolved.ok_or_else(|| AppError::Validation("yol çözümlenemedi".into()))?;
    match sftp.symlink_metadata(resolved.clone()).await {
        Ok(meta) if meta.is_symlink() => {
            return Err(AppError::Validation(format!(
                "{resolved} sembolik bağ; AI araçları bağları izlemez"
            )));
        }
        Ok(_) => {}
        Err(e) => {
            let msg = e.to_string().to_lowercase();
            let not_found = msg.contains("no such file")
                || msg.contains("not found")
                || msg.contains("nosuchfile");
            if !(write && not_found) {
                return Err(e.into());
            }
        }
    }
    let escalated = if write {
        validate::is_sensitive_write(&resolved) && !validate::is_sensitive_write(&lexical)
    } else {
        validate::is_sensitive_read(&resolved) && !validate::is_sensitive_read(&lexical)
    };
    if escalated {
        return Err(AppError::Validation(format!(
            "yol gerçekte hassas bir konuma çözülüyor ({resolved}); işlem durduruldu"
        )));
    }
    Ok(resolved)
}

/// Execute a tool. Only called after the Permission Manager allowed it.
pub async fn execute(ctx: &ToolContext, name: &str, args: &Value) -> AppResult<Value> {
    let s = &*ctx.session;
    let opts = |secs: u64| ExecOptions {
        timeout: Duration::from_secs(secs),
        cancel: Some(ctx.cancel.clone()),
        stdin: None,
    };
    Ok(match name {
        "propose_plan" => json!({ "ok": true }),
        "list_directory" => {
            let list = sftp::list_dir(s, arg_str(args, "path")?).await?;
            let items: Vec<Value> = list
                .iter()
                .take(500)
                .map(|e| json!({ "name": e.name, "type": e.kind, "size": e.size, "perm": e.permissions }))
                .collect();
            json!({ "entries": items, "total": list.len() })
        }
        "read_file" => {
            let max = args["max_bytes"].as_u64().unwrap_or(65536).min(65536) as usize;
            let path = resolve_ai_path(s, arg_str(args, "path")?, false).await?;
            let (content, truncated) = sftp::read_head(s, &path, max).await?;
            json!({ "content": content, "truncated": truncated })
        }
        "search_remote_files" => {
            let r = sftp::search(
                s,
                arg_str(args, "root")?,
                arg_str(args, "pattern")?,
                args["content"].as_bool().unwrap_or(false),
                200,
            )
            .await?;
            json!({ "matches": r })
        }
        "get_system_info" => serde_json::to_value(system::info(s).await?)?,
        "get_resource_usage" => {
            // two samples so rates are meaningful
            let _ = ctx.monitor.sample(s).await;
            tokio::time::sleep(Duration::from_millis(800)).await;
            serde_json::to_value(ctx.monitor.sample(s).await?)?
        }
        "list_processes" => {
            let n = args["limit"].as_u64().unwrap_or(25).min(200) as u32;
            serde_json::to_value(monitoring::processes(s, n).await?)?
        }
        "list_pm2_apps" => serde_json::to_value(pm2::status(s).await?)?,
        "get_pm2_logs" => {
            let (t, _) = truncate(
                pm2::logs(
                    s,
                    arg_str(args, "name")?,
                    args["lines"].as_u64().unwrap_or(100) as u32,
                    "all",
                )
                .await?,
            );
            json!({ "logs": t })
        }
        "get_service_status" => {
            json!({ "status": truncate(system::services::status(s, arg_str(args, "name")?).await?).0 })
        }
        "get_service_logs" => {
            json!({ "logs": truncate(system::services::logs(s, arg_str(args, "name")?, args["lines"].as_u64().unwrap_or(100) as u32).await?).0 })
        }
        "list_listening_ports" => serde_json::to_value(network::tools::listening(s).await?)?,
        "create_directory" => {
            sftp::mkdir_p(s, arg_str(args, "path")?).await?;
            json!({ "ok": true })
        }
        "create_file" | "write_file" => {
            let path = resolve_ai_path(s, arg_str(args, "path")?, true).await?;
            let path = path.as_str();
            let content = args["content"].as_str().unwrap_or("").to_string();
            let create = name == "create_file";
            // Keep the previous state locally so the user can undo this step.
            let snap = snapshot(s, path).await?;
            if create && snap.existed {
                return Err(AppError::Conflict(format!("{path} zaten var")));
            }
            let backup = repo::FileBackup {
                id: crate::models::new_id(),
                server_id: s.server_id.clone(),
                conversation_id: ctx.conversation_id.clone(),
                step_id: ctx.step_id.clone(),
                path: path.to_string(),
                existed: snap.existed,
                content: snap.content,
                skipped_reason: snap.skipped_reason,
                prev_size: snap.size as i64,
                ai_sha256: sha256_hex(content.as_bytes()),
                created_at: crate::models::now(),
                restored_at: None,
            };
            ctx.db.with(|c| {
                repo::backup_insert(c, &backup)?;
                repo::backup_prune(
                    c,
                    &backup.created_at,
                    repo::BACKUP_KEEP_DAYS,
                    repo::BACKUP_KEEP_MAX,
                )
            })?;
            let req = WriteRequest {
                path: path.into(),
                content,
                // When the previous content was kept, refuse to write if the file changed
                // between the backup read and the write (the backup would be stale).
                expected_sha256: snap.sha256.clone(),
                force: !create && snap.sha256.is_none(),
                backup: !create,
                create_only: create,
            };
            if create {
                let parent = sftp::parent(&validate::normalize_remote(path)?);
                let _ = sftp::mkdir_p(s, &parent).await;
            }
            let r = match sftp::write_text(s, &req).await {
                Ok(r) => r,
                Err(e) => {
                    let _ = ctx.db.with(|c| repo::backup_delete(c, &backup.id));
                    return Err(e);
                }
            };
            json!({ "ok": true, "size": r.size, "backup": r.backup_path, "_backup": backup_view(&backup) })
        }
        "remember_note" => {
            let n =
                super::notes::remember(&ctx.db, &s.server_id, args["note"].as_str().unwrap_or(""))?;
            json!({ "ok": true, "notes": n })
        }
        "execute_command" => {
            let c = arg_str(args, "command")?;
            let timeout = args["timeout_secs"].as_u64().unwrap_or(120).clamp(5, 1800);
            let script = match args["cwd"].as_str().filter(|d| !d.is_empty()) {
                Some(d) => {
                    validate::remote_path(d)?;
                    format!("cd {} && {c}", quote(d))
                }
                None => c.to_string(),
            };
            let out = if args["sudo"].as_bool().unwrap_or(false) {
                s.exec_privileged(&login_shell(&script), opts(timeout))
                    .await?
            } else {
                s.exec(&login_shell(&script), opts(timeout)).await?
            };
            let (stdout, t1) = truncate(out.stdout);
            let (stderr, t2) = truncate(out.stderr);
            json!({ "exitCode": out.exit_code, "stdout": stdout, "stderr": stderr, "truncated": t1 || t2 || out.truncated, "durationMs": out.duration_ms })
        }
        "pm2_manage" => {
            json!({ "output": truncate(pm2::action(s, arg_str(args, "name")?, arg_str(args, "action")?).await?).0 })
        }
        "manage_service" => {
            json!({ "output": system::services::action(s, arg_str(args, "name")?, arg_str(args, "action")?).await? })
        }
        "install_packages" => {
            let pkgs: Vec<String> = args["packages"]
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            let info = system::info(s).await?;
            let pm = info
                .package_manager
                .ok_or_else(|| AppError::Unsupported("paket yöneticisi algılanamadı".into()))?;
            json!({ "output": truncate(system::packages::operate(s, &pm, "install", &pkgs).await?).0 })
        }
        "create_ssh_tunnel" => {
            let local_port = args["local_port"]
                .as_u64()
                .filter(|p| *p > 0 && *p < 65536)
                .ok_or_else(|| AppError::Validation("geçersiz yerel port".into()))?
                as u16;
            let dest_port = args["dest_port"]
                .as_u64()
                .filter(|p| *p > 0 && *p < 65536)
                .ok_or_else(|| AppError::Validation("geçersiz hedef port".into()))?
                as u16;
            if !TunnelManager::local_port_free("127.0.0.1", local_port).await {
                return Err(AppError::Conflict(format!(
                    "yerel port {local_port} kullanımda"
                )));
            }
            let cfg = TunnelConfig {
                id: String::new(),
                server_id: s.server_id.clone(),
                name: args["name"].as_str().unwrap_or("AI tüneli").to_string(),
                kind: TunnelKind::Local,
                bind_host: "127.0.0.1".into(),
                bind_port: local_port,
                dest_host: Some(arg_str(args, "dest_host")?.to_string()),
                dest_port: Some(dest_port),
                auto_start: false,
                created_at: String::new(),
            };
            TunnelManager::validate(&cfg)?;
            let id = ctx.db.with(|c| tunnel_repo::upsert(c, &cfg))?;
            ctx.tunnels.start(&id).await?;
            json!({ "ok": true, "tunnelId": id, "listen": format!("127.0.0.1:{local_port}") })
        }
        "transfer_file" => {
            let local = arg_str(args, "local_path")?;
            let remote = arg_str(args, "remote_path")?;
            let ids = if arg_str(args, "direction")? == "upload" {
                ctx.transfers
                    .upload(&s.server_id, &[local.to_string()], remote)
                    .await?
            } else {
                ctx.transfers
                    .download(&s.server_id, &[remote.to_string()], local)
                    .await?
            };
            json!({ "queued": ids.len(), "note": "Aktarım kuyruğa alındı; ilerleme Dosya Yöneticisi'nde görünür." })
        }
        other => return Err(AppError::Validation(format!("bilinmeyen araç: {other}"))),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_declared_tool_has_a_plan() {
        for d in declarations() {
            let args = json!({ "path": "/tmp/x", "content": "a", "command": "ls", "name": "nginx", "action": "start", "root": "/", "pattern": "x", "packages": ["curl"], "local_port": 8080, "dest_host": "127.0.0.1", "dest_port": 80, "direction": "upload", "local_path": "/a", "remote_path": "/b", "title": "t", "steps": [], "note": "n" });
            assert!(plan(&d.name, &args).is_ok(), "{} için plan yok", d.name);
        }
    }

    #[test]
    fn command_risk_flows_through() {
        assert_eq!(
            plan("execute_command", &json!({ "command": "ls /" }))
                .unwrap()
                .risk,
            Risk::ReadOnly
        );
        assert_eq!(
            plan(
                "execute_command",
                &json!({ "command": "ls /", "sudo": true })
            )
            .unwrap()
            .risk,
            Risk::Medium
        );
        assert_eq!(
            plan("execute_command", &json!({ "command": "rm -rf /" }))
                .unwrap()
                .risk,
            Risk::Blocked
        );
        assert_eq!(
            plan(
                "write_file",
                &json!({ "path": "/etc/nginx/nginx.conf", "content": "" })
            )
            .unwrap()
            .risk,
            Risk::High
        );
        assert!(plan("nope", &json!({})).is_err());
        assert_eq!(
            plan(
                "create_file",
                &json!({ "path": "/tmp/../etc/cron.d/x", "content": "" })
            )
            .unwrap()
            .risk,
            Risk::High
        );
        assert_eq!(
            plan(
                "create_file",
                &json!({ "path": "/home/u/.ssh/authorized_keys", "content": "" })
            )
            .unwrap()
            .risk,
            Risk::High
        );
        assert_eq!(
            plan(
                "create_file",
                &json!({ "path": "/var/www/test/x.py", "content": "" })
            )
            .unwrap()
            .risk,
            Risk::Low
        );
        assert_eq!(
            plan("read_file", &json!({ "path": "/srv/app/.env" }))
                .unwrap()
                .risk,
            Risk::Medium
        );
        assert_eq!(
            plan("read_file", &json!({ "path": "/srv/app/main.py" }))
                .unwrap()
                .risk,
            Risk::ReadOnly
        );
    }
}

#[cfg(test)]
mod app_action_tests {
    use super::*;

    #[test]
    fn app_action_validates() {
        let ok =
            app_action(&json!({ "action": "open_file", "path": "/opt/x/merhaba.py" })).unwrap();
        assert_eq!(ok["path"], "/opt/x/merhaba.py");
        assert!(app_action(&json!({ "action": "open_file", "path": "rel/x" })).is_err());
        assert!(app_action(&json!({ "action": "open_page", "page": "settings" })).is_err());
        assert!(
            app_action(&json!({ "action": "type_in_terminal", "command": "ls\nrm -rf /" }))
                .is_err()
        );
        assert_eq!(
            app_action(&json!({ "action": "type_in_terminal", "command": "python3 merhaba.py" }))
                .unwrap()["command"],
            "python3 merhaba.py"
        );
        assert!(
            app_action(&json!({ "action": "type_in_terminal", "command": "ls \u{1b}[201~" }))
                .is_err()
        );
        assert!(
            app_action(&json!({ "action": "type_in_terminal", "command": "ls\u{9b}" })).is_err()
        );
        assert!(
            plan(
                "app_action",
                &json!({ "action": "type_in_terminal", "command": "ls" })
            )
            .unwrap()
            .risk
                >= Risk::Medium
        );
        assert!(app_action(&json!({ "action": "run" })).is_err());
        assert_eq!(
            plan(
                "app_action",
                &json!({ "action": "open_page", "page": "files" })
            )
            .unwrap()
            .risk,
            Risk::ReadOnly
        );
    }
}
