use super::session;
use crate::core::error::AppResult;
use crate::core::state::State;
use crate::database::repo::deployments as repo;
use crate::deployment;
use crate::deployment::releases::{self, ReleaseList};
use crate::models::{Deployment, DeploymentRun};

#[tauri::command]
pub async fn deployments_list(state: State<'_>, server_id: String) -> AppResult<Vec<Deployment>> {
    state.db.with(|c| repo::list(c, &server_id))
}

#[tauri::command]
pub async fn deployment_save(state: State<'_>, mut deployment: Deployment) -> AppResult<String> {
    // The layout is fixed at creation: validate an update against the stored layout.
    if !deployment.id.is_empty() {
        deployment.layout = state.db.with(|c| repo::get(c, &deployment.id))?.layout;
    }
    deployment::validate_deployment(&deployment)?;
    state.db.with(|c| repo::upsert(c, &deployment))
}

#[tauri::command]
pub async fn deployment_delete(state: State<'_>, id: String) -> AppResult<()> {
    state.db.with(|c| repo::delete(c, &id))
}

#[tauri::command]
pub async fn deployment_run(
    state: State<'_>,
    id: String,
    rollback_to: Option<String>,
) -> AppResult<String> {
    let token = state
        .op_token(Some(&format!("deploy:{id}")))
        .unwrap_or_default();
    deployment::run(
        state.conn.clone(),
        state.db.clone(),
        state.emitter.clone(),
        id,
        rollback_to,
        token,
    )
    .await
}

/// Roll a release-layout deployment back to `release` (None = the previous release).
#[tauri::command]
pub async fn deployment_rollback(
    state: State<'_>,
    id: String,
    release: Option<String>,
) -> AppResult<String> {
    let token = state
        .op_token(Some(&format!("deploy:{id}")))
        .unwrap_or_default();
    deployment::rollback_release(
        state.conn.clone(),
        state.db.clone(),
        state.emitter.clone(),
        id,
        release,
        token,
    )
    .await
}

/// Releases found on the server for a release-layout deployment.
#[tauri::command]
pub async fn deployment_releases(state: State<'_>, id: String) -> AppResult<ReleaseList> {
    let d = state.db.with(|c| repo::get(c, &id))?;
    releases::list(&*session(&state, &d.server_id).await?, &d).await
}

#[tauri::command]
pub async fn deployment_cancel(state: State<'_>, id: String) -> AppResult<bool> {
    Ok(state.cancel_op(&format!("deploy:{id}")))
}

#[tauri::command]
pub async fn deployment_runs(state: State<'_>, id: String) -> AppResult<Vec<DeploymentRun>> {
    state.db.with(|c| repo::runs(c, &id, 50))
}

#[tauri::command]
pub async fn git_branches(
    state: State<'_>,
    server_id: String,
    repo_url: String,
) -> AppResult<Vec<String>> {
    deployment::remote_branches(&*session(&state, &server_id).await?, &repo_url).await
}
