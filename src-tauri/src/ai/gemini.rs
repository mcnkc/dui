//! Google Gemini provider (generateContent + function calling).

use super::provider::{parse_content, AiProvider, ModelTurn, ToolDeclaration};
use crate::core::error::{AppError, AppResult};
use serde_json::{json, Value};
use std::time::Duration;

/// Centralised model configuration. The first available model is used; aliases track
/// Google's current recommended model so users never have to pick one.
pub const MODEL_CANDIDATES: &[&str] = &["gemini-flash-latest", "gemini-2.5-flash"];
const BASE: &str = "https://generativelanguage.googleapis.com/v1beta";

pub struct Gemini {
    client: reqwest::Client,
    api_key: String,
    model: String,
}

impl Gemini {
    pub fn new(api_key: String, model: String) -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(120))
            .build()
            .unwrap_or_default();
        Self {
            client,
            api_key,
            model,
        }
    }

    /// Validate the key and pick the first model it can access.
    pub async fn resolve_model(api_key: &str) -> AppResult<String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap_or_default();
        let mut last = String::new();
        for m in MODEL_CANDIDATES {
            let res = client
                .get(format!("{BASE}/models/{m}"))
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

impl AiProvider for Gemini {
    async fn generate(
        &self,
        system: &str,
        contents: &[Value],
        tools: &[ToolDeclaration],
    ) -> AppResult<ModelTurn> {
        let body = json!({
            "systemInstruction": { "parts": [{ "text": system }] },
            "contents": contents,
            "tools": [{ "functionDeclarations": tools }],
            "toolConfig": { "functionCallingConfig": { "mode": "AUTO" } },
            "generationConfig": { "temperature": 0.2 }
        });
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
            if !status.is_success() {
                let msg = v["error"]["message"].as_str().unwrap_or("bilinmeyen hata");
                return Err(AppError::Ai(format!("Gemini {}: {msg}", status.as_u16())));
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
