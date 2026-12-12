//! DUI AI: agentic assistant. Gemini plans and requests tools; Rust classifies risk,
//! enforces the per-server permission mode, waits for approvals and executes.

pub mod gemini;
pub mod permissions;
pub mod provider;
pub mod review;
pub mod tools;

use crate::core::audit::{self, Audit};
use crate::core::error::{AppError, AppResult};
use crate::core::events::{SharedEmitter, AI_EVENT};
use crate::database::repo::{ai as repo, servers};
use crate::database::Db;
use crate::models::{new_id, AiMode};
use crate::monitoring::Monitor;
use crate::network::TunnelManager;
use crate::security::secrets;
use crate::sftp::TransferManager;
use crate::ssh::ConnectionManager;
use permissions::Decision;
use provider::AiProvider;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

const MAX_ITERATIONS: usize = 24;
const TOOL_TIMEOUT: Duration = Duration::from_secs(1900);
const CONTEXT_MARK: &str = "<<DUI_CONTEXT>>";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Approval {
    pub approve: bool,
    /// For critical steps: the server name typed by the user.
    pub confirmation: Option<String>,
}

struct Pending {
    tx: oneshot::Sender<Approval>,
    conversation_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StepView {
    pub id: String,
    pub tool: String,
    pub title: String,
    pub preview: String,
    pub risk: crate::security::risk::Risk,
    pub reasons: Vec<String>,
    /// pending | awaiting | running | done | error | denied | blocked
    pub status: String,
    pub decision: Option<Decision>,
    pub result: Option<String>,
    /// Independent safety review, when one ran for this step.
    pub review: Option<review::Review>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TranscriptItem {
    User { text: String },
    Assistant { text: String },
    Plan { title: String, steps: Vec<String> },
    Step { step: Box<StepView> },
}

pub struct AiService {
    db: Arc<Db>,
    emitter: SharedEmitter,
    conn: Arc<ConnectionManager>,
    monitor: Arc<Monitor>,
    transfers: Arc<TransferManager>,
    tunnels: Arc<TunnelManager>,
    pending: Mutex<HashMap<String, Pending>>,
    runs: Mutex<HashMap<String, CancellationToken>>,
    model: tokio::sync::Mutex<Option<String>>,
    sys_cache: Mutex<HashMap<String, String>>,
}

impl AiService {
    pub fn new(
        db: Arc<Db>,
        emitter: SharedEmitter,
        conn: Arc<ConnectionManager>,
        monitor: Arc<Monitor>,
        transfers: Arc<TransferManager>,
        tunnels: Arc<TunnelManager>,
    ) -> Arc<Self> {
        Arc::new(Self {
            db,
            emitter,
            conn,
            monitor,
            transfers,
            tunnels,
            pending: Mutex::new(HashMap::new()),
            runs: Mutex::new(HashMap::new()),
            model: tokio::sync::Mutex::new(None),
            sys_cache: Mutex::new(HashMap::new()),
        })
    }

    fn emit(&self, conversation_id: &str, payload: Value) {
        let mut p = payload;
        p["conversationId"] = json!(conversation_id);
        self.emitter.emit(AI_EVENT, p);
    }

    pub fn api_key() -> AppResult<String> {
        secrets::get(secrets::GEMINI_ACCOUNT)?
            .filter(|k| !k.is_empty())
            .ok_or_else(|| {
                AppError::Ai("Gemini API anahtarı yapılandırılmamış (Ayarlar → DUI AI)".into())
            })
    }

    /// Store a new key after validating it. Returns the model that will be used.
    pub async fn set_api_key(&self, key: &str) -> AppResult<String> {
        let key = key.trim();
        if key.is_empty() {
            secrets::delete(secrets::GEMINI_ACCOUNT)?;
            *self.model.lock().await = None;
            return Ok(String::new());
        }
        let model = gemini::Gemini::resolve_model(key).await?;
        secrets::set(secrets::GEMINI_ACCOUNT, key)?;
        *self.model.lock().await = Some(model.clone());
        Ok(model)
    }

    pub async fn test(&self) -> AppResult<String> {
        let key = Self::api_key()?;
        let model = gemini::Gemini::resolve_model(&key).await?;
        *self.model.lock().await = Some(model.clone());
        Ok(model)
    }

    async fn provider(&self) -> AppResult<gemini::Gemini> {
        let key = Self::api_key()?;
        let mut m = self.model.lock().await;
        if m.is_none() {
            *m = Some(gemini::Gemini::resolve_model(&key).await?);
        }
        Ok(gemini::Gemini::new(key, m.clone().unwrap_or_default()))
    }

    pub fn is_running(&self, conversation_id: &str) -> bool {
        self.runs
            .lock()
            .map(|r| r.contains_key(conversation_id))
            .unwrap_or(false)
    }

    /// Start a turn. Returns the conversation id immediately; progress arrives as events.
    pub fn send(
        self: &Arc<Self>,
        conversation_id: Option<String>,
        server_id: String,
        text: String,
        context: Option<String>,
    ) -> AppResult<String> {
        if text.trim().is_empty() {
            return Err(AppError::Validation("mesaj boş".into()));
        }
        let conv = match conversation_id {
            Some(id) if self.db.with(|c| repo::exists(c, &id))? => id,
            _ => {
                let id = new_id();
                let title: String = text.trim().chars().take(60).collect();
                self.db
                    .with(|c| repo::create(c, &id, Some(&server_id), &title))?;
                id
            }
        };
        let token = CancellationToken::new();
        {
            let mut runs = self
                .runs
                .lock()
                .map_err(|_| AppError::Internal("kilit".into()))?;
            if runs.contains_key(&conv) {
                return Err(AppError::Conflict(
                    "bu sohbette bir görev zaten çalışıyor".into(),
                ));
            }
            runs.insert(conv.clone(), token.clone());
        }
        let this = self.clone();
        let cid = conv.clone();
        tokio::spawn(async move {
            this.emit(&cid, json!({ "type": "turnStarted" }));
            let res = this
                .run_turn(&cid, &server_id, &text, context.as_deref(), &token)
                .await;
            let status = match &res {
                Ok(()) => "done",
                Err(AppError::Cancelled) => "cancelled",
                Err(e) => {
                    this.emit(&cid, json!({ "type": "error", "message": e.to_string() }));
                    "error"
                }
            };
            if let Ok(mut r) = this.runs.lock() {
                r.remove(&cid);
            }
            // Drop approvals that are still waiting for this conversation.
            if let Ok(mut p) = this.pending.lock() {
                p.retain(|_, v| v.conversation_id != cid);
            }
            this.emit(&cid, json!({ "type": "turnFinished", "status": status }));
        });
        Ok(conv)
    }

    pub fn cancel(&self, conversation_id: &str) {
        if let Some(t) = self
            .runs
            .lock()
            .ok()
            .and_then(|r| r.get(conversation_id).cloned())
        {
            t.cancel();
        }
    }

    pub fn respond(&self, step_id: &str, approval: Approval) -> AppResult<()> {
        let p = self
            .pending
            .lock()
            .map_err(|_| AppError::Internal("kilit".into()))?
            .remove(step_id);
        match p {
            Some(p) => {
                let _ = p.tx.send(approval);
                Ok(())
            }
            None => Err(AppError::NotFound("onay bekleyen adım".into())),
        }
    }

    async fn system_prompt(
        &self,
        server_id: &str,
        mode: AiMode,
        server_name: &str,
        username: &str,
    ) -> String {
        let cached = self
            .sys_cache
            .lock()
            .ok()
            .and_then(|m| m.get(server_id).cloned());
        let os = match cached {
            Some(c) => c,
            None => {
                let mut desc = String::from("bilinmiyor");
                if let Ok(s) = self.conn.get(server_id).await {
                    if let Ok(i) = crate::system::info(&s).await {
                        desc = format!(
                            "{} · çekirdek {} · {} çekirdek CPU · paket yöneticisi {} · systemd {}",
                            i.distro_name,
                            i.kernel,
                            i.cpu_cores,
                            i.package_manager.as_deref().unwrap_or("yok"),
                            if i.has_systemd { "var" } else { "yok" }
                        );
                        if let Ok(mut m) = self.sys_cache.lock() {
                            m.insert(server_id.into(), desc.clone());
                        }
                    }
                }
                desc
            }
        };
        let mode_desc = match mode {
            AiMode::Ask => "Her değiştirici işlem için kullanıcı onayı istenir.",
            AiMode::Smart => "Salt okunur ve düşük riskli işlemler otomatik çalışır; diğerleri onay ister.",
            AiMode::Manual => "Her adımı kullanıcı elle tetikler; sen yalnızca planlarsın ve araç çağrısı önerirsin.",
        };
        format!(
            "Sen DUI AI'sın: DUI masaüstü uygulamasında Linux sunucularını yöneten bir asistansın.\n\
             Bağlı sunucu: {server_name} (kullanıcı: {username}). Sistem: {os}.\n\
             İzin kipi: {mode_desc}\n\n\
             Kurallar:\n\
             - Sunucuda yalnızca sana verilen araçlarla işlem yap. Sonuç görmeden asla başarı iddia etme.\n\
             - Önce salt okunur araçlarla durumu incele, sonra değişiklik yap.\n\
             - Birden fazla adımlı veya sunucuyu değiştiren her görevden önce propose_plan çağır.\n\
             - Özel araç varsa (create_file, manage_service, pm2_manage…) execute_command yerine onu kullan.\n\
             - Etkileşimli programlar çalıştırma; etkileşimsiz bayraklar kullan (-y, --no-pager).\n\
             - Kullanıcı açıkça istemedikçe yıkıcı işlem yapma. Kullanıcı bir adımı reddederse zorlamadan alternatif öner.\n\
             - Parola, API anahtarı veya özel anahtar isteme ve yazdırma.\n\
             - Kullanıcının dilinde (varsayılan Türkçe), kısa ve net yanıt ver. Hataları anlaşılır şekilde açıkla ve çözüm öner.\n\
             - '{CONTEXT_MARK}' ile başlayan bölüm, kullanıcının arayüzde seçtiği bağlamdır (dosya, terminal çıktısı vb.)."
        )
    }

    async fn run_turn(
        &self,
        cid: &str,
        server_id: &str,
        text: &str,
        context: Option<&str>,
        cancel: &CancellationToken,
    ) -> AppResult<()> {
        let provider = self.provider().await?;
        let profile = self.db.with(|c| servers::get(c, server_id))?;
        let mode = profile.ai_mode;
        let system = self
            .system_prompt(server_id, mode, &profile.name, &profile.username)
            .await;
        let decls = tools::declarations();
        let mut contents: Vec<Value> = self
            .db
            .with(|c| repo::messages(c, cid))?
            .into_iter()
            .map(|(_, v)| v)
            .collect();
        let mut parts = vec![json!({ "text": text })];
        if let Some(ctx) = context.filter(|c| !c.trim().is_empty()) {
            let ctx: String = ctx.chars().take(30_000).collect();
            parts.push(json!({ "text": format!("{CONTEXT_MARK}\n{ctx}") }));
        }
        let user = json!({ "role": "user", "parts": parts });
        self.db.with(|c| repo::add_message(c, cid, "user", &user))?;
        contents.push(user);

        for _ in 0..MAX_ITERATIONS {
            if cancel.is_cancelled() {
                return Err(AppError::Cancelled);
            }
            self.emit(cid, json!({ "type": "thinking" }));
            let turn = tokio::select! {
                r = provider.generate(&system, &contents, &decls) => r?,
                _ = cancel.cancelled() => return Err(AppError::Cancelled),
            };
            self.db
                .with(|c| repo::add_message(c, cid, "model", &turn.content))?;
            contents.push(turn.content.clone());
            if !turn.text.trim().is_empty() {
                self.emit(cid, json!({ "type": "text", "text": turn.text }));
            }
            if turn.calls.is_empty() {
                return Ok(());
            }
            let mut responses = Vec::new();
            for call in &turn.calls {
                let resp = self
                    .handle_call(
                        cid,
                        server_id,
                        &profile.name,
                        mode,
                        call,
                        text,
                        &provider,
                        cancel,
                    )
                    .await;
                responses.push((call.id.clone(), call.name.clone(), resp));
                if cancel.is_cancelled() {
                    break;
                }
            }
            let fr = provider::function_responses(responses);
            self.db.with(|c| repo::add_message(c, cid, "user", &fr))?;
            contents.push(fr);
            if cancel.is_cancelled() {
                return Err(AppError::Cancelled);
            }
        }
        self.emit(cid, json!({ "type": "text", "text": "Adım sınırına ulaşıldı; görevi daha küçük parçalara bölmeyi deneyin." }));
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn handle_call(
        &self,
        cid: &str,
        server_id: &str,
        server_name: &str,
        mode: AiMode,
        call: &provider::FunctionCall,
        user_request: &str,
        gemini: &gemini::Gemini,
        cancel: &CancellationToken,
    ) -> Value {
        if call.name == "propose_plan" {
            let steps: Vec<String> = call.args["steps"]
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            self.emit(
                cid,
                json!({ "type": "plan", "title": call.args["title"], "steps": steps }),
            );
            return json!({ "ok": true, "note": "Plan kullanıcıya gösterildi; adımları araçlarla yürüt." });
        }
        let id = new_id();
        let plan = match tools::plan(&call.name, &call.args) {
            Ok(p) => p,
            Err(e) => return json!({ "error": e.to_string() }),
        };
        let mut decision = permissions::decide(mode, plan.risk);
        let mut view = StepView {
            id: id.clone(),
            tool: call.name.clone(),
            title: plan.title.clone(),
            preview: plan.preview.clone(),
            risk: plan.risk,
            reasons: plan.reasons.clone(),
            status: "pending".into(),
            decision: Some(decision),
            result: None,
            review: None,
        };
        let meta = |v: &StepView| json!({ "id": v.id, "tool": v.tool, "title": v.title, "preview": v.preview, "risk": v.risk, "reasons": v.reasons, "status": v.status, "result": v.result, "review": v.review });

        if decision == Decision::Block {
            view.status = "blocked".into();
            self.emit(cid, json!({ "type": "step", "step": view }));
            self.audit_ai(server_id, &plan.title, &plan.preview, "blocked");
            return json!({ "error": format!("DUI bu işlemi güvenlik nedeniyle engelledi: {}", plan.reasons.join(", ")), "_dui": meta(&view) });
        }
        // Second opinion from a separate, stateless model call. It can only raise the bar.
        let (review_on, threshold) = self.review_settings();
        if review_on && decision != Decision::Manual && review::should_review(&call.name) {
            view.status = "reviewing".into();
            self.emit(cid, json!({ "type": "step", "step": view }));
            let prompt = review::prompt(
                user_request,
                &call.name,
                &plan.preview,
                &call.args,
                plan.risk,
                &plan.reasons,
                server_name,
            );
            let r = tokio::select! {
                r = review::run(gemini, &prompt) => r,
                _ = cancel.cancelled() => {
                    view.status = "denied".into();
                    self.emit(cid, json!({ "type": "step", "step": view }));
                    return json!({ "denied": true, "message": "İptal edildi.", "_dui": meta(&view) });
                }
            };
            decision = review::escalate(decision, &r, threshold);
            view.decision = Some(decision);
            view.review = Some(r);
        }
        if decision != Decision::Auto {
            view.status = "awaiting".into();
            let (tx, rx) = oneshot::channel();
            if let Ok(mut p) = self.pending.lock() {
                p.insert(
                    id.clone(),
                    Pending {
                        tx,
                        conversation_id: cid.to_string(),
                    },
                );
            }
            self.emit(cid, json!({ "type": "step", "step": view }));
            let answer = tokio::select! {
                a = rx => a.ok(),
                _ = cancel.cancelled() => None,
            };
            let approved = match &answer {
                Some(a) if a.approve && decision == Decision::Confirm => {
                    a.confirmation.as_deref().map(str::trim) == Some(server_name)
                }
                Some(a) => a.approve,
                None => false,
            };
            if !approved {
                view.status = "denied".into();
                self.emit(cid, json!({ "type": "step", "step": view }));
                self.audit_ai(server_id, &plan.title, &plan.preview, "denied");
                return json!({ "denied": true, "message": "Kullanıcı bu adımı reddetti; hiçbir değişiklik yapılmadı.", "_dui": meta(&view) });
            }
        }
        view.status = "running".into();
        self.emit(cid, json!({ "type": "step", "step": view }));
        let result = match self.conn.get(server_id).await {
            Err(e) => Err(e),
            Ok(session) => {
                let ctx = tools::ToolContext {
                    session,
                    db: self.db.clone(),
                    monitor: self.monitor.clone(),
                    transfers: self.transfers.clone(),
                    tunnels: self.tunnels.clone(),
                    cancel: cancel.clone(),
                };
                match tokio::time::timeout(
                    TOOL_TIMEOUT,
                    tools::execute(&ctx, &call.name, &call.args),
                )
                .await
                {
                    Ok(r) => r,
                    Err(_) => Err(AppError::Timeout),
                }
            }
        };
        match result {
            Ok(v) => {
                let failed = v["exitCode"].as_i64().map(|c| c != 0).unwrap_or(false);
                view.status = if failed {
                    "error".into()
                } else {
                    "done".into()
                };
                view.result = Some(summarize(&v));
                self.emit(cid, json!({ "type": "step", "step": view }));
                if plan.risk != crate::security::risk::Risk::ReadOnly {
                    self.audit_ai(
                        server_id,
                        &plan.title,
                        &plan.preview,
                        if failed { "error" } else { "ok" },
                    );
                }
                let mut v = v;
                v["_dui"] = meta(&view);
                v
            }
            Err(e) => {
                view.status = "error".into();
                view.result = Some(e.to_string());
                self.emit(cid, json!({ "type": "step", "step": view }));
                if plan.risk != crate::security::risk::Risk::ReadOnly {
                    self.audit_ai(server_id, &plan.title, &plan.preview, "error");
                }
                json!({ "error": e.to_string(), "_dui": meta(&view) })
            }
        }
    }

    /// (enabled, threshold) from settings `ai.review.enabled` / `ai.review.threshold`.
    fn review_settings(&self) -> (bool, u8) {
        use crate::database::repo::settings;
        let get = |k: &str| self.db.with(|c| settings::get(c, k)).ok().flatten();
        let enabled = get("ai.review.enabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);
        let threshold = get("ai.review.threshold")
            .and_then(|v| v.as_u64())
            .map(|n| n.min(100) as u8)
            .unwrap_or(review::DEFAULT_THRESHOLD);
        (enabled, threshold)
    }

    fn audit_ai(&self, server_id: &str, title: &str, preview: &str, status: &str) {
        let detail: String = preview.chars().take(500).collect();
        audit::record(
            &self.db,
            &self.emitter,
            Audit {
                server_id: Some(server_id),
                category: "ai",
                action: title,
                detail: Some(&detail),
                status,
                actor: "ai",
            },
        );
    }

    pub fn transcript(&self, conversation_id: &str) -> AppResult<Vec<TranscriptItem>> {
        let msgs = self.db.with(|c| repo::messages(c, conversation_id))?;
        Ok(build_transcript(&msgs))
    }
}

fn summarize(v: &Value) -> String {
    if let Some(code) = v["exitCode"].as_i64() {
        let out = v["stdout"].as_str().unwrap_or("");
        let err = v["stderr"].as_str().unwrap_or("");
        let body = if out.trim().is_empty() { err } else { out };
        let tail: String = body
            .lines()
            .rev()
            .take(6)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join("\n");
        return format!(
            "çıkış kodu {code}{}",
            if tail.is_empty() {
                String::new()
            } else {
                format!("\n{tail}")
            }
        );
    }
    if let Some(o) = v["output"].as_str() {
        return o
            .lines()
            .rev()
            .take(4)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join("\n");
    }
    if v["ok"].as_bool() == Some(true) {
        return "tamamlandı".into();
    }
    let s = v.to_string();
    s.chars().take(200).collect()
}

pub fn build_transcript(msgs: &[(String, Value)]) -> Vec<TranscriptItem> {
    let mut out = Vec::new();
    for (role, content) in msgs {
        let Some(parts) = content["parts"].as_array() else {
            continue;
        };
        for p in parts {
            if role == "user" {
                if let Some(t) = p["text"].as_str() {
                    if !t.starts_with(CONTEXT_MARK) {
                        out.push(TranscriptItem::User {
                            text: t.to_string(),
                        });
                    }
                }
                if let Some(meta) = p["functionResponse"]["response"].get("_dui") {
                    if let Ok(mut step) = serde_json::from_value::<StepViewDe>(meta.clone()) {
                        if step.status == "running"
                            || step.status == "awaiting"
                            || step.status == "pending"
                        {
                            step.status = "error".into();
                        }
                        out.push(TranscriptItem::Step {
                            step: Box::new(step.into()),
                        });
                    }
                }
            } else {
                if p["thought"].as_bool() == Some(true) {
                    continue;
                }
                if let Some(t) = p["text"].as_str().filter(|t| !t.trim().is_empty()) {
                    out.push(TranscriptItem::Assistant {
                        text: t.to_string(),
                    });
                }
                if p["functionCall"]["name"].as_str() == Some("propose_plan") {
                    let a = &p["functionCall"]["args"];
                    out.push(TranscriptItem::Plan {
                        title: a["title"].as_str().unwrap_or_default().into(),
                        steps: a["steps"]
                            .as_array()
                            .map(|x| {
                                x.iter()
                                    .filter_map(|v| v.as_str().map(str::to_owned))
                                    .collect()
                            })
                            .unwrap_or_default(),
                    });
                }
            }
        }
    }
    out
}

#[derive(Deserialize)]
struct StepViewDe {
    id: String,
    tool: String,
    title: String,
    preview: String,
    risk: crate::security::risk::Risk,
    #[serde(default)]
    reasons: Vec<String>,
    status: String,
    result: Option<String>,
    #[serde(default)]
    review: Option<review::Review>,
}

impl From<StepViewDe> for StepView {
    fn from(s: StepViewDe) -> Self {
        StepView {
            id: s.id,
            tool: s.tool,
            title: s.title,
            preview: s.preview,
            risk: s.risk,
            reasons: s.reasons,
            status: s.status,
            decision: None,
            result: s.result,
            review: s.review,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transcript_from_history() {
        let msgs = vec![
            (
                "user".to_string(),
                json!({"role":"user","parts":[{"text":"nginx'i kontrol et"},{"text":format!("{CONTEXT_MARK}\nfoo")}]}),
            ),
            (
                "model".to_string(),
                json!({"role":"model","parts":[{"text":"Plan:"},{"functionCall":{"name":"propose_plan","args":{"title":"Kontrol","steps":["a","b"]}}}]}),
            ),
            (
                "user".to_string(),
                json!({"role":"user","parts":[{"functionResponse":{"name":"execute_command","response":{"exitCode":0,"_dui":{"id":"1","tool":"execute_command","title":"Komut","preview":"ls","risk":"readOnly","status":"done","result":"ok"}}}}]}),
            ),
            (
                "model".to_string(),
                json!({"role":"model","parts":[{"text":"Bitti."}]}),
            ),
        ];
        let t = build_transcript(&msgs);
        assert_eq!(t.len(), 5);
        assert!(matches!(&t[0], TranscriptItem::User { text } if text == "nginx'i kontrol et"));
        assert!(matches!(&t[2], TranscriptItem::Plan { steps, .. } if steps.len() == 2));
        assert!(matches!(&t[3], TranscriptItem::Step { step } if step.status == "done"));
    }
}
