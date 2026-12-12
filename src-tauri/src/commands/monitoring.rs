use super::{audited, session};
use crate::core::error::AppResult;
use crate::core::state::State;
use crate::monitoring::logs::{self, LogSource, StreamEvent};
use crate::monitoring::{self, Metrics, ProcessInfo};
use tauri::ipc::Channel;

#[tauri::command]
pub async fn metrics_sample(state: State<'_>, server_id: String) -> AppResult<Metrics> {
    let s = session(&state, &server_id).await?;
    state.monitor.sample(&s).await
}

#[tauri::command]
pub async fn processes_list(
    state: State<'_>,
    server_id: String,
    limit: Option<u32>,
) -> AppResult<Vec<ProcessInfo>> {
    monitoring::processes(&*session(&state, &server_id).await?, limit.unwrap_or(200)).await
}

#[tauri::command]
pub async fn process_kill(
    state: State<'_>,
    server_id: String,
    pid: u32,
    signal: String,
    sudo: bool,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "process",
        &format!("Sinyal {signal}"),
        &format!("PID {pid}"),
        monitoring::kill(&s, pid, &signal, sudo),
    )
    .await
}

#[tauri::command]
pub async fn logs_query(
    state: State<'_>,
    server_id: String,
    source: LogSource,
    lines: u32,
    grep: Option<String>,
) -> AppResult<String> {
    logs::query(
        &*session(&state, &server_id).await?,
        &source,
        lines,
        grep.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn logs_stream_start(
    state: State<'_>,
    server_id: String,
    source: LogSource,
    lines: u32,
    on_event: Channel<StreamEvent>,
) -> AppResult<String> {
    state.logs.start(&server_id, &source, lines, on_event).await
}

#[tauri::command]
pub async fn logs_stream_stop(state: State<'_>, id: String) -> AppResult<()> {
    state.logs.stop(&id);
    Ok(())
}
