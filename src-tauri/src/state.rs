//! Shared application state managed by Tauri.

use crate::database::Db;
use crate::error::{AppError, AppResult};
use crate::media::encoders::EncoderCaps;
use crate::media::ffmpeg::FfmpegTools;
use crate::queue::QueueService;
use std::path::PathBuf;
use std::sync::{Arc, RwLock};

#[derive(Debug, Clone)]
pub struct AppDirs {
    pub data: PathBuf,
    pub thumbnails: PathBuf,
    pub overlays: PathBuf,
    pub assets: PathBuf,
}

impl AppDirs {
    pub fn new(data: PathBuf, cache: PathBuf) -> Self {
        Self {
            thumbnails: cache.join("thumbnails"),
            overlays: data.join("overlays"),
            assets: data.join("assets"),
            data,
        }
    }

    pub fn create_all(&self) -> std::io::Result<()> {
        for d in [&self.data, &self.thumbnails, &self.overlays, &self.assets] {
            std::fs::create_dir_all(d)?;
        }
        Ok(())
    }
}

pub struct AppState {
    pub db: Db,
    pub dirs: AppDirs,
    pub resource_dir: Option<PathBuf>,
    pub tools: Arc<RwLock<Option<FfmpegTools>>>,
    pub tools_error: RwLock<Option<String>>,
    pub caps: Arc<RwLock<EncoderCaps>>,
    pub queue: Arc<QueueService>,
}

impl AppState {
    pub fn tools(&self) -> AppResult<FfmpegTools> {
        self.tools.read().unwrap().clone().ok_or_else(|| {
            AppError::FfmpegMissing(
                self.tools_error
                    .read()
                    .unwrap()
                    .clone()
                    .unwrap_or_else(|| "FFmpeg was not found".into()),
            )
        })
    }
}
