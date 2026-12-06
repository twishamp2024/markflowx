//! Watermark image assets (logos). Files are copied into the app data
//! directory so profiles keep working if the original file moves.

use super::{now, Db};
use crate::error::AppResult;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    pub id: String,
    pub file_name: String,
    pub mime: String,
    pub path: String,
    pub size_bytes: i64,
    pub created_at: String,
}

pub async fn insert(db: &Db, id: &str, file_name: &str, mime: &str, path: &str, size: i64) -> AppResult<Asset> {
    sqlx::query("INSERT INTO assets (id, file_name, mime, path, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(id)
        .bind(file_name)
        .bind(mime)
        .bind(path)
        .bind(size)
        .bind(now())
        .execute(db)
        .await?;
    get(db, id).await
}

pub async fn get(db: &Db, id: &str) -> AppResult<Asset> {
    Ok(sqlx::query_as::<_, Asset>("SELECT * FROM assets WHERE id = ?")
        .bind(id)
        .fetch_one(db)
        .await?)
}
