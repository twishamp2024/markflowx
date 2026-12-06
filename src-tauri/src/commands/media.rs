//! Media import and inspection commands.

use crate::database::{media, projects::DEFAULT_PROJECT_ID};
use crate::error::{AppError, AppResult};
use crate::media::{probe, thumbnail};
use crate::paths;
use crate::state::AppState;
use base64::Engine;
use futures::stream::{self, StreamExt};
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

/// Upper bound on files collected from one directory import.
const MAX_SCAN_FILES: usize = 2000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportFailure {
    pub path: String,
    pub reason: String,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub imported: Vec<media::MediaItem>,
    pub duplicates: Vec<String>,
    pub failed: Vec<ImportFailure>,
}

enum Outcome {
    Imported(media::MediaItem),
    Duplicate(String),
    Failed(ImportFailure),
}

async fn import_one(state: &AppState, raw: String) -> Outcome {
    let fail = |reason: String| Outcome::Failed(ImportFailure { path: raw.clone(), reason });
    let path = match paths::validate_video_file(&raw) {
        Ok(p) => p,
        Err(e) => return fail(e.to_string()),
    };
    let path_str = path.to_string_lossy().into_owned();
    match media::find_by_path(&state.db, DEFAULT_PROJECT_ID, &path_str).await {
        Ok(Some(_)) => return Outcome::Duplicate(path_str),
        Ok(None) => {}
        Err(e) => return fail(e.to_string()),
    }
    let tools = match state.tools() {
        Ok(t) => t,
        Err(e) => return fail(e.to_string()),
    };
    let info = match probe::probe(&tools.ffprobe, &path).await {
        Ok(i) => i,
        Err(e) => return fail(e.to_string()),
    };
    let size = std::fs::metadata(&path).map(|m| m.len() as i64).unwrap_or(0);
    let id = crate::database::new_id();
    let thumb = state.dirs.thumbnails.join(format!("{id}.jpg"));
    let thumb_ok = thumbnail::write_thumbnail(&tools.ffmpeg, &path, info.duration_sec, &thumb)
        .await
        .is_ok()
        && thumb.is_file();
    let thumb_str = thumb.to_string_lossy().into_owned();
    let file_name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    match media::insert(
        &state.db,
        media::NewMedia {
            id: &id,
            project_id: DEFAULT_PROJECT_ID,
            path: &path_str,
            file_name: &file_name,
            size_bytes: size,
            probe: &info,
            thumbnail_path: thumb_ok.then_some(thumb_str.as_str()),
        },
    )
    .await
    {
        Ok(item) => Outcome::Imported(item),
        Err(e) => fail(e.to_string()),
    }
}

async fn import_paths(app: &AppHandle, state: &AppState, paths_in: Vec<String>) -> AppResult<ImportReport> {
    state.tools()?;
    let outcomes: Vec<Outcome> = stream::iter(paths_in)
        .map(|p| import_one(state, p))
        .buffer_unordered(4)
        .collect()
        .await;
    let mut report = ImportReport::default();
    for o in outcomes {
        match o {
            Outcome::Imported(item) => {
                let _ = app.asset_protocol_scope().allow_file(&item.path);
                report.imported.push(item);
            }
            Outcome::Duplicate(p) => report.duplicates.push(p),
            Outcome::Failed(f) => report.failed.push(f),
        }
    }
    report.imported.sort_by(|a, b| a.file_name.cmp(&b.file_name));
    Ok(report)
}

#[tauri::command]
pub async fn list_media(app: AppHandle, state: State<'_, AppState>) -> AppResult<Vec<media::MediaItem>> {
    let items = media::list(&state.db, DEFAULT_PROJECT_ID).await?;
    let scope = app.asset_protocol_scope();
    for i in &items {
        let _ = scope.allow_file(&i.path);
    }
    Ok(items)
}

#[tauri::command]
pub async fn import_media(app: AppHandle, state: State<'_, AppState>, paths: Vec<String>) -> AppResult<ImportReport> {
    if paths.len() > MAX_SCAN_FILES {
        return Err(AppError::invalid(format!("Import at most {MAX_SCAN_FILES} files at once")));
    }
    import_paths(&app, &state, paths).await
}

#[tauri::command]
pub async fn import_directory(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    recursive: bool,
) -> AppResult<ImportReport> {
    let dir = paths::validate_directory(&path)?;
    let files = tokio::task::spawn_blocking(move || paths::scan_video_files(&dir, recursive, MAX_SCAN_FILES))
        .await
        .map_err(|e| AppError::Internal(e.to_string()))??;
    if files.is_empty() {
        return Err(AppError::invalid("No supported video files were found in that folder"));
    }
    let list = files.into_iter().map(|p: PathBuf| p.to_string_lossy().into_owned()).collect();
    import_paths(&app, &state, list).await
}

#[tauri::command]
pub async fn remove_media(state: State<'_, AppState>, ids: Vec<String>) -> AppResult<()> {
    let removed = media::delete(&state.db, &ids).await?;
    for m in removed {
        if let Some(t) = m.thumbnail_path {
            let _ = tokio::fs::remove_file(t).await;
        }
    }
    Ok(())
}

/// JPEG frame as a data URL. Used for codecs the webview cannot play (e.g. ProRes, HEVC on some systems).
#[tauri::command]
pub async fn get_preview_frame(
    state: State<'_, AppState>,
    media_id: String,
    time_sec: f64,
    max_width: u32,
) -> AppResult<String> {
    let item = media::get(&state.db, &media_id).await?;
    let path = paths::validate_video_file(&item.path)?;
    let tools = state.tools()?;
    let t = if time_sec.is_finite() { time_sec.clamp(0.0, item.duration_sec.max(0.0)) } else { 0.0 };
    let bytes = thumbnail::extract_frame(&tools.ffmpeg, &path, t, max_width).await?;
    if bytes.is_empty() {
        return Err(AppError::InvalidMedia("Could not decode a frame at that position".into()));
    }
    Ok(format!(
        "data:image/jpeg;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}
