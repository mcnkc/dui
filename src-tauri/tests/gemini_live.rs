//! Live Gemini check with the key saved by the app. Ignored by default:
//! `cargo test --test gemini_live -- --ignored --nocapture`

use dui_lib::ai::gemini::{Gemini, MODEL_CANDIDATES};
use dui_lib::ai::provider::{user_text, AiProvider};
use dui_lib::ai::tools::declarations;
use dui_lib::security::secrets;

#[tokio::test]
#[ignore = "needs the Gemini key stored by the app"]
async fn gemini_resolved_model_answers() {
    let key = secrets::get(secrets::GEMINI_ACCOUNT)
        .unwrap()
        .expect("no Gemini key stored");
    let model = Gemini::resolve_model(&key).await.expect("resolve");
    println!("resolved: {model} (candidates {MODEL_CANDIDATES:?})");
    let g = Gemini::new(key, model);
    let t = std::time::Instant::now();
    let turn = g
        .generate(
            "Kısa cevap ver.",
            &[user_text("Merhaba, 2+2 kaç?")],
            &declarations(),
        )
        .await
        .expect("generate");
    println!("{} ms: {:?}", t.elapsed().as_millis(), turn.text.trim());
}

/// Two turns: the model calls a tool, gets a (fake) result, then answers in text.
#[tokio::test]
#[ignore = "needs the Gemini key stored by the app"]
async fn gemini_tool_round_trip() {
    use dui_lib::ai::provider::function_responses;
    let key = secrets::get(secrets::GEMINI_ACCOUNT)
        .unwrap()
        .expect("no key");
    let g = Gemini::new(key.clone(), Gemini::resolve_model(&key).await.unwrap());
    let tools = declarations();
    let sys = "Sen DUI AI'sın. Sunucu bilgisini araçlarla al, sonra kısaca Türkçe cevap ver.";
    let mut contents = vec![user_text("Sunucunun disk kullanımı ne durumda?")];
    let t = std::time::Instant::now();
    let first = g.generate(sys, &contents, &tools).await.expect("turn 1");
    println!(
        "turn1 {} ms calls={:?}",
        t.elapsed().as_millis(),
        first.calls.iter().map(|c| &c.name).collect::<Vec<_>>()
    );
    assert!(
        !first.calls.is_empty(),
        "expected a tool call, got text {:?}",
        first.text
    );
    contents.push(first.content.clone());
    let fake = serde_json::json!({ "disks": [{ "mount": "/", "size": "58G", "used": "30G", "usePercent": 52 }] });
    contents.push(function_responses(
        first
            .calls
            .iter()
            .map(|c| (c.id.clone(), c.name.clone(), fake.clone()))
            .collect(),
    ));
    let t = std::time::Instant::now();
    let second = g.generate(sys, &contents, &tools).await.expect("turn 2");
    println!(
        "turn2 {} ms calls={} text={:?}",
        t.elapsed().as_millis(),
        second.calls.len(),
        second.text.trim()
    );
}
