//! Batch queue, export presets and history commands.

use crate::database::{history, jobs, media, presets, settings};
use crate::error::AppResult;
use crate::queue::{plan, EnqueueRequest};
use crate::state::AppState;
use crate::watermark::settings::ExportSettings;
use std::path::PathBuf;
use tauri::State;

/// Computes output size and destination for each media item, so the frontend
/// can render overlays at the exact output resolution before enqueueing.
#[tauri::command]
pub async fn plan_exports(
    state: State<'_, AppState>,
    media_ids: Vec<String>,
    settings: ExportSettings,
    profile_name: String,
) -> AppResult<Vec<plan::ExportPlan>> {
    let app_settings = settings::load(&state.db).await?;
    let mut reserved: Vec<PathBuf> = jobs::active_output_paths(&state.db)
        .await?
        .into_iter()
        .map(PathBuf::from)
        .collect();
    let mut out = Vec::new();
    for (i, id) in media_ids.iter().enumerate() {
        let item = media::get(&state.db, id).await?;
        out.push(plan::plan_one(
            &item,
            &settings,
            &profile_name,
            i,
            app_settings.default_output_dir.as_deref(),
            &mut reserved,
        )?);
    }
    Ok(out)
}

#[tauri::command]
pub async fn enqueue_jobs(state: State<'_, AppState>, requests: Vec<EnqueueRequest>) -> AppResult<Vec<jobs::Job>> {
    let app_settings = settings::load(&state.db).await?;
    state.queue.enqueue(requests, app_settings.default_output_dir.as_deref()).await
}

#[tauri::command]
pub async fn list_jobs(state: State<'_, AppState>) -> AppResult<Vec<jobs::Job>> {
    jobs::list(&state.db).await
}

#[tauri::command]
pub async fn cancel_job(state: State<'_, AppState>, id: String) -> AppResult<()> {
    state.queue.cancel(&id).await
}

#[tauri::command]
pub async fn cancel_all_jobs(state: State<'_, AppState>) -> AppResult<()> {
    state.queue.cancel_all().await
}

#[tauri::command]
pub async fn retry_job(state: State<'_, AppState>, id: String) -> AppResult<()> {
    state.queue.retry(&id).await
}

#[tauri::command]
pub async fn remove_jobs(state: State<'_, AppState>, id: Option<String>) -> AppResult<usize> {
    state.queue.remove_finished(id.as_deref()).await
}

#[tauri::command]
pub async fn set_queue_paused(state: State<'_, AppState>, paused: bool) -> AppResult<bool> {
    let mut s = settings::load(&state.db).await?;
    s.queue_paused = paused;
    settings::save(&state.db, &s).await?;
    state.queue.set_paused(paused);
    Ok(paused)
}

#[tauri::command]
pub async fn list_presets(state: State<'_, AppState>) -> AppResult<Vec<presets::ExportPreset>> {
    presets::list(&state.db).await
}

#[tauri::command]
pub async fn save_preset(
    state: State<'_, AppState>,
    id: Option<String>,
    name: String,
    settings: ExportSettings,
) -> AppResult<presets::ExportPreset> {
    presets::save(&state.db, id, &name, &settings).await
}

#[tauri::command]
pub async fn delete_preset(state: State<'_, AppState>, id: String) -> AppResult<()> {
    presets::delete(&state.db, &id).await
}

#[tauri::command]
pub async fn list_history(state: State<'_, AppState>, limit: Option<i64>) -> AppResult<Vec<history::HistoryEntry>> {
    history::list(&state.db, limit.unwrap_or(500)).await
}

#[tauri::command]
pub async fn clear_history(state: State<'_, AppState>) -> AppResult<()> {
    history::clear(&state.db).await
}
