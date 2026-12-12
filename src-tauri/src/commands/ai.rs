use crate::ai::{AiService, Approval, SendExtra, TranscriptItem};
use crate::core::error::AppResult;
use crate::core::state::State;
use crate::database::repo::ai as repo;
use crate::models::Conversation;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStatus {
    pub configured: bool,
}

#[tauri::command]
pub async fn ai_status() -> AppResult<AiStatus> {
    Ok(AiStatus {
        configured: AiService::api_key().is_ok(),
    })
}

#[tauri::command]
pub async fn ai_set_key(state: State<'_>, key: String) -> AppResult<String> {
    state.ai.set_api_key(&key).await
}

#[tauri::command]
pub async fn ai_test(state: State<'_>) -> AppResult<String> {
    state.ai.test().await
}

#[tauri::command]
pub async fn ai_send(
    state: State<'_>,
    conversation_id: Option<String>,
    server_id: String,
    text: String,
    context: Option<String>,
    extra: Option<SendExtra>,
) -> AppResult<String> {
    state.ai.send(
        conversation_id,
        server_id,
        text,
        context,
        extra.unwrap_or_default(),
    )
}

/// Last reported token usage of a conversation (for the context gauge), if any.
#[tauri::command]
pub async fn ai_usage(
    state: State<'_>,
    conversation_id: String,
) -> AppResult<Option<serde_json::Value>> {
    state.db.with(|c| repo::usage(c, &conversation_id))
}

#[tauri::command]
pub async fn ai_cancel(state: State<'_>, conversation_id: String) -> AppResult<()> {
    state.ai.cancel(&conversation_id);
    Ok(())
}

#[tauri::command]
pub async fn ai_respond(state: State<'_>, step_id: String, approval: Approval) -> AppResult<()> {
    state.ai.respond(&step_id, approval)
}

#[tauri::command]
pub async fn ai_conversations(state: State<'_>) -> AppResult<Vec<Conversation>> {
    state.db.with(|c| repo::list(c, 100))
}

#[tauri::command]
pub async fn ai_transcript(
    state: State<'_>,
    conversation_id: String,
) -> AppResult<Vec<TranscriptItem>> {
    state.ai.transcript(&conversation_id)
}

#[tauri::command]
pub async fn ai_conversation_delete(state: State<'_>, conversation_id: String) -> AppResult<()> {
    state.ai.cancel(&conversation_id);
    state.db.with(|c| repo::delete(c, &conversation_id))
}

#[tauri::command]
pub async fn ai_running(state: State<'_>, conversation_id: String) -> AppResult<bool> {
    Ok(state.ai.is_running(&conversation_id))
}

/// Undo an AI file change. `force` overrides the "changed since the AI wrote it" check.
#[tauri::command]
pub async fn ai_undo(
    state: State<'_>,
    backup_id: String,
    force: bool,
) -> AppResult<crate::ai::tools::BackupView> {
    state.ai.undo(&backup_id, force).await
}

#[tauri::command]
pub async fn ai_notes_get(state: State<'_>, server_id: String) -> AppResult<String> {
    state.db.with(|c| repo::notes_get(c, &server_id))
}

/// Replace the notes with the user's edited text (empty clears them).
#[tauri::command]
pub async fn ai_notes_set(
    state: State<'_>,
    server_id: String,
    content: String,
) -> AppResult<String> {
    crate::ai::notes::set_by_user(&state.db, &server_id, &content)
}
