//! Server-sent events parsing and assembly for `streamGenerateContent?alt=sse`.
//!
//! Each SSE event carries one `GenerateContentResponse` chunk. The assembler folds the
//! chunks into a single model content object with the same structure that the
//! non-streaming `generateContent` call returns, because that content is stored and replayed
//! verbatim (thought signatures included).

use serde_json::{json, Map, Value};

/// Incremental SSE parser. Feed it raw bytes in any split; it returns complete event data.
#[derive(Default)]
pub struct SseParser {
    buf: Vec<u8>,
}

impl SseParser {
    /// Add bytes and return the `data:` payload of every event completed by them.
    pub fn push(&mut self, bytes: &[u8]) -> Vec<String> {
        self.buf.extend_from_slice(bytes);
        let mut out = Vec::new();
        while let Some((end, sep)) = find_event_end(&self.buf) {
            let raw: Vec<u8> = self.buf.drain(..end + sep).take(end).collect();
            if let Some(d) = event_data(&raw) {
                out.push(d);
            }
        }
        out
    }

    /// Data of a final event that was not followed by a blank line.
    pub fn finish(&mut self) -> Option<String> {
        let raw = std::mem::take(&mut self.buf);
        event_data(&raw)
    }
}

/// Position of the first blank-line separator and its length.
fn find_event_end(buf: &[u8]) -> Option<(usize, usize)> {
    let mut i = 0;
    while i < buf.len() {
        if buf[i] == b'\n' {
            if buf.get(i + 1) == Some(&b'\n') {
                return Some((i, 2));
            }
            if buf.get(i + 1) == Some(&b'\r') && buf.get(i + 2) == Some(&b'\n') {
                return Some((i, 3));
            }
        }
        i += 1;
    }
    None
}

fn event_data(raw: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(raw);
    let mut data: Vec<&str> = Vec::new();
    for line in text.lines() {
        let line = line.strip_suffix('\r').unwrap_or(line);
        if let Some(rest) = line.strip_prefix("data:") {
            data.push(rest.strip_prefix(' ').unwrap_or(rest));
        }
    }
    if data.is_empty() {
        None
    } else {
        Some(data.join("\n"))
    }
}

/// Folds streamed response chunks into one model content object.
#[derive(Default)]
pub struct Assembler {
    parts: Vec<Value>,
    /// Top-level content fields other than `parts` (e.g. `role`).
    extra: Map<String, Value>,
    pub finish_reason: Option<String>,
    pub block_reason: Option<String>,
    /// Any chunk carried a candidate content.
    pub saw_content: bool,
    /// Latest `usageMetadata` (the last chunk carries the totals).
    pub usage: Option<Value>,
    pub model_version: Option<String>,
}

fn is_text_part(p: &Value) -> bool {
    p.get("text").is_some()
        && p.get("functionCall").is_none()
        && p.get("functionResponse").is_none()
}

impl Assembler {
    /// Add one parsed chunk. Returns the visible (non-thought) text it added.
    pub fn push(&mut self, chunk: &Value) -> String {
        let mut delta = String::new();
        if let Some(r) = chunk["promptFeedback"]["blockReason"].as_str() {
            self.block_reason = Some(r.to_string());
        }
        if let Some(m) = chunk["modelVersion"].as_str() {
            self.model_version = Some(m.to_string());
        }
        if let Some(u) = chunk.get("usageMetadata") {
            self.usage = Some(u.clone());
        }
        let cand = &chunk["candidates"][0];
        if let Some(r) = cand["finishReason"].as_str() {
            self.finish_reason = Some(r.to_string());
        }
        let Some(content) = cand["content"].as_object() else {
            return delta;
        };
        self.saw_content = true;
        for (k, v) in content {
            if k != "parts" {
                self.extra.insert(k.clone(), v.clone());
            }
        }
        for p in content
            .get("parts")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            if is_text_part(p) && p["thought"].as_bool() != Some(true) {
                delta.push_str(p["text"].as_str().unwrap_or(""));
            }
            self.add_part(p);
        }
        delta
    }

    fn add_part(&mut self, p: &Value) {
        if is_text_part(p) {
            if let Some(last) = self.parts.last_mut() {
                // Text streams in pieces; non-streaming returns it as one part. A thought
                // signature closes a part, so only merge into a part that has none yet.
                if is_text_part(last)
                    && last["thought"].as_bool() == p["thought"].as_bool()
                    && last.get("thoughtSignature").is_none()
                {
                    let mut text = last["text"].as_str().unwrap_or("").to_string();
                    text.push_str(p["text"].as_str().unwrap_or(""));
                    if let (Some(dst), Some(src)) = (last.as_object_mut(), p.as_object()) {
                        for (k, v) in src {
                            if k != "text" {
                                dst.insert(k.clone(), v.clone());
                            }
                        }
                        dst.insert("text".into(), Value::String(text));
                    }
                    return;
                }
            }
            // An empty text part with nothing else adds nothing.
            let empty = p["text"].as_str().unwrap_or("").is_empty()
                && p.as_object().map(|o| o.len() <= 1).unwrap_or(true);
            if empty {
                return;
            }
        }
        self.parts.push(p.clone());
    }

    /// The assembled content, or `None` when the stream carried no content at all.
    pub fn content(&self) -> Option<Value> {
        if !self.saw_content {
            return None;
        }
        let mut c = Value::Object(self.extra.clone());
        c["parts"] = Value::Array(self.parts.clone());
        if c.get("role").is_none() {
            c["role"] = json!("model");
        }
        Some(c)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parser_handles_arbitrary_splits_and_crlf() {
        let stream = "data: {\"a\":1}\r\n\r\ndata: {\"b\":\n: comment\n\ndata: 2}\n\n";
        // the second event is a broken JSON on purpose: the parser only splits events
        for step in [1usize, 2, 3, 7, stream.len()] {
            let mut p = SseParser::default();
            let mut got = Vec::new();
            for chunk in stream.as_bytes().chunks(step) {
                got.extend(p.push(chunk));
            }
            assert_eq!(got, vec!["{\"a\":1}", "{\"b\":", "2}"], "step {step}");
            assert!(p.finish().is_none());
        }
    }

    #[test]
    fn parser_keeps_utf8_split_across_chunks() {
        let s = "data: {\"text\":\"çalışıyor\"}\n\n".as_bytes();
        let mut p = SseParser::default();
        let mut got = Vec::new();
        for b in s {
            got.extend(p.push(std::slice::from_ref(b)));
        }
        assert_eq!(got, vec!["{\"text\":\"çalışıyor\"}"]);
    }

    #[test]
    fn parser_flushes_unterminated_event() {
        let mut p = SseParser::default();
        assert!(p.push(b"data: {\"x\":1}").is_empty());
        assert_eq!(p.finish().as_deref(), Some("{\"x\":1}"));
    }

    fn chunk(parts: Value) -> Value {
        json!({ "candidates": [{ "content": { "role": "model", "parts": parts } }] })
    }

    #[test]
    fn assembles_text_like_non_streaming() {
        let mut a = Assembler::default();
        let mut shown = String::new();
        shown += &a.push(&chunk(json!([{ "text": "Mer" }])));
        shown += &a.push(&chunk(json!([{ "text": "haba" }])));
        shown += &a.push(&json!({ "candidates": [{ "content": { "role": "model", "parts": [{ "text": "", "thoughtSignature": "SIG" }] }, "finishReason": "STOP" }] }));
        assert_eq!(shown, "Merhaba");
        assert_eq!(
            a.content().unwrap(),
            json!({ "role": "model", "parts": [{ "text": "Merhaba", "thoughtSignature": "SIG" }] })
        );
        assert_eq!(a.finish_reason.as_deref(), Some("STOP"));
    }

    #[test]
    fn assembles_calls_thoughts_and_text() {
        let mut a = Assembler::default();
        let mut shown = String::new();
        shown += &a.push(&chunk(json!([{ "text": "plan…", "thought": true }])));
        shown += &a.push(&chunk(json!([{ "text": "Bakıyorum." }])));
        shown += &a.push(&chunk(json!([
            { "functionCall": { "name": "list_directory", "args": { "path": "/" } }, "thoughtSignature": "S1" },
            { "functionCall": { "name": "get_system_info", "args": {} } }
        ])));
        assert_eq!(shown, "Bakıyorum.");
        let c = a.content().unwrap();
        assert_eq!(
            c,
            json!({ "role": "model", "parts": [
                { "text": "plan…", "thought": true },
                { "text": "Bakıyorum." },
                { "functionCall": { "name": "list_directory", "args": { "path": "/" } }, "thoughtSignature": "S1" },
                { "functionCall": { "name": "get_system_info", "args": {} } }
            ] })
        );
        let (text, calls) = super::super::provider::parse_content(&c);
        assert_eq!(text, "Bakıyorum.");
        assert_eq!(calls.len(), 2);
    }

    #[test]
    fn signed_text_is_not_merged_further() {
        let mut a = Assembler::default();
        a.push(&chunk(json!([{ "text": "a", "thoughtSignature": "S" }])));
        a.push(&chunk(json!([{ "text": "b" }])));
        assert_eq!(a.content().unwrap()["parts"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn empty_stream_has_no_content() {
        let mut a = Assembler::default();
        a.push(&json!({ "promptFeedback": { "blockReason": "SAFETY" } }));
        assert!(a.content().is_none());
        assert_eq!(a.block_reason.as_deref(), Some("SAFETY"));
    }
}
