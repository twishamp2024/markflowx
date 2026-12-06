//! Settings, environment diagnostics, project state and file-system helpers.

use crate::database::{projects, settings};
use crate::error::{AppError, AppResult};
use crate::media::{encoders, ffmpeg};
use crate::paths;
use crate::state::AppState;
use serde::Serialize;
use tauri::State;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub app_version: String,
    pub platform: String,
    pub arch: String,
    pub data_dir: String,
    pub ffmpeg: Option<ffmpeg::FfmpegTools>,
    pub ffmpeg_error: Option<String>,
    pub encoders: encoders::EncoderCaps,
    pub queue_paused: bool,
}

#[tauri::command]
pub async fn get_system_info(app: tauri::AppHandle, state: State<'_, AppState>) -> AppResult<SystemInfo> {
    Ok(SystemInfo {
        app_version: app.package_info().version.to_string(),
        platform: std::env::consts::OS.into(),
        arch: std::env::consts::ARCH.into(),
        data_dir: state.dirs.data.to_string_lossy().into_owned(),
        ffmpeg: state.tools.read().unwrap().clone(),
        ffmpeg_error: state.tools_error.read().unwrap().clone(),
        encoders: state.caps.read().unwrap().clone(),
        queue_paused: state.queue.is_paused(),
    })
}

/// Locates FFmpeg using current settings and (re)detects encoders.
pub async fn refresh_tools(state: &AppState) -> AppResult<()> {
    let s = settings::load(&state.db).await?;
    match ffmpeg::locate(s.ffmpeg_path.as_deref(), s.ffprobe_path.as_deref(), state.resource_dir.as_deref()).await {
        Ok(tools) => {
            log::info!("using FFmpeg at {} ({})", tools.ffmpeg.display(), tools.version);
            let caps = encoders::detect(&tools.ffmpeg).await;
            log::info!("hardware encoders: {:?}", caps.hardware);
            *state.tools.write().unwrap() = Some(tools);
            *state.tools_error.write().unwrap() = None;
            *state.caps.write().unwrap() = caps;
            state.queue.wake();
            Ok(())
        }
        Err(e) => {
            log::warn!("FFmpeg unavailable: {e}");
            *state.tools.write().unwrap() = None;
            *state.tools_error.write().unwrap() = Some(e.to_string());
            Err(e)
        }
    }
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> AppResult<settings::AppSettings> {
    settings::load(&state.db).await
}

#[tauri::command]
pub async fn save_settings(
    state: State<'_, AppState>,
    settings: settings::AppSettings,
) -> AppResult<settings::AppSettings> {
    for p in [&settings.ffmpeg_path, &settings.ffprobe_path].into_iter().flatten() {
        if !p.trim().is_empty() {
            paths::validate_existing_file(p)?;
        }
    }
    if let Some(d) = settings.default_output_dir.as_deref().filter(|d| !d.trim().is_empty()) {
        paths::validate_directory(d)?;
    }
    let previous = settings::load(&state.db).await?;
    let saved = settings::save(&state.db, &settings).await?;
    state.queue.set_concurrency(saved.concurrency as usize);
    state.queue.set_paused(saved.queue_paused);
    if previous.ffmpeg_path != saved.ffmpeg_path || previous.ffprobe_path != saved.ffprobe_path {
        // Report the problem but keep the saved settings.
        let _ = refresh_tools(&state).await;
    }
    Ok(saved)
}

#[tauri::command]
pub async fn redetect_ffmpeg(app: tauri::AppHandle, state: State<'_, AppState>) -> AppResult<SystemInfo> {
    let _ = refresh_tools(&state).await;
    get_system_info(app, state).await
}

#[tauri::command]
pub async fn get_project(state: State<'_, AppState>) -> AppResult<projects::Project> {
    projects::get(&state.db, projects::DEFAULT_PROJECT_ID).await
}

#[tauri::command]
pub async fn save_project_state(state: State<'_, AppState>, schema_version: i64, data: String) -> AppResult<()> {
    if data.len() > 8 * 1024 * 1024 {
        return Err(AppError::invalid("Project state is too large"));
    }
    serde_json::from_str::<serde_json::Value>(&data)?;
    projects::save_data(&state.db, projects::DEFAULT_PROJECT_ID, schema_version, &data).await
}

#[tauri::command]
pub async fn reveal_in_folder(path: String) -> AppResult<()> {
    let p = paths::validate_existing_file(&path)?;
    tauri_plugin_opener::reveal_item_in_dir(&p).map_err(|e| AppError::Internal(e.to_string()))
}

#[tauri::command]
pub async fn open_file(app: tauri::AppHandle, path: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let p = paths::validate_existing_file(&path)?;
    app.opener()
        .open_path(p.to_string_lossy(), None::<&str>)
        .map_err(|e| AppError::Internal(e.to_string()))
}
