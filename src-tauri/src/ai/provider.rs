//! Provider-neutral AI interface. Conversation contents use a Gemini-compatible JSON
//! shape (`{role, parts:[{text}|{functionCall}|{functionResponse}]}`); other providers
//! translate to and from it.

use crate::core::error::AppResult;
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, Serialize)]
pub struct ToolDeclaration {
    pub name: String,
    pub description: String,
    pub parameters: Value,
}

#[derive(Debug, Clone)]
pub struct FunctionCall {
    pub id: Option<String>,
    pub name: String,
    pub args: Value,
}

#[derive(Debug, Clone)]
pub struct ModelTurn {
    /// Raw model content, stored verbatim in history (preserves thought signatures).
    pub content: Value,
    pub text: String,
    pub calls: Vec<FunctionCall>,
    /// Token counts reported for this request, when the provider sends them.
    pub usage: Option<Usage>,
    /// Exact model that answered (e.g. "gemini-3.5-flash-lite"), when reported.
    pub model_version: Option<String>,
}

/// Display name for a model id: "gemini-3.5-flash-lite" → "Gemini 3.5 Flash-Lite".
pub fn pretty_model(id: &str) -> String {
    let id = id.trim_start_matches("models/");
    let mut out: Vec<String> = Vec::new();
    for w in id.split('-').filter(|w| !w.is_empty()) {
        let word = match w {
            "gemini" => "Gemini".to_string(),
            "lite" if out.last().is_some_and(|l| l == "Flash") => {
                out.pop();
                "Flash-Lite".to_string()
            }
            w if w.chars().next().is_some_and(|c| c.is_ascii_digit()) => w.to_string(),
            w => {
                let mut c = w.chars();
                c.next()
                    .map(|f| f.to_uppercase().collect::<String>() + c.as_str())
                    .unwrap_or_default()
            }
        };
        out.push(word);
    }
    out.join(" ")
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    /// Tokens of the whole request (system prompt, history, tools): how full the context is.
    pub prompt_tokens: u64,
    pub total_tokens: u64,
}

impl Usage {
    pub fn from_gemini(v: &Value) -> Option<Self> {
        let p = v.get("promptTokenCount")?.as_u64()?;
        Some(Self {
            prompt_tokens: p,
            total_tokens: v["totalTokenCount"].as_u64().unwrap_or(p),
        })
    }
}

pub trait AiProvider: Send + Sync {
    fn generate(
        &self,
        system: &str,
        contents: &[Value],
        tools: &[ToolDeclaration],
    ) -> impl std::future::Future<Output = AppResult<ModelTurn>> + Send;
}

pub fn user_text(text: &str) -> Value {
    serde_json::json!({ "role": "user", "parts": [{ "text": text }] })
}

pub fn function_responses(items: Vec<(Option<String>, String, Value)>) -> Value {
    let parts: Vec<Value> = items
        .into_iter()
        .map(|(id, name, response)| {
            let mut fr = serde_json::json!({ "name": name, "response": response });
            if let Some(id) = id {
                fr["id"] = Value::String(id);
            }
            serde_json::json!({ "functionResponse": fr })
        })
        .collect();
    serde_json::json!({ "role": "user", "parts": parts })
}

/// Extract text and function calls from a model content object.
pub fn parse_content(content: &Value) -> (String, Vec<FunctionCall>) {
    let mut text = String::new();
    let mut calls = Vec::new();
    if let Some(parts) = content["parts"].as_array() {
        for p in parts {
            if p["thought"].as_bool() == Some(true) {
                continue;
            }
            if let Some(t) = p["text"].as_str() {
                text.push_str(t);
            }
            if let Some(fc) = p.get("functionCall") {
                calls.push(FunctionCall {
                    id: fc["id"].as_str().map(str::to_owned),
                    name: fc["name"].as_str().unwrap_or_default().to_string(),
                    args: fc
                        .get("args")
                        .cloned()
                        .unwrap_or(Value::Object(Default::default())),
                });
            }
        }
    }
    (text, calls)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pretty_model_names() {
        assert_eq!(
            pretty_model("gemini-3.5-flash-lite"),
            "Gemini 3.5 Flash-Lite"
        );
        assert_eq!(pretty_model("models/gemini-3.8-flash"), "Gemini 3.8 Flash");
        assert_eq!(
            pretty_model("gemini-flash-lite-latest"),
            "Gemini Flash-Lite Latest"
        );
        assert_eq!(pretty_model("gemini-2.5-pro"), "Gemini 2.5 Pro");
    }

    #[test]
    fn parses_calls_and_text() {
        let c = serde_json::json!({"role":"model","parts":[{"text":"Bakıyorum."},{"functionCall":{"name":"list_directory","args":{"path":"/"}},"thoughtSignature":"abc"},{"text":"x","thought":true}]});
        let (t, calls) = parse_content(&c);
        assert_eq!(t, "Bakıyorum.");
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].name, "list_directory");
        assert_eq!(calls[0].args["path"], "/");
    }
}
