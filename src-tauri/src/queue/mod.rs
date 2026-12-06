//! Controlled, persistent processing queue.
//!
//! * Jobs live in SQLite, so the queue survives restarts and crashes.
//! * A single scheduler loop starts at most `concurrency` FFmpeg processes.
//! * Every job writes to a `.mfx-partial` file that is renamed only on success,
//!   so cancelled or crashed jobs never leave a half-written file under the
//!   final name, and source videos are never overwritten.

pub mod plan;
pub mod progress;

use crate::database::{self, history, jobs, jobs::Job, jobs::JobStatus, media, Db};
use crate::error::{AppError, AppResult};
use crate::media::encoders::EncoderCaps;
use crate::media::ffmpeg::{command, tail_lines, FfmpegTools};
use crate::paths;
use crate::watermark::compose::{build_args, ComposeSpec};
use crate::watermark::overlay::validate_overlay;
use crate::watermark::settings::{AnimationSettings, ExportSettings};
use base64::Engine;
use progress::{JobProgress, ProgressParser};
use serde::Deserialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;

/// Receives queue events (implemented with Tauri events in the app, no-op in tests).
pub trait EventSink: Send + Sync + 'static {
    fn job_updated(&self, job: &Job);
    fn job_progress(&self, progress: &JobProgress);
    fn job_removed(&self, _id: &str) {}
}

pub struct NullSink;
impl EventSink for NullSink {
    fn job_updated(&self, _: &Job) {}
    fn job_progress(&self, _: &JobProgress) {}
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnqueueRequest {
    pub media_id: String,
    pub profile_id: Option<String>,
    pub profile_name: String,
    pub settings: ExportSettings,
    pub animation: AnimationSettings,
    /// Full-frame transparent PNG (base64) rendered at the planned output size.
    pub overlay_png: String,
}

enum RunError {
    Cancelled,
    Failed(String),
}

pub struct QueueService {
    db: Db,
    tools: Arc<RwLock<Option<FfmpegTools>>>,
    caps: Arc<RwLock<EncoderCaps>>,
    sink: Arc<dyn EventSink>,
    overlay_dir: PathBuf,
    notify: Notify,
    running: Mutex<HashMap<String, CancellationToken>>,
    concurrency: AtomicUsize,
    paused: AtomicBool,
}

impl QueueService {
    pub fn new(
        db: Db,
        tools: Arc<RwLock<Option<FfmpegTools>>>,
        caps: Arc<RwLock<EncoderCaps>>,
        sink: Arc<dyn EventSink>,
        overlay_dir: PathBuf,
        concurrency: usize,
        paused: bool,
    ) -> Arc<Self> {
        Arc::new(Self {
            db,
            tools,
            caps,
            sink,
            overlay_dir,
            notify: Notify::new(),
            running: Mutex::new(HashMap::new()),
            concurrency: AtomicUsize::new(concurrency.clamp(1, 4)),
            paused: AtomicBool::new(paused),
        })
    }

    pub fn set_concurrency(&self, n: usize) {
        self.concurrency.store(n.clamp(1, 4), Ordering::SeqCst);
        self.notify.notify_one();
    }

    pub fn set_paused(&self, paused: bool) {
        self.paused.store(paused, Ordering::SeqCst);
        self.notify.notify_one();
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::SeqCst)
    }

    pub fn wake(&self) {
        self.notify.notify_one();
    }

    pub fn running_count(&self) -> usize {
        self.running.lock().unwrap().len()
    }

    /// Restores state after a restart: interrupted jobs are re-queued and their
    /// partial outputs removed.
    pub async fn recover(&self) -> AppResult<usize> {
        let interrupted = jobs::recover_interrupted(&self.db).await?;
        for j in &interrupted {
            let partial = paths::partial_path_for(Path::new(&j.output_path));
            let _ = tokio::fs::remove_file(&partial).await;
        }
        Ok(interrupted.len())
    }

    /// Scheduler loop. Spawn once per process.
    pub async fn run(self: Arc<Self>) {
        loop {
            if let Err(e) = self.fill_slots().await {
                log::error!("queue scheduler error: {e}");
            }
            tokio::select! {
                _ = self.notify.notified() => {}
                _ = tokio::time::sleep(Duration::from_secs(3)) => {}
            }
        }
    }

    async fn fill_slots(self: &Arc<Self>) -> AppResult<()> {
        loop {
            if self.is_paused() {
                return Ok(());
            }
            let running: Vec<String> = self.running.lock().unwrap().keys().cloned().collect();
            if running.len() >= self.concurrency.load(Ordering::SeqCst) {
                return Ok(());
            }
            let Some(job) = jobs::next_queued(&self.db, &running).await? else {
                return Ok(());
            };
            let token = CancellationToken::new();
            self.running.lock().unwrap().insert(job.id.clone(), token.clone());
            let this = Arc::clone(self);
            tokio::spawn(async move {
                let id = job.id.clone();
                this.execute(job, token).await;
                this.running.lock().unwrap().remove(&id);
                this.notify.notify_one();
            });
        }
    }

    async fn emit(&self, id: &str) {
        if let Ok(job) = jobs::get(&self.db, id).await {
            self.sink.job_updated(&job);
        }
    }

    async fn fail(&self, id: &str, msg: &str) {
        let _ = jobs::finish(&self.db, id, JobStatus::Failed, Some(msg)).await;
        self.emit(id).await;
    }

    async fn execute(&self, job: Job, token: CancellationToken) {
        let tools = self.tools.read().unwrap().clone();
        let Some(tools) = tools else {
            return self.fail(&job.id, "FFmpeg is not available. Configure it in Settings.").await;
        };
        let caps = self.caps.read().unwrap().clone();
        let Some(mut encoder) = caps.select(job.settings.video_codec, job.settings.hardware_acceleration) else {
            return self
                .fail(&job.id, &format!("No encoder available for {:?}", job.settings.video_codec))
                .await;
        };

        match jobs::mark_running(&self.db, &job.id, &encoder).await {
            Ok(true) => {}
            // Cancelled (or removed) between being picked and starting: do not run it.
            Ok(false) => return self.emit(&job.id).await,
            Err(e) => return self.fail(&job.id, &e.to_string()).await,
        }
        self.emit(&job.id).await;
        let started = Instant::now();

        let input = PathBuf::from(&job.input_path);
        if !input.is_file() {
            return self.fail(&job.id, "Source video no longer exists").await;
        }
        let overlay = PathBuf::from(&job.overlay_path);
        if !overlay.is_file() {
            return self.fail(&job.id, "Watermark overlay is missing; remove the job and add it again").await;
        }

        // Re-check the destination in case a file appeared since the job was queued.
        let mut output = PathBuf::from(&job.output_path);
        if output.exists() && !job.settings.overwrite {
            let dir = output.parent().map(Path::to_path_buf).unwrap_or_default();
            let stem = output.file_stem().unwrap_or_default().to_string_lossy().into_owned();
            match paths::unique_output_path(&dir, &stem, job.settings.container.extension(), &input, &[], false) {
                Ok(p) => {
                    output = p;
                    let _ = jobs::set_output_path(&self.db, &job.id, &output.to_string_lossy()).await;
                }
                Err(e) => return self.fail(&job.id, &e.to_string()).await,
            }
        }
        if paths::same_file(&output, &input) {
            return self.fail(&job.id, "Refusing to overwrite the source video").await;
        }
        if let Some(parent) = output.parent() {
            if let Err(e) = tokio::fs::create_dir_all(parent).await {
                return self.fail(&job.id, &format!("Cannot create output folder: {e}")).await;
            }
        }
        let partial = paths::partial_path_for(&output);

        let media = match &job.media_id {
            Some(id) => media::get(&self.db, id).await.ok(),
            None => None,
        };
        let (src_w, src_h) = media
            .map(|m| (m.width as u32, m.height as u32))
            .unwrap_or((job.out_width, job.out_height));

        let mut spec = ComposeSpec {
            input: input.clone(),
            overlay,
            output: partial.clone(),
            src_width: src_w,
            src_height: src_h,
            out_width: job.out_width,
            out_height: job.out_height,
            duration_sec: job.duration_sec,
            has_audio: job.has_audio,
            audio_codec: job.audio_codec.clone(),
            settings: job.settings.clone(),
            animation: job.animation.clone(),
            encoder: encoder.clone(),
        };

        let mut result = self.run_ffmpeg(&tools.ffmpeg, build_args(&spec), &job, &token).await;

        // Hardware encoders can fail on unusual inputs or busy GPUs: fall back to software once.
        if let Err(RunError::Failed(ref msg)) = result {
            if caps.hardware.contains(&encoder) {
                if let Some(sw) = caps.software_fallback(job.settings.video_codec) {
                    log::warn!("hardware encoder {encoder} failed ({msg}); retrying with {sw}");
                    let _ = tokio::fs::remove_file(&partial).await;
                    encoder = sw;
                    spec.encoder = encoder.clone();
                    let _ = jobs::set_encoder(&self.db, &job.id, &encoder).await;
                    self.emit(&job.id).await;
                    result = self.run_ffmpeg(&tools.ffmpeg, build_args(&spec), &job, &token).await;
                }
            }
        }

        match result {
            Ok(()) => {
                if job.settings.overwrite && output.exists() {
                    let _ = tokio::fs::remove_file(&output).await;
                }
                if let Err(e) = tokio::fs::rename(&partial, &output).await {
                    let _ = tokio::fs::remove_file(&partial).await;
                    return self.fail(&job.id, &format!("Could not finalize output: {e}")).await;
                }
                let size = tokio::fs::metadata(&output).await.map(|m| m.len() as i64).unwrap_or(0);
                let _ = jobs::finish(&self.db, &job.id, JobStatus::Completed, None).await;
                let _ = history::insert(
                    &self.db,
                    history::NewHistory {
                        job_id: &job.id,
                        input_path: &job.input_path,
                        output_path: &output.to_string_lossy(),
                        profile_name: &job.profile_name,
                        encoder: &encoder,
                        out_width: job.out_width as i64,
                        out_height: job.out_height as i64,
                        output_size: size,
                        elapsed_ms: started.elapsed().as_millis() as i64,
                    },
                )
                .await;
                self.emit(&job.id).await;
            }
            Err(RunError::Cancelled) => {
                let _ = tokio::fs::remove_file(&partial).await;
                let _ = jobs::finish(&self.db, &job.id, JobStatus::Cancelled, None).await;
                self.emit(&job.id).await;
            }
            Err(RunError::Failed(msg)) => {
                let _ = tokio::fs::remove_file(&partial).await;
                self.fail(&job.id, &msg).await;
            }
        }
    }

    async fn run_ffmpeg(
        &self,
        ffmpeg: &Path,
        args: Vec<String>,
        job: &Job,
        token: &CancellationToken,
    ) -> Result<(), RunError> {
        if token.is_cancelled() {
            return Err(RunError::Cancelled);
        }
        let mut child = command(ffmpeg)
            .args(&args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| RunError::Failed(format!("Failed to start FFmpeg: {e}")))?;

        let stdout = child.stdout.take().expect("stdout piped");
        let stderr = child.stderr.take().expect("stderr piped");
        let stderr_task = tokio::spawn(async move {
            let mut buf = String::new();
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(l)) = lines.next_line().await {
                if buf.len() < 64 * 1024 {
                    buf.push_str(&l);
                    buf.push('\n');
                }
            }
            buf
        });

        let mut parser = ProgressParser::new(&job.id, job.duration_sec);
        let mut lines = BufReader::new(stdout).lines();
        let mut last_emit = Instant::now() - Duration::from_secs(1);
        let mut last_db = Instant::now();
        loop {
            tokio::select! {
                _ = token.cancelled() => {
                    let _ = child.kill().await;
                    return Err(RunError::Cancelled);
                }
                line = lines.next_line() => match line {
                    Ok(Some(l)) => {
                        if let Some(p) = parser.feed(&l) {
                            if last_emit.elapsed() >= Duration::from_millis(200) || p.progress >= 1.0 {
                                self.sink.job_progress(&p);
                                last_emit = Instant::now();
                            }
                            if last_db.elapsed() >= Duration::from_secs(2) {
                                let _ = jobs::set_progress(&self.db, &job.id, p.progress).await;
                                last_db = Instant::now();
                            }
                        }
                    }
                    _ => break,
                }
            }
        }

        let status = tokio::select! {
            s = child.wait() => s,
            _ = token.cancelled() => {
                let _ = child.kill().await;
                return Err(RunError::Cancelled);
            }
        };
        let stderr_text = stderr_task.await.unwrap_or_default();
        match status {
            Ok(s) if s.success() => Ok(()),
            Ok(s) => Err(RunError::Failed(format!(
                "FFmpeg failed ({}): {}",
                s.code().map(|c| c.to_string()).unwrap_or_else(|| "signal".into()),
                tail_lines(&stderr_text, 8)
            ))),
            Err(e) => Err(RunError::Failed(format!("FFmpeg process error: {e}"))),
        }
    }

    /// Validates requests, stores overlays and inserts queued jobs atomically per request.
    pub async fn enqueue(&self, requests: Vec<EnqueueRequest>, default_output_dir: Option<&str>) -> AppResult<Vec<Job>> {
        if requests.is_empty() {
            return Err(AppError::invalid("Nothing to add to the queue"));
        }
        tokio::fs::create_dir_all(&self.overlay_dir).await?;
        let mut reserved: Vec<PathBuf> = jobs::active_output_paths(&self.db)
            .await?
            .into_iter()
            .map(PathBuf::from)
            .collect();
        let batch_id = database::new_id();
        let mut created = Vec::new();

        for (index, req) in requests.into_iter().enumerate() {
            req.animation.validate()?;
            let item = media::get(&self.db, &req.media_id)
                .await
                .map_err(|_| AppError::not_found("Media item not found"))?;
            paths::validate_video_file(&item.path)?;
            let plan = plan::plan_one(&item, &req.settings, &req.profile_name, index, default_output_dir, &mut reserved)?;

            let png = base64::engine::general_purpose::STANDARD.decode(req.overlay_png.as_bytes())?;
            validate_overlay(&png, plan.out_width, plan.out_height)?;
            let id = database::new_id();
            let overlay_path = self.overlay_dir.join(format!("{id}.png"));
            tokio::fs::write(&overlay_path, &png).await?;

            let job = Job {
                id: id.clone(),
                batch_id: batch_id.clone(),
                media_id: Some(item.id.clone()),
                input_path: item.path.clone(),
                output_path: plan.output_path,
                overlay_path: overlay_path.to_string_lossy().into_owned(),
                profile_id: req.profile_id,
                profile_name: req.profile_name,
                settings: req.settings,
                animation: req.animation,
                out_width: plan.out_width,
                out_height: plan.out_height,
                duration_sec: item.duration_sec,
                has_audio: item.has_audio,
                audio_codec: item.audio_codec.clone(),
                status: JobStatus::Queued,
                progress: 0.0,
                error: None,
                encoder: None,
                attempts: 0,
                created_at: database::now(),
                started_at: None,
                finished_at: None,
            };
            if let Err(e) = jobs::insert(&self.db, &job).await {
                let _ = tokio::fs::remove_file(&overlay_path).await;
                return Err(e);
            }
            self.sink.job_updated(&job);
            created.push(job);
        }
        self.notify.notify_one();
        Ok(created)
    }

    pub async fn cancel(&self, id: &str) -> AppResult<()> {
        // Order matters. First cancel the job if it is still queued (a no-op otherwise);
        // `mark_running` only starts queued jobs, so a job cancelled here never runs, even
        // if the scheduler has already picked it. Only then look up the running token: the
        // scheduler registers it *before* moving the job to running, so if the update above
        // failed because the job is running, its token is guaranteed to be present now.
        // (Checking the token first loses a cancel that lands between the two, and a token
        // left over from a previous run must not be mistaken for the current one.)
        if jobs::cancel_queued(&self.db, id).await? {
            self.emit(id).await;
        }
        let token = self.running.lock().unwrap().get(id).cloned();
        if let Some(t) = token {
            t.cancel();
        }
        Ok(())
    }

    pub async fn cancel_all(&self) -> AppResult<()> {
        // Queued jobs first, then running tokens: same ordering argument as `cancel`.
        for j in jobs::list(&self.db).await? {
            if j.status == JobStatus::Queued && jobs::cancel_queued(&self.db, &j.id).await? {
                self.emit(&j.id).await;
            }
        }
        let tokens: Vec<CancellationToken> = self.running.lock().unwrap().values().cloned().collect();
        for t in tokens {
            t.cancel();
        }
        Ok(())
    }

    pub async fn retry(&self, id: &str) -> AppResult<()> {
        let job = jobs::get(&self.db, id).await?;
        if !Path::new(&job.overlay_path).is_file() {
            return Err(AppError::invalid("The watermark overlay for this job is missing; add the video again"));
        }
        if !jobs::requeue(&self.db, id).await? {
            return Err(AppError::invalid("Only failed or cancelled jobs can be retried"));
        }
        self.emit(id).await;
        self.notify.notify_one();
        Ok(())
    }

    /// Removes finished jobs (one, or all when `id` is `None`) and their overlay files.
    pub async fn remove_finished(&self, id: Option<&str>) -> AppResult<usize> {
        let removed = jobs::delete_finished(&self.db, id).await?;
        for j in &removed {
            let _ = tokio::fs::remove_file(&j.overlay_path).await;
            self.sink.job_removed(&j.id);
        }
        Ok(removed.len())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::{connect_memory, jobs::tests::job};

    #[tokio::test]
    async fn cancel_with_stale_token_still_cancels_requeued_job() {
        let db = connect_memory().await.unwrap();
        let q = QueueService::new(
            db.clone(),
            Arc::new(RwLock::new(None)),
            Arc::new(RwLock::new(EncoderCaps::default())),
            Arc::new(NullSink),
            std::env::temp_dir(),
            1,
            true, // paused: the scheduler must not pick the job up during the test
        );
        jobs::insert(&db, &job("a")).await.unwrap();
        // The previous run's token is still registered (its task has not removed it yet)
        // while a retry has already re-queued the job.
        let stale = CancellationToken::new();
        stale.cancel();
        q.running.lock().unwrap().insert("a".into(), stale);

        q.cancel("a").await.unwrap();
        assert_eq!(jobs::get(&db, "a").await.unwrap().status, JobStatus::Cancelled);
    }
}
