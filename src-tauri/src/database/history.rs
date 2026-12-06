//! Completed export history.

use super::{new_id, now, Db};
use crate::error::AppResult;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub job_id: Option<String>,
    pub input_path: String,
    pub output_path: String,
    pub profile_name: String,
    pub encoder: String,
    pub out_width: i64,
    pub out_height: i64,
    pub output_size: i64,
    pub elapsed_ms: i64,
    pub finished_at: String,
}

pub struct NewHistory<'a> {
    pub job_id: &'a str,
    pub input_path: &'a str,
    pub output_path: &'a str,
    pub profile_name: &'a str,
    pub encoder: &'a str,
    pub out_width: i64,
    pub out_height: i64,
    pub output_size: i64,
    pub elapsed_ms: i64,
}

pub async fn insert(db: &Db, h: NewHistory<'_>) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO export_history (id, job_id, input_path, output_path, profile_name, encoder,
            out_width, out_height, output_size, elapsed_ms, finished_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(new_id())
    .bind(h.job_id)
    .bind(h.input_path)
    .bind(h.output_path)
    .bind(h.profile_name)
    .bind(h.encoder)
    .bind(h.out_width)
    .bind(h.out_height)
    .bind(h.output_size)
    .bind(h.elapsed_ms)
    .bind(now())
    .execute(db)
    .await?;
    Ok(())
}

pub async fn list(db: &Db, limit: i64) -> AppResult<Vec<HistoryEntry>> {
    Ok(sqlx::query_as::<_, HistoryEntry>("SELECT * FROM export_history ORDER BY finished_at DESC LIMIT ?")
        .bind(limit.clamp(1, 5000))
        .fetch_all(db)
        .await?)
}

pub async fn clear(db: &Db) -> AppResult<()> {
    sqlx::query("DELETE FROM export_history").execute(db).await?;
    Ok(())
}
