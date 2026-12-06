//! Key/value application settings.

use super::Db;
use crate::error::AppResult;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub ffmpeg_path: Option<String>,
    pub ffprobe_path: Option<String>,
    /// Number of jobs encoded at the same time.
    pub concurrency: u32,
    pub queue_paused: bool,
    pub default_output_dir: Option<String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            ffmpeg_path: None,
            ffprobe_path: None,
            concurrency: 1,
            queue_paused: false,
            default_output_dir: None,
        }
    }
}

impl AppSettings {
    pub fn sanitized(mut self) -> Self {
        self.concurrency = self.concurrency.clamp(1, 4);
        self
    }
}

const KEY: &str = "app";

pub async fn get_raw(db: &Db, key: &str) -> AppResult<Option<String>> {
    let row: Option<(String,)> = sqlx::query_as("SELECT value FROM settings WHERE key = ?")
        .bind(key)
        .fetch_optional(db)
        .await?;
    Ok(row.map(|r| r.0))
}

pub async fn set_raw(db: &Db, key: &str, value: &str) -> AppResult<()> {
    sqlx::query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .bind(key)
        .bind(value)
        .execute(db)
        .await?;
    Ok(())
}

pub async fn load(db: &Db) -> AppResult<AppSettings> {
    Ok(match get_raw(db, KEY).await? {
        // Unknown/corrupt settings fall back to defaults instead of blocking startup.
        Some(json) => serde_json::from_str::<AppSettings>(&json).unwrap_or_default().sanitized(),
        None => AppSettings::default(),
    })
}

pub async fn save(db: &Db, s: &AppSettings) -> AppResult<AppSettings> {
    let s = s.clone().sanitized();
    set_raw(db, KEY, &serde_json::to_string(&s)?).await?;
    Ok(s)
}
