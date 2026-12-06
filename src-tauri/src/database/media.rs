//! Imported media metadata.

use super::{now, Db};
use crate::error::AppResult;
use crate::media::probe::ProbeResult;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct MediaItem {
    pub id: String,
    pub project_id: String,
    pub path: String,
    pub file_name: String,
    pub size_bytes: i64,
    pub duration_sec: f64,
    pub width: i64,
    pub height: i64,
    pub rotation: i64,
    pub fps: f64,
    pub video_codec: String,
    pub audio_codec: Option<String>,
    pub has_audio: bool,
    pub bitrate: Option<i64>,
    pub container: String,
    pub thumbnail_path: Option<String>,
    pub imported_at: String,
}

pub struct NewMedia<'a> {
    pub id: &'a str,
    pub project_id: &'a str,
    pub path: &'a str,
    pub file_name: &'a str,
    pub size_bytes: i64,
    pub probe: &'a ProbeResult,
    pub thumbnail_path: Option<&'a str>,
}

pub async fn insert(db: &Db, m: NewMedia<'_>) -> AppResult<MediaItem> {
    sqlx::query(
        "INSERT INTO media (id, project_id, path, file_name, size_bytes, duration_sec, width, height,
            rotation, fps, video_codec, audio_codec, has_audio, bitrate, container, thumbnail_path, imported_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(m.id)
    .bind(m.project_id)
    .bind(m.path)
    .bind(m.file_name)
    .bind(m.size_bytes)
    .bind(m.probe.duration_sec)
    .bind(m.probe.width as i64)
    .bind(m.probe.height as i64)
    .bind(m.probe.rotation as i64)
    .bind(m.probe.fps)
    .bind(&m.probe.video_codec)
    .bind(&m.probe.audio_codec)
    .bind(m.probe.has_audio)
    .bind(m.probe.bitrate)
    .bind(&m.probe.container)
    .bind(m.thumbnail_path)
    .bind(now())
    .execute(db)
    .await?;
    get(db, m.id).await
}

pub async fn get(db: &Db, id: &str) -> AppResult<MediaItem> {
    Ok(sqlx::query_as::<_, MediaItem>("SELECT * FROM media WHERE id = ?")
        .bind(id)
        .fetch_one(db)
        .await?)
}

pub async fn find_by_path(db: &Db, project_id: &str, path: &str) -> AppResult<Option<MediaItem>> {
    Ok(sqlx::query_as::<_, MediaItem>("SELECT * FROM media WHERE project_id = ? AND path = ?")
        .bind(project_id)
        .bind(path)
        .fetch_optional(db)
        .await?)
}

pub async fn list(db: &Db, project_id: &str) -> AppResult<Vec<MediaItem>> {
    Ok(sqlx::query_as::<_, MediaItem>(
        "SELECT * FROM media WHERE project_id = ? ORDER BY imported_at DESC, file_name ASC",
    )
    .bind(project_id)
    .fetch_all(db)
    .await?)
}

pub async fn list_all_paths(db: &Db) -> AppResult<Vec<String>> {
    let rows: Vec<(String,)> = sqlx::query_as("SELECT path FROM media").fetch_all(db).await?;
    Ok(rows.into_iter().map(|r| r.0).collect())
}

pub async fn delete(db: &Db, ids: &[String]) -> AppResult<Vec<MediaItem>> {
    let mut removed = Vec::new();
    for id in ids {
        if let Ok(item) = get(db, id).await {
            sqlx::query("DELETE FROM media WHERE id = ?").bind(id).execute(db).await?;
            removed.push(item);
        }
    }
    Ok(removed)
}
