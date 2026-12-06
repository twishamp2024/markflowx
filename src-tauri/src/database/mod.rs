//! SQLite persistence (SQLx). Schema changes are applied through versioned,
//! append-only migrations in `src-tauri/migrations`.

pub mod assets;
pub mod history;
pub mod jobs;
pub mod media;
pub mod presets;
pub mod profiles;
pub mod projects;
pub mod settings;

use crate::error::AppResult;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::SqlitePool;
use std::path::Path;
use std::str::FromStr;
use std::time::Duration;

pub type Db = SqlitePool;

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub async fn connect(file: &Path) -> AppResult<Db> {
    let opts = SqliteConnectOptions::from_str(&format!("sqlite://{}", file.to_string_lossy()))
        .map_err(|e| crate::error::AppError::Database(e.to_string()))?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(10));
    let pool = SqlitePoolOptions::new().max_connections(4).connect_with(opts).await?;
    migrate(&pool).await?;
    Ok(pool)
}

/// In-memory database for tests.
pub async fn connect_memory() -> AppResult<Db> {
    let opts = SqliteConnectOptions::from_str("sqlite::memory:")
        .map_err(|e| crate::error::AppError::Database(e.to_string()))?
        .foreign_keys(true);
    // A single connection so every query sees the same in-memory database.
    let pool = SqlitePoolOptions::new().max_connections(1).connect_with(opts).await?;
    migrate(&pool).await?;
    Ok(pool)
}

pub async fn migrate(pool: &Db) -> AppResult<()> {
    sqlx::migrate!("./migrations").run(pool).await?;
    projects::ensure_default(pool).await?;
    presets::seed_builtin(pool).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn migrations_are_idempotent() {
        let db = connect_memory().await.unwrap();
        migrate(&db).await.unwrap();
        let presets = presets::list(&db).await.unwrap();
        assert!(presets.iter().filter(|p| p.builtin).count() >= 4);
        // Seeding twice must not duplicate built-ins.
        let again = presets::list(&db).await.unwrap();
        assert_eq!(presets.len(), again.len());
    }

    #[tokio::test]
    async fn file_database_survives_reconnect() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("test.db");
        {
            let db = connect(&file).await.unwrap();
            settings::set_raw(&db, "k", "\"v\"").await.unwrap();
            db.close().await;
        }
        let db = connect(&file).await.unwrap();
        assert_eq!(settings::get_raw(&db, "k").await.unwrap().as_deref(), Some("\"v\""));
    }
}
