//! Export presets (built-in and user-defined).

use super::{new_id, now, Db};
use crate::error::{AppError, AppResult};
use crate::watermark::settings::{
    AudioMode, Container, EncoderSpeed, ExportSettings, RateControl, Resolution, VideoCodec,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPreset {
    pub id: String,
    pub name: String,
    pub builtin: bool,
    pub settings: ExportSettings,
    pub created_at: String,
}

#[derive(sqlx::FromRow)]
struct Row {
    id: String,
    name: String,
    builtin: bool,
    settings: String,
    created_at: String,
}

fn builtins() -> Vec<(&'static str, &'static str, ExportSettings)> {
    let d = ExportSettings::default();
    vec![
        ("builtin-source-h264", "Source quality · H.264 MP4", ExportSettings { quality: 82, ..d.clone() }),
        (
            "builtin-1080p-h264",
            "1080p · H.264 MP4",
            ExportSettings { resolution: Resolution::ShortEdge { size: 1080 }, ..d.clone() },
        ),
        (
            "builtin-720p-social",
            "720p social · H.264 MP4",
            ExportSettings {
                resolution: Resolution::ShortEdge { size: 720 },
                quality: 68,
                speed: EncoderSpeed::Fast,
                ..d.clone()
            },
        ),
        (
            "builtin-hevc",
            "Efficient · H.265 MP4",
            ExportSettings { video_codec: VideoCodec::H265, quality: 75, ..d.clone() },
        ),
        (
            "builtin-webm-vp9",
            "Web · VP9 WebM",
            ExportSettings { container: Container::Webm, video_codec: VideoCodec::Vp9, ..d.clone() },
        ),
        (
            "builtin-prores-master",
            "Master · ProRes MOV",
            ExportSettings {
                container: Container::Mov,
                video_codec: VideoCodec::Prores,
                quality: 90,
                audio: AudioMode::Auto,
                rate_control: RateControl::Quality,
                hardware_acceleration: false,
                ..d
            },
        ),
    ]
}

pub async fn seed_builtin(db: &Db) -> AppResult<()> {
    for (id, name, settings) in builtins() {
        sqlx::query("INSERT OR IGNORE INTO export_presets (id, name, builtin, settings, created_at) VALUES (?, ?, 1, ?, ?)")
            .bind(id)
            .bind(name)
            .bind(serde_json::to_string(&settings)?)
            .bind(now())
            .execute(db)
            .await?;
    }
    Ok(())
}

pub async fn list(db: &Db) -> AppResult<Vec<ExportPreset>> {
    let rows = sqlx::query_as::<_, Row>("SELECT * FROM export_presets ORDER BY builtin DESC, created_at ASC")
        .fetch_all(db)
        .await?;
    Ok(rows
        .into_iter()
        .filter_map(|r| {
            Some(ExportPreset {
                settings: serde_json::from_str(&r.settings).ok()?,
                id: r.id,
                name: r.name,
                builtin: r.builtin,
                created_at: r.created_at,
            })
        })
        .collect())
}

pub async fn save(db: &Db, id: Option<String>, name: &str, settings: &ExportSettings) -> AppResult<ExportPreset> {
    settings.validate()?;
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::invalid("Preset name is required"));
    }
    if let Some(id) = &id {
        let builtin: Option<(bool,)> = sqlx::query_as("SELECT builtin FROM export_presets WHERE id = ?")
            .bind(id)
            .fetch_optional(db)
            .await?;
        if builtin.is_some_and(|b| b.0) {
            return Err(AppError::invalid("Built-in presets cannot be modified"));
        }
    }
    let id = id.unwrap_or_else(new_id);
    sqlx::query(
        "INSERT INTO export_presets (id, name, builtin, settings, created_at) VALUES (?, ?, 0, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, settings = excluded.settings",
    )
    .bind(&id)
    .bind(name)
    .bind(serde_json::to_string(settings)?)
    .bind(now())
    .execute(db)
    .await?;
    list(db)
        .await?
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| AppError::not_found("Preset not found"))
}

pub async fn delete(db: &Db, id: &str) -> AppResult<()> {
    let res = sqlx::query("DELETE FROM export_presets WHERE id = ? AND builtin = 0")
        .bind(id)
        .execute(db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::invalid("Preset not found or built-in"));
    }
    Ok(())
}
