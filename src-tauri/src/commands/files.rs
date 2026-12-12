use super::{audited, session};
use crate::core::error::AppResult;
use crate::core::state::State;
use crate::database::repo::transfers as transfer_repo;
use crate::models::TransferRecord;
use crate::sftp::{
    self, transfer::TransferJob, ArchiveFormat, FileContent, FileEntry, IdNames, WriteRequest,
    WriteResult,
};

#[tauri::command]
pub async fn remote_home(state: State<'_>, server_id: String) -> AppResult<String> {
    sftp::home(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn remote_list(
    state: State<'_>,
    server_id: String,
    path: String,
) -> AppResult<Vec<FileEntry>> {
    let s = session(&state, &server_id).await?;
    match sftp::list_dir(&s, &path).await {
        Err(crate::core::error::AppError::Sftp(e)) => {
            // SFTP channel may be stale after network hiccups; retry once on a fresh one.
            s.reset_sftp().await;
            sftp::list_dir(&s, &path)
                .await
                .map_err(|_| crate::core::error::AppError::Sftp(e))
        }
        r => r,
    }
}

#[tauri::command]
pub async fn remote_stat(
    state: State<'_>,
    server_id: String,
    path: String,
) -> AppResult<FileEntry> {
    sftp::stat(&*session(&state, &server_id).await?, &path).await
}

#[tauri::command]
pub async fn remote_read(
    state: State<'_>,
    server_id: String,
    path: String,
) -> AppResult<FileContent> {
    sftp::read_text(&*session(&state, &server_id).await?, &path).await
}

#[tauri::command]
pub async fn remote_write(
    state: State<'_>,
    server_id: String,
    request: WriteRequest,
) -> AppResult<WriteResult> {
    let s = session(&state, &server_id).await?;
    let path = request.path.clone();
    audited(
        &state,
        &server_id,
        "files",
        "Dosya kaydedildi",
        &path,
        sftp::write_text(&s, &request),
    )
    .await
}

#[tauri::command]
pub async fn remote_mkdir(state: State<'_>, server_id: String, path: String) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "files",
        "Klasör oluşturuldu",
        &path,
        sftp::mkdir(&s, &path),
    )
    .await
}

#[tauri::command]
pub async fn remote_delete(
    state: State<'_>,
    server_id: String,
    paths: Vec<String>,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "files",
        "Silindi",
        &paths.join(", "),
        sftp::delete(&s, &paths),
    )
    .await
}

#[tauri::command]
pub async fn remote_rename(
    state: State<'_>,
    server_id: String,
    from: String,
    to: String,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "files",
        "Yeniden adlandırıldı",
        &format!("{from} → {to}"),
        sftp::rename(&s, &from, &to),
    )
    .await
}

#[tauri::command]
pub async fn remote_transfer_within(
    state: State<'_>,
    server_id: String,
    paths: Vec<String>,
    dest_dir: String,
    copy: bool,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    let action = if copy { "Kopyalandı" } else { "Taşındı" };
    audited(
        &state,
        &server_id,
        "files",
        action,
        &format!("{} → {dest_dir}", paths.join(", ")),
        sftp::transfer_within(&s, &paths, &dest_dir, copy),
    )
    .await
}

#[tauri::command]
pub async fn remote_chmod(
    state: State<'_>,
    server_id: String,
    paths: Vec<String>,
    mode: String,
    recursive: bool,
    sudo: bool,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "files",
        "İzinler değiştirildi",
        &format!("{mode} {}", paths.join(", ")),
        sftp::chmod(&s, &paths, &mode, recursive, sudo),
    )
    .await
}

#[tauri::command]
pub async fn remote_chown(
    state: State<'_>,
    server_id: String,
    paths: Vec<String>,
    owner: String,
    group: Option<String>,
    recursive: bool,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "files",
        "Sahiplik değiştirildi",
        &format!("{owner} {}", paths.join(", ")),
        sftp::chown(&s, &paths, &owner, group.as_deref(), recursive),
    )
    .await
}

#[tauri::command]
pub async fn remote_symlink(
    state: State<'_>,
    server_id: String,
    target: String,
    link_path: String,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "files",
        "Sembolik bağ oluşturuldu",
        &format!("{link_path} → {target}"),
        sftp::symlink(&s, &target, &link_path),
    )
    .await
}

#[tauri::command]
pub async fn remote_compress(
    state: State<'_>,
    server_id: String,
    paths: Vec<String>,
    dest: String,
    format: ArchiveFormat,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "files",
        "Arşiv oluşturuldu",
        &dest,
        sftp::compress(&s, &paths, &dest, format),
    )
    .await
}

#[tauri::command]
pub async fn remote_extract(
    state: State<'_>,
    server_id: String,
    archive: String,
    dest_dir: String,
) -> AppResult<()> {
    let s = session(&state, &server_id).await?;
    audited(
        &state,
        &server_id,
        "files",
        "Arşiv açıldı",
        &archive,
        sftp::extract(&s, &archive, &dest_dir),
    )
    .await
}

#[tauri::command]
pub async fn remote_search(
    state: State<'_>,
    server_id: String,
    root: String,
    pattern: String,
    content: bool,
) -> AppResult<Vec<String>> {
    sftp::search(
        &*session(&state, &server_id).await?,
        &root,
        &pattern,
        content,
        500,
    )
    .await
}

#[tauri::command]
pub async fn remote_dir_size(state: State<'_>, server_id: String, path: String) -> AppResult<u64> {
    sftp::dir_size(&*session(&state, &server_id).await?, &path).await
}

#[tauri::command]
pub async fn remote_checksum(
    state: State<'_>,
    server_id: String,
    path: String,
    algo: String,
) -> AppResult<String> {
    sftp::checksum(&*session(&state, &server_id).await?, &path, &algo).await
}

#[tauri::command]
pub async fn remote_id_names(state: State<'_>, server_id: String) -> AppResult<IdNames> {
    sftp::id_names(&*session(&state, &server_id).await?).await
}

#[tauri::command]
pub async fn transfers_list(state: State<'_>) -> AppResult<Vec<TransferJob>> {
    Ok(state.transfers.list())
}

#[tauri::command]
pub async fn transfer_upload(
    state: State<'_>,
    server_id: String,
    local_paths: Vec<String>,
    remote_dir: String,
) -> AppResult<Vec<String>> {
    state
        .transfers
        .upload(&server_id, &local_paths, &remote_dir)
        .await
}

#[tauri::command]
pub async fn transfer_download(
    state: State<'_>,
    server_id: String,
    remote_paths: Vec<String>,
    local_dir: String,
) -> AppResult<Vec<String>> {
    state
        .transfers
        .download(&server_id, &remote_paths, &local_dir)
        .await
}

#[tauri::command]
pub async fn transfer_pause(state: State<'_>, id: String) -> AppResult<()> {
    state.transfers.pause(&id)
}

#[tauri::command]
pub async fn transfer_resume(state: State<'_>, id: String) -> AppResult<()> {
    state.transfers.resume(&id)
}

#[tauri::command]
pub async fn transfer_cancel(state: State<'_>, id: String) -> AppResult<()> {
    state.transfers.cancel(&id)
}

#[tauri::command]
pub async fn transfers_clear(state: State<'_>) -> AppResult<()> {
    state.transfers.clear_finished();
    state.db.with(transfer_repo::clear)
}

#[tauri::command]
pub async fn transfer_history(
    state: State<'_>,
    server_id: Option<String>,
) -> AppResult<Vec<TransferRecord>> {
    state
        .db
        .with(|c| transfer_repo::list(c, server_id.as_deref(), 200))
}
