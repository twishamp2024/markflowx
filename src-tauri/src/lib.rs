//! MarkFlowX backend.
//!
//! Module map:
//! * `commands`  – Tauri command handlers (typed IPC boundary)
//! * `database`  – SQLite persistence and migrations
//! * `media`     – FFmpeg discovery, probing, thumbnails, encoder detection
//! * `watermark` – export settings and FFmpeg composition
//! * `queue`     – persistent batch processing queue
//! * `paths`     – path validation and output naming

pub mod commands;
pub mod database;
pub mod error;
pub mod media;
pub mod paths;
pub mod queue;
pub mod state;
pub mod watermark;

use database::jobs::Job;
use queue::progress::JobProgress;
use queue::{EventSink, QueueService};
use state::{AppDirs, AppState};
use std::sync::{Arc, RwLock};
use tauri::{AppHandle, Emitter, Manager};

pub const EVENT_JOB_UPDATED: &str = "queue:job-updated";
pub const EVENT_JOB_PROGRESS: &str = "queue:progress";
pub const EVENT_JOB_REMOVED: &str = "queue:job-removed";

struct TauriSink(AppHandle);

impl EventSink for TauriSink {
    fn job_updated(&self, job: &Job) {
        let _ = self.0.emit(EVENT_JOB_UPDATED, job);
    }
    fn job_progress(&self, progress: &JobProgress) {
        let _ = self.0.emit(EVENT_JOB_PROGRESS, progress);
    }
    fn job_removed(&self, id: &str) {
        let _ = self.0.emit(EVENT_JOB_REMOVED, id);
    }
}

async fn init_state(app: &AppHandle) -> Result<AppState, Box<dyn std::error::Error>> {
    let data = app.path().app_data_dir()?;
    let cache = app.path().app_cache_dir()?;
    let dirs = AppDirs::new(data, cache);
    dirs.create_all()?;

    let db = database::connect(&dirs.data.join("markflowx.db")).await?;
    let settings = database::settings::load(&db).await?;

    let tools = Arc::new(RwLock::new(None));
    let caps = Arc::new(RwLock::new(Default::default()));
    let queue = QueueService::new(
        db.clone(),
        tools.clone(),
        caps.clone(),
        Arc::new(TauriSink(app.clone())),
        dirs.overlays.clone(),
        settings.concurrency as usize,
        settings.queue_paused,
    );
    let recovered = queue.recover().await?;
    if recovered > 0 {
        log::info!("re-queued {recovered} job(s) interrupted by the previous session");
    }

    // The webview may load thumbnails; source videos are allowed individually on import.
    let _ = app.asset_protocol_scope().allow_directory(&dirs.thumbnails, false);

    Ok(AppState {
        db,
        dirs,
        resource_dir: app.path().resource_dir().ok(),
        tools,
        tools_error: RwLock::new(None),
        caps,
        queue,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// Maximizes the main window when its default size does not fit the monitor's
/// work area (e.g. 1366×768 laptops), so no part of the UI starts off-screen.
fn fit_window_to_screen(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    let (Ok(Some(monitor)), Ok(size)) = (window.current_monitor(), window.outer_size()) else { return };
    let area = monitor.work_area().size;
    if size.width > area.width || size.height > area.height {
        let _ = window.maximize();
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .level_for("sqlx", log::LevelFilter::Warn)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let state = tauri::async_runtime::block_on(init_state(&handle))?;
            // FFmpeg discovery runs before the queue starts so the first job sees the tools.
            let _ = tauri::async_runtime::block_on(async {
                let s = database::settings::load(&state.db).await?;
                match media::ffmpeg::locate(s.ffmpeg_path.as_deref(), s.ffprobe_path.as_deref(), state.resource_dir.as_deref()).await {
                    Ok(t) => {
                        *state.tools.write().unwrap() = Some(t);
                        Ok(())
                    }
                    Err(e) => {
                        *state.tools_error.write().unwrap() = Some(e.to_string());
                        Err(e)
                    }
                }
            });
            let queue = state.queue.clone();
            app.manage(state);

            tauri::async_runtime::spawn(queue.run());
            fit_window_to_screen(&handle);
            // Encoder detection runs test encodes, so keep it off the startup path.
            let h = handle.clone();
            tauri::async_runtime::spawn(async move {
                let state = h.state::<AppState>();
                let _ = commands::system::refresh_tools(&state).await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::media::list_media,
            commands::media::import_media,
            commands::media::import_directory,
            commands::media::remove_media,
            commands::media::get_preview_frame,
            commands::profiles::import_image_asset,
            commands::profiles::read_asset,
            commands::profiles::list_profiles,
            commands::profiles::save_profile,
            commands::profiles::delete_profile,
            commands::profiles::export_profile,
            commands::profiles::import_profile,
            commands::queue::plan_exports,
            commands::queue::enqueue_jobs,
            commands::queue::list_jobs,
            commands::queue::cancel_job,
            commands::queue::cancel_all_jobs,
            commands::queue::retry_job,
            commands::queue::remove_jobs,
            commands::queue::set_queue_paused,
            commands::queue::list_presets,
            commands::queue::save_preset,
            commands::queue::delete_preset,
            commands::queue::list_history,
            commands::queue::clear_history,
            commands::system::get_system_info,
            commands::system::get_settings,
            commands::system::save_settings,
            commands::system::redetect_ffmpeg,
            commands::system::get_project,
            commands::system::save_project_state,
            commands::system::reveal_in_folder,
            commands::system::open_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MarkFlowX");
}
