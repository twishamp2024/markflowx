//! Persistent processing jobs. The queue is fully recoverable from this table.

use super::{now, Db};
use crate::error::{AppError, AppResult};
use crate::watermark::settings::{AnimationSettings, ExportSettings};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum JobStatus {
    Queued,
    Running,
    Completed,
    Failed,
    Cancelled,
}

impl JobStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            JobStatus::Queued => "queued",
            JobStatus::Running => "running",
            JobStatus::Completed => "completed",
            JobStatus::Failed => "failed",
            JobStatus::Cancelled => "cancelled",
        }
    }
    fn parse(s: &str) -> Self {
        match s {
            "queued" => JobStatus::Queued,
            "running" => JobStatus::Running,
            "completed" => JobStatus::Completed,
            "cancelled" => JobStatus::Cancelled,
            _ => JobStatus::Failed,
        }
    }
    pub fn is_finished(self) -> bool {
        matches!(self, JobStatus::Completed | JobStatus::Failed | JobStatus::Cancelled)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    pub batch_id: String,
    pub media_id: Option<String>,
    pub input_path: String,
    pub output_path: String,
    pub overlay_path: String,
    pub profile_id: Option<String>,
    pub profile_name: String,
    pub settings: ExportSettings,
    pub animation: AnimationSettings,
    pub out_width: u32,
    pub out_height: u32,
    pub duration_sec: f64,
    pub has_audio: bool,
    pub audio_codec: Option<String>,
    pub status: JobStatus,
    pub progress: f64,
    pub error: Option<String>,
    pub encoder: Option<String>,
    pub attempts: i64,
    pub created_at: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
}

#[derive(sqlx::FromRow)]
struct JobRow {
    id: String,
    batch_id: String,
    media_id: Option<String>,
    input_path: String,
    output_path: String,
    overlay_path: String,
    profile_id: Option<String>,
    profile_name: String,
    settings: String,
    animation: String,
    out_width: i64,
    out_height: i64,
    duration_sec: f64,
    has_audio: bool,
    audio_codec: Option<String>,
    status: String,
    progress: f64,
    error: Option<String>,
    encoder: Option<String>,
    attempts: i64,
    created_at: String,
    started_at: Option<String>,
    finished_at: Option<String>,
}

impl TryFrom<JobRow> for Job {
    type Error = AppError;
    fn try_from(r: JobRow) -> AppResult<Self> {
        Ok(Job {
            settings: serde_json::from_str(&r.settings)?,
            animation: serde_json::from_str(&r.animation)?,
            status: JobStatus::parse(&r.status),
            id: r.id,
            batch_id: r.batch_id,
            media_id: r.media_id,
            input_path: r.input_path,
            output_path: r.output_path,
            overlay_path: r.overlay_path,
            profile_id: r.profile_id,
            profile_name: r.profile_name,
            out_width: r.out_width as u32,
            out_height: r.out_height as u32,
            duration_sec: r.duration_sec,
            has_audio: r.has_audio,
            audio_codec: r.audio_codec,
            progress: r.progress,
            error: r.error,
            encoder: r.encoder,
            attempts: r.attempts,
            created_at: r.created_at,
            started_at: r.started_at,
            finished_at: r.finished_at,
        })
    }
}

fn convert(rows: Vec<JobRow>) -> Vec<Job> {
    rows.into_iter()
        .filter_map(|r| match Job::try_from(r) {
            Ok(j) => Some(j),
            Err(e) => {
                log::warn!("skipping unreadable job row: {e}");
                None
            }
        })
        .collect()
}

pub async fn insert(db: &Db, j: &Job) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO jobs (id, batch_id, media_id, input_path, output_path, overlay_path, profile_id, profile_name,
            settings, animation, out_width, out_height, duration_sec, has_audio, audio_codec, status, progress,
            error, encoder, attempts, created_at, started_at, finished_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&j.id)
    .bind(&j.batch_id)
    .bind(&j.media_id)
    .bind(&j.input_path)
    .bind(&j.output_path)
    .bind(&j.overlay_path)
    .bind(&j.profile_id)
    .bind(&j.profile_name)
    .bind(serde_json::to_string(&j.settings)?)
    .bind(serde_json::to_string(&j.animation)?)
    .bind(j.out_width as i64)
    .bind(j.out_height as i64)
    .bind(j.duration_sec)
    .bind(j.has_audio)
    .bind(&j.audio_codec)
    .bind(j.status.as_str())
    .bind(j.progress)
    .bind(&j.error)
    .bind(&j.encoder)
    .bind(j.attempts)
    .bind(&j.created_at)
    .bind(&j.started_at)
    .bind(&j.finished_at)
    .execute(db)
    .await?;
    Ok(())
}

pub async fn get(db: &Db, id: &str) -> AppResult<Job> {
    let row = sqlx::query_as::<_, JobRow>("SELECT * FROM jobs WHERE id = ?")
        .bind(id)
        .fetch_optional(db)
        .await?
        .ok_or_else(|| AppError::not_found("Job not found"))?;
    Job::try_from(row)
}

pub async fn list(db: &Db) -> AppResult<Vec<Job>> {
    let rows = sqlx::query_as::<_, JobRow>("SELECT * FROM jobs ORDER BY created_at ASC, rowid ASC")
        .fetch_all(db)
        .await?;
    Ok(convert(rows))
}

pub async fn next_queued(db: &Db, exclude: &[String]) -> AppResult<Option<Job>> {
    let rows = sqlx::query_as::<_, JobRow>(
        "SELECT * FROM jobs WHERE status = 'queued' ORDER BY created_at ASC, rowid ASC LIMIT 16",
    )
    .fetch_all(db)
    .await?;
    Ok(convert(rows).into_iter().find(|j| !exclude.contains(&j.id)))
}

pub async fn active_output_paths(db: &Db) -> AppResult<Vec<String>> {
    let rows: Vec<(String,)> =
        sqlx::query_as("SELECT output_path FROM jobs WHERE status IN ('queued', 'running')")
            .fetch_all(db)
            .await?;
    Ok(rows.into_iter().map(|r| r.0).collect())
}

/// Moves a job from `queued` to `running`. Returns `false` if the job is no longer
/// queued (e.g. it was cancelled after the scheduler picked it), in which case it must not run.
pub async fn mark_running(db: &Db, id: &str, encoder: &str) -> AppResult<bool> {
    let res = sqlx::query(
        "UPDATE jobs SET status = 'running', progress = 0, error = NULL, encoder = ?, started_at = ?,
            finished_at = NULL, attempts = attempts + 1 WHERE id = ? AND status = 'queued'",
    )
    .bind(encoder)
    .bind(now())
    .bind(id)
    .execute(db)
    .await?;
    Ok(res.rows_affected() > 0)
}

pub async fn set_progress(db: &Db, id: &str, progress: f64) -> AppResult<()> {
    sqlx::query("UPDATE jobs SET progress = ? WHERE id = ? AND status = 'running'")
        .bind(progress.clamp(0.0, 1.0))
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}

pub async fn set_encoder(db: &Db, id: &str, encoder: &str) -> AppResult<()> {
    sqlx::query("UPDATE jobs SET encoder = ? WHERE id = ?")
        .bind(encoder)
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}

pub async fn set_output_path(db: &Db, id: &str, path: &str) -> AppResult<()> {
    sqlx::query("UPDATE jobs SET output_path = ? WHERE id = ?")
        .bind(path)
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}

pub async fn finish(db: &Db, id: &str, status: JobStatus, error: Option<&str>) -> AppResult<()> {
    let progress_sql = if status == JobStatus::Completed { "1.0" } else { "progress" };
    sqlx::query(&format!(
        "UPDATE jobs SET status = ?, error = ?, finished_at = ?, progress = {progress_sql} WHERE id = ?"
    ))
    .bind(status.as_str())
    .bind(error)
    .bind(now())
    .bind(id)
    .execute(db)
    .await?;
    Ok(())
}

/// Re-queues failed or cancelled jobs.
pub async fn requeue(db: &Db, id: &str) -> AppResult<bool> {
    let res = sqlx::query(
        "UPDATE jobs SET status = 'queued', progress = 0, error = NULL, finished_at = NULL, started_at = NULL
         WHERE id = ? AND status IN ('failed', 'cancelled')",
    )
    .bind(id)
    .execute(db)
    .await?;
    Ok(res.rows_affected() > 0)
}

/// Marks queued jobs as cancelled (running jobs are cancelled by the worker).
pub async fn cancel_queued(db: &Db, id: &str) -> AppResult<bool> {
    let res = sqlx::query("UPDATE jobs SET status = 'cancelled', finished_at = ? WHERE id = ? AND status = 'queued'")
        .bind(now())
        .bind(id)
        .execute(db)
        .await?;
    Ok(res.rows_affected() > 0)
}

pub async fn delete_finished(db: &Db, id: Option<&str>) -> AppResult<Vec<Job>> {
    let targets: Vec<Job> = list(db)
        .await?
        .into_iter()
        .filter(|j| j.status.is_finished() && id.is_none_or(|id| j.id == id))
        .collect();
    for j in &targets {
        sqlx::query("DELETE FROM jobs WHERE id = ?").bind(&j.id).execute(db).await?;
    }
    Ok(targets)
}

/// Startup recovery: jobs left `running` by a crash or forced quit go back to the queue.
pub async fn recover_interrupted(db: &Db) -> AppResult<Vec<Job>> {
    let interrupted: Vec<Job> = list(db)
        .await?
        .into_iter()
        .filter(|j| j.status == JobStatus::Running)
        .collect();
    sqlx::query(
        "UPDATE jobs SET status = 'queued', progress = 0, started_at = NULL,
            error = 'Interrupted — restarted after application restart'
         WHERE status = 'running'",
    )
    .execute(db)
    .await?;
    Ok(interrupted)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::database::connect_memory;

    pub(crate) fn job(id: &str) -> Job {
        Job {
            id: id.into(),
            batch_id: "b".into(),
            media_id: None,
            input_path: "/in.mp4".into(),
            output_path: format!("/out/{id}.mp4"),
            overlay_path: "/o.png".into(),
            profile_id: None,
            profile_name: "P".into(),
            settings: ExportSettings::default(),
            animation: AnimationSettings::default(),
            out_width: 1920,
            out_height: 1080,
            duration_sec: 10.0,
            has_audio: true,
            audio_codec: Some("aac".into()),
            status: JobStatus::Queued,
            progress: 0.0,
            error: None,
            encoder: None,
            attempts: 0,
            created_at: now(),
            started_at: None,
            finished_at: None,
        }
    }

    #[tokio::test]
    async fn lifecycle_and_cancel_race() {
        let db = connect_memory().await.unwrap();
        insert(&db, &job("a")).await.unwrap();
        insert(&db, &job("b")).await.unwrap();

        // A job cancelled after being picked must not be moved to running.
        assert!(cancel_queued(&db, "a").await.unwrap());
        assert!(!mark_running(&db, "a", "libx264").await.unwrap());
        assert_eq!(get(&db, "a").await.unwrap().status, JobStatus::Cancelled);

        assert!(mark_running(&db, "b", "libx264").await.unwrap());
        assert!(!cancel_queued(&db, "b").await.unwrap(), "running jobs are cancelled via their token");
        // Simulated crash: running jobs are re-queued on recovery.
        let recovered = recover_interrupted(&db).await.unwrap();
        assert_eq!(recovered.len(), 1);
        assert_eq!(get(&db, "b").await.unwrap().status, JobStatus::Queued);

        // Retrying a cancelled job re-queues it.
        assert!(requeue(&db, "a").await.unwrap());
        assert_eq!(next_queued(&db, &[]).await.unwrap().map(|j| j.id), Some("a".to_string()));
        assert_eq!(next_queued(&db, &["a".into()]).await.unwrap().map(|j| j.id), Some("b".to_string()));
    }
}
