//! Projects (workspaces). The `data` column holds the frontend's versioned
//! studio session (selected media, working layers…) as JSON.

use super::{now, Db};
use crate::error::AppResult;
use serde::{Deserialize, Serialize};

pub const DEFAULT_PROJECT_ID: &str = "default";
pub const CURRENT_PROJECT_SCHEMA: i64 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub schema_version: i64,
    pub data: String,
    pub created_at: String,
    pub updated_at: String,
}

pub async fn ensure_default(db: &Db) -> AppResult<()> {
    let ts = now();
    sqlx::query(
        "INSERT OR IGNORE INTO projects (id, name, schema_version, data, created_at, updated_at)
         VALUES (?, 'Default Workspace', ?, '{}', ?, ?)",
    )
    .bind(DEFAULT_PROJECT_ID)
    .bind(CURRENT_PROJECT_SCHEMA)
    .bind(&ts)
    .bind(&ts)
    .execute(db)
    .await?;
    Ok(())
}

pub async fn get(db: &Db, id: &str) -> AppResult<Project> {
    Ok(sqlx::query_as::<_, Project>("SELECT * FROM projects WHERE id = ?")
        .bind(id)
        .fetch_one(db)
        .await?)
}

pub async fn save_data(db: &Db, id: &str, schema_version: i64, data: &str) -> AppResult<()> {
    sqlx::query("UPDATE projects SET data = ?, schema_version = ?, updated_at = ? WHERE id = ?")
        .bind(data)
        .bind(schema_version)
        .bind(now())
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}
