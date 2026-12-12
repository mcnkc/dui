//! Google Gemini provider (generateContent + function calling).

use super::provider::{parse_content, AiProvider, ModelTurn, ToolDeclaration, Usage};
use super::stream::{Assembler, SseParser};
use crate::core::error::{AppError, AppResult};
use serde_json::{json, Value};
use std::time::Duration;

/// Centralised model configuration. The first available model is used; aliases track
/// Google's current recommended model so users never have to pick one.
/// Lite first: with minimal thinking it answers a tool-calling turn in ~0.5 s, while Flash
/// takes 10-30 s. Measured 2026-12; the 2.5 models are closed to new keys.
pub const MODEL_CANDIDATES: &[&str] = &[
    "gemini-flash-lite-latest",
    "gemini-3.5-flash-lite",
    "gemini-flash-latest",
];

/// One pooled HTTPS client for every request: keeps TLS connections warm between turns.
static CLIENT: once_cell::sync::Lazy<reqwest::Client> = once_cell::sync::Lazy::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .pool_idle_timeout(Duration::from_secs(90))
        .build()
        .unwrap_or_default()
});

/// Set when the model rejects `thinkingConfig`; later requests then omit it.
/// inputTokenLimit per model, filled by `resolve_model` (for the context gauge).
static LIMITS: once_cell::sync::Lazy<std::sync::Mutex<std::collections::HashMap<String, u64>>> =
    once_cell::sync::Lazy::new(Default::default);

static NO_THINKING_CONFIG: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);
const BASE: &str = "https://generativelanguage.googleapis.com/v1beta";

pub struct Gemini {
    client: reqwest::Client,
    api_key: String,
    model: String,
}

impl Gemini {
    pub fn new(api_key: String, model: String) -> Self {
        Self {
            client: CLIENT.clone(),

            api_key,
            model,
        }
    }

    pub fn model(&self) -> &str {
        &self.model
    }

    /// Input token limit of a model, as reported when it was resolved.
    pub fn input_limit(model: &str) -> Option<u64> {
        LIMITS.lock().ok()?.get(model).copied()
    }

    /// Validate the key and pick the first model it can access.
    pub async fn resolve_model(api_key: &str) -> AppResult<String> {
        let mut last = String::new();
        for m in MODEL_CANDIDATES {
            let res = CLIENT
                .get(format!("{BASE}/models/{m}"))
                .timeout(Duration::from_secs(20))
                .header("x-goog-api-key", api_key)
                .send()
                .await?;
            let status = res.status();
            if status.is_success() {
                let info: Value = res.json().await.unwrap_or(Value::Null);
                if let (Some(limit), Ok(mut l)) = (info["inputTokenLimit"].as_u64(), LIMITS.lock())
                {
                    l.insert((*m).to_string(), limit);
                }
                return Ok((*m).to_string());
            }
            let body: Value = res.json().await.unwrap_or(Value::Null);
            last = body["error"]["message"]
                .as_str()
                .unwrap_or(status.as_str())
                .to_string();
            if status.as_u16() == 400 || status.as_u16() == 401 || status.as_u16() == 403 {
                return Err(AppError::Ai(format!(
                    "API anahtarı geçersiz veya yetkisiz: {last}"
                )));
            }
        }
        Err(AppError::Ai(format!(
            "kullanılabilir Gemini modeli bulunamadı: {last}"
        )))
    }
}

impl Gemini {
    /// One stateless request whose answer must match `schema` (structured JSON output).
    /// No tools, no history: used for the independent safety review.
    pub async fn generate_json(
        &self,
        system: &str,
        prompt: &str,
        schema: Value,
    ) -> AppResult<Value> {
        use std::sync::atomic::Ordering;
        let mut body = json!({
            "systemInstruction": { "parts": [{ "text": system }] },
            "contents": [{ "role": "user", "parts": [{ "text": prompt }] }],
            "generationConfig": {
                "temperature": 0,
                "responseMimeType": "application/json",
                "responseSchema": schema
            }
        });
        if !NO_THINKING_CONFIG.load(Ordering::Relaxed) {
            body["generationConfig"]["thinkingConfig"] = json!({ "thinkingLevel": "minimal" });
        }
        let url = format!("{BASE}/models/{}:generateContent", self.model);
        for attempt in 0..3 {
            let res = self
                .client
                .post(&url)
                .header("x-goog-api-key", &self.api_key)
                .timeout(Duration::from_secs(30))
                .json(&body)
                .send()
                .await?;
            let status = res.status();
            let v: Value = res.json().await.unwrap_or(Value::Null);
            if status.as_u16() == 400 && body["generationConfig"].get("thinkingConfig").is_some() {
                NO_THINKING_CONFIG.store(true, Ordering::Relaxed);
                if let Some(g) = body["generationConfig"].as_object_mut() {
                    g.remove("thinkingConfig");
                }
                continue;
            }
            if (status.as_u16() == 429 || status.as_u16() >= 500) && attempt < 2 {
                tokio::time::sleep(Duration::from_millis(800)).await;
                continue;
            }
            if !status.is_success() {
                let msg = v["error"]["message"].as_str().unwrap_or("bilinmeyen hata");
                return Err(AppError::Ai(format!("Gemini {}: {msg}", status.as_u16())));
            }
            let text: String = v["candidates"][0]["content"]["parts"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|p| p["text"].as_str())
                .collect();
            return serde_json::from_str(&text)
                .map_err(|e| AppError::Ai(format!("inceleme yanıtı çözümlenemedi: {e}")));
        }
        Err(AppError::Ai("inceleme isteği tamamlanamadı".into()))
    }
}

/// Request body for a chat turn (shared by the streaming and non-streaming calls).
fn chat_body(system: &str, contents: &[Value], tools: &[ToolDeclaration]) -> Value {
    use std::sync::atomic::Ordering;
    let mut body = json!({
        "systemInstruction": { "parts": [{ "text": system }] },
        "contents": contents,
        "tools": [{ "functionDeclarations": tools }],
        "toolConfig": { "functionCallingConfig": { "mode": "AUTO" } },
        "generationConfig": { "temperature": 0.2 }
    });
    // Thinking adds seconds per turn; tool selection here does not need it.
    // Gemini 3 takes thinkingLevel; "minimal" is the fastest the Lite models accept.
    if !NO_THINKING_CONFIG.load(Ordering::Relaxed) {
        body["generationConfig"]["thinkingConfig"] = json!({ "thinkingLevel": "minimal" });
    }
    body
}

/// Some models reject a thinking level with a bare "invalid argument", so any 400 while
/// thinkingConfig is set is retried once without it. Returns true when it was dropped.
fn drop_thinking_on_400(status: u16, body: &mut Value) -> bool {
    use std::sync::atomic::Ordering;
    if status == 400 && body["generationConfig"].get("thinkingConfig").is_some() {
        // This model cannot turn thinking off: retry with its default.
        NO_THINKING_CONFIG.store(true, Ordering::Relaxed);
        if let Some(g) = body["generationConfig"].as_object_mut() {
            g.remove("thinkingConfig");
        }
        return true;
    }
    false
}

fn api_error(status: u16, v: &Value) -> AppError {
    let msg = v["error"]["message"].as_str().unwrap_or("bilinmeyen hata");
    // "invalid argument" alone is useless: append which field Google rejected.
    let detail: Vec<String> = v["error"]["details"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|d| d["fieldViolations"].as_array().cloned().unwrap_or_default())
        .filter_map(|f| {
            let field = f["field"].as_str().unwrap_or("");
            let desc = f["description"].as_str().unwrap_or("");
            (!field.is_empty() || !desc.is_empty()).then(|| format!("{field}: {desc}"))
        })
        .collect();
    log::warn!("Gemini {status} yanıtı: {v}");
    let extra = if detail.is_empty() {
        String::new()
    } else {
        format!(" ({})", detail.join("; "))
    };
    AppError::Ai(format!("Gemini {status}: {msg}{extra}"))
}

fn empty_answer(finish: Option<&str>, block: Option<&str>) -> AppError {
    let reason = finish.or(block).unwrap_or("boş yanıt");
    AppError::Ai(format!("model yanıt üretmedi ({reason})"))
}

impl Gemini {
    /// Streaming chat turn (`streamGenerateContent?alt=sse`). `on_text` receives visible
    /// text as it arrives. The returned content has the same structure as `generate`.
    /// If the stream fails before any text was shown, falls back to `generate`, which
    /// keeps the usual retry behaviour.
    pub async fn generate_stream<F: FnMut(&str) + Send>(
        &self,
        system: &str,
        contents: &[Value],
        tools: &[ToolDeclaration],
        mut on_text: F,
    ) -> AppResult<ModelTurn> {
        let mut shown = false;
        match self
            .stream_once(system, contents, tools, &mut on_text, &mut shown)
            .await
        {
            Ok(t) => Ok(t),
            Err(e) if !shown => {
                log::warn!("Gemini akışı başarısız, normal isteğe dönülüyor: {e}");
                self.generate(system, contents, tools).await
            }
            Err(e) => Err(e),
        }
    }

    async fn stream_once<F: FnMut(&str) + Send>(
        &self,
        system: &str,
        contents: &[Value],
        tools: &[ToolDeclaration],
        on_text: &mut F,
        shown: &mut bool,
    ) -> AppResult<ModelTurn> {
        let mut body = chat_body(system, contents, tools);
        let url = format!("{BASE}/models/{}:streamGenerateContent?alt=sse", self.model);
        let mut res = loop {
            let res = self
                .client
                .post(&url)
                .header("x-goog-api-key", &self.api_key)
                .json(&body)
                .send()
                .await?;
            let status = res.status().as_u16();
            if res.status().is_success() {
                break res;
            }
            let v: Value = res.json().await.unwrap_or(Value::Null);
            if drop_thinking_on_400(status, &mut body) {
                continue;
            }
            return Err(api_error(status, &v));
        };
        let mut parser = SseParser::default();
        let mut asm = Assembler::default();
        let mut handle = |data: String, asm: &mut Assembler| -> AppResult<()> {
            let chunk: Value = serde_json::from_str(&data)
                .map_err(|e| AppError::Ai(format!("akış parçası çözümlenemedi: {e}")))?;
            if chunk.get("error").is_some() {
                let code = chunk["error"]["code"].as_u64().unwrap_or(500) as u16;
                return Err(api_error(code, &chunk));
            }
            let delta = asm.push(&chunk);
            if !delta.is_empty() {
                *shown = true;
                on_text(&delta);
            }
            Ok(())
        };
        while let Some(bytes) = res.chunk().await? {
            for data in parser.push(&bytes) {
                handle(data, &mut asm)?;
            }
        }
        if let Some(data) = parser.finish() {
            handle(data, &mut asm)?;
        }
        let content = asm.content().ok_or_else(|| {
            empty_answer(asm.finish_reason.as_deref(), asm.block_reason.as_deref())
        })?;
        let (text, calls) = parse_content(&content);
        Ok(ModelTurn {
            content,
            text,
            calls,
            usage: asm.usage.as_ref().and_then(Usage::from_gemini),
            model_version: asm.model_version.clone(),
        })
    }
}

impl AiProvider for Gemini {
    async fn generate(
        &self,
        system: &str,
        contents: &[Value],
        tools: &[ToolDeclaration],
    ) -> AppResult<ModelTurn> {
        let mut body = chat_body(system, contents, tools);
        let url = format!("{BASE}/models/{}:generateContent", self.model);
        let mut attempt = 0;
        loop {
            attempt += 1;
            let res = self
                .client
                .post(&url)
                .header("x-goog-api-key", &self.api_key)
                .json(&body)
                .send()
                .await?;
            let status = res.status();
            let v: Value = res.json().await.unwrap_or(Value::Null);
            if (status.as_u16() == 429 || status.as_u16() >= 500) && attempt < 3 {
                tokio::time::sleep(Duration::from_secs(2u64.pow(attempt))).await;
                continue;
            }
            if drop_thinking_on_400(status.as_u16(), &mut body) {
                attempt -= 1;
                continue;
            }
            if !status.is_success() {
                return Err(api_error(status.as_u16(), &v));
            }
            let cand = &v["candidates"][0];
            let content = cand["content"].clone();
            if content.is_null() {
                return Err(empty_answer(
                    cand["finishReason"].as_str(),
                    v["promptFeedback"]["blockReason"].as_str(),
                ));
            }
            let mut content = content;
            if content.get("role").is_none() {
                content["role"] = json!("model");
            }
            let (text, calls) = parse_content(&content);
            return Ok(ModelTurn {
                content,
                text,
                calls,
                usage: Usage::from_gemini(&v["usageMetadata"]),
                model_version: v["modelVersion"].as_str().map(str::to_owned),
            });
        }
    }
}
