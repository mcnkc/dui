//! Google Gemini provider (generateContent + function calling).

use super::provider::{parse_content, AiProvider, ModelTurn, ToolDeclaration};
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

impl AiProvider for Gemini {
    async fn generate(
        &self,
        system: &str,
        contents: &[Value],
        tools: &[ToolDeclaration],
    ) -> AppResult<ModelTurn> {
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
            // Some models reject a thinking level with a bare "invalid argument", so any 400
            // while thinkingConfig is set is retried once without it.
            if status.as_u16() == 400 && body["generationConfig"].get("thinkingConfig").is_some() {
                // This model cannot turn thinking off: retry with its default.
                NO_THINKING_CONFIG.store(true, Ordering::Relaxed);
                if let Some(g) = body["generationConfig"].as_object_mut() {
                    g.remove("thinkingConfig");
                }
                attempt -= 1;
                continue;
            }
            if !status.is_success() {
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
                log::warn!("Gemini {} yanıtı: {v}", status.as_u16());
                let extra = if detail.is_empty() {
                    String::new()
                } else {
                    format!(" ({})", detail.join("; "))
                };
                return Err(AppError::Ai(format!(
                    "Gemini {}: {msg}{extra}",
                    status.as_u16()
                )));
            }
            let cand = &v["candidates"][0];
            let content = cand["content"].clone();
            if content.is_null() {
                let reason = cand["finishReason"]
                    .as_str()
                    .or(v["promptFeedback"]["blockReason"].as_str())
                    .unwrap_or("boş yanıt");
                return Err(AppError::Ai(format!("model yanıt üretmedi ({reason})")));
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
            });
        }
    }
}
