use crate::core::error::AppResult;
use crate::core::state::State;
use crate::terminal::TermEvent;
use tauri::ipc::Channel;

#[tauri::command]
pub async fn terminal_open(
    state: State<'_>,
    server_id: String,
    cols: u32,
    rows: u32,
    on_event: Channel<TermEvent>,
) -> AppResult<String> {
    state.terminals.open(&server_id, cols, rows, on_event).await
}

#[tauri::command]
pub async fn terminal_write(state: State<'_>, id: String, data: String) -> AppResult<()> {
    state.terminals.write(&id, data.into_bytes()).await
}

#[tauri::command]
pub async fn terminal_resize(state: State<'_>, id: String, cols: u32, rows: u32) -> AppResult<()> {
    state.terminals.resize(&id, cols, rows).await
}

#[tauri::command]
pub async fn terminal_close(state: State<'_>, id: String) -> AppResult<()> {
    state.terminals.close(&id).await
}
