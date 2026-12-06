//! End-to-end tests of the processing pipeline with a real FFmpeg.
//!
//! Test media is synthesised with FFmpeg's lavfi sources, so no fixtures are
//! committed. Tests are skipped (not failed) when FFmpeg is not installed.

use base64::Engine;
use markflowx_lib::database::{self, jobs, jobs::JobStatus, media, Db};
use markflowx_lib::error::AppError;
use markflowx_lib::media::encoders::EncoderCaps;
use markflowx_lib::media::ffmpeg::{self, FfmpegTools};
use markflowx_lib::media::probe;
use markflowx_lib::paths;
use markflowx_lib::queue::{EnqueueRequest, NullSink, QueueService};
use markflowx_lib::watermark::settings::{
    AnimationKind, AnimationSettings, AudioMode, Container, EncoderSpeed, ExportSettings, Resolution, VideoCodec,
};
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};

async fn tools() -> Option<FfmpegTools> {
    match ffmpeg::locate(None, None, None).await {
        Ok(t) => Some(t),
        Err(_) => {
            eprintln!("FFmpeg not found — skipping pipeline test");
            None
        }
    }
}

async fn run(t: &FfmpegTools, args: &[&str]) {
    let args: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    ffmpeg::run_capture(&t.ffmpeg, &args).await.expect("ffmpeg fixture generation failed");
}

/// Synthesises a test video (colour bars + optional sine audio).
async fn make_video(t: &FfmpegTools, path: &Path, w: u32, h: u32, secs: u32, audio: bool) {
    let p = path.to_string_lossy().to_string();
    let src = format!("testsrc2=size={w}x{h}:rate=30:duration={secs}");
    let mut args = vec!["-y", "-f", "lavfi", "-i", &src];
    let sine = format!("sine=frequency=440:duration={secs}");
    if audio {
        args.extend(["-f", "lavfi", "-i", &sine, "-c:a", "aac", "-shortest"]);
    }
    args.extend(["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", &p]);
    run(t, &args).await;
}

/// Full-frame transparent overlay with a filled rectangle of `color` (ffmpeg colour syntax, may include @alpha).
async fn make_overlay(t: &FfmpegTools, path: &Path, w: u32, h: u32, rect: (u32, u32, u32, u32), color: &str) -> String {
    let p = path.to_string_lossy().to_string();
    // (drawbox does not write alpha, so pad a coloured rectangle with transparency instead.)
    let (x, y, rw, rh) = rect;
    let src = format!("color=c={color}:s={rw}x{rh}:d=1,format=rgba,pad={w}:{h}:{x}:{y}:color=black@0.0");
    run(t, &["-y", "-f", "lavfi", "-i", &src, "-frames:v", "1", &p]).await;
    base64::engine::general_purpose::STANDARD.encode(std::fs::read(path).unwrap())
}

/// Reads one RGB pixel from the first frame of a video.
async fn pixel(t: &FfmpegTools, video: &Path, x: u32, y: u32) -> [u8; 3] {
    let args: Vec<String> = [
        "-v", "error", "-i", &paths::ffmpeg_file_arg(video), "-vf", &format!("format=rgb24,crop=1:1:{x}:{y}"), "-frames:v", "1",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    let out = ffmpeg::run_capture(&t.ffmpeg, &args).await.unwrap();
    [out[0], out[1], out[2]]
}

struct Harness {
    db: Db,
    queue: Arc<QueueService>,
    t: FfmpegTools,
    dir: tempfile::TempDir,
}

async fn harness() -> Option<Harness> {
    let t = tools().await?;
    let dir = tempfile::tempdir().unwrap();
    let db = database::connect(&dir.path().join("test.db")).await.unwrap();
    let queue = QueueService::new(
        db.clone(),
        Arc::new(RwLock::new(Some(t.clone()))),
        Arc::new(RwLock::new(EncoderCaps::default())),
        Arc::new(NullSink),
        dir.path().join("overlays"),
        2,
        false,
    );
    tokio::spawn(queue.clone().run());
    Some(Harness { db, queue, t, dir })
}

impl Harness {
    fn path(&self, name: &str) -> PathBuf {
        self.dir.path().join(name)
    }

    async fn import(&self, path: &Path) -> media::MediaItem {
        let info = probe::probe(&self.t.ffprobe, path).await.unwrap();
        let id = database::new_id();
        let p = path.to_string_lossy().to_string();
        media::insert(
            &self.db,
            media::NewMedia {
                id: &id,
                project_id: "default",
                path: &p,
                file_name: "clip.mp4",
                size_bytes: 1,
                probe: &info,
                thumbnail_path: None,
            },
        )
        .await
        .unwrap()
    }

    async fn wait(&self, id: &str, timeout: Duration) -> jobs::Job {
        let start = Instant::now();
        loop {
            let j = jobs::get(&self.db, id).await.unwrap();
            if j.status.is_finished() {
                return j;
            }
            assert!(start.elapsed() < timeout, "job {id} did not finish in time (status {:?})", j.status);
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }
}

fn settings() -> ExportSettings {
    ExportSettings { speed: EncoderSpeed::Fast, hardware_acceleration: false, quality: 90, ..Default::default() }
}

fn request(media_id: &str, s: ExportSettings, png: String) -> EnqueueRequest {
    EnqueueRequest {
        media_id: media_id.into(),
        profile_id: None,
        profile_name: "Test".into(),
        settings: s,
        animation: AnimationSettings::default(),
        overlay_png: png,
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn watermarks_video_and_preserves_audio() {
    let Some(h) = harness().await else { return };
    let src = h.path("source.mp4");
    make_video(&h.t, &src, 640, 360, 2, true).await;
    let item = h.import(&src).await;
    assert!(item.has_audio);

    let png = make_overlay(&h.t, &h.path("o.png"), 640, 360, (500, 280, 120, 60), "white@1.0").await;
    let jobs = h.queue.enqueue(vec![request(&item.id, settings(), png)], None).await.unwrap();
    let job = h.wait(&jobs[0].id, Duration::from_secs(60)).await;
    assert_eq!(job.status, JobStatus::Completed, "error: {:?}", job.error);

    let out = PathBuf::from(&job.output_path);
    assert!(out.is_file());
    assert_ne!(out, src, "source must never be overwritten");
    assert!(out.file_name().unwrap().to_string_lossy().starts_with("source_branded"));
    assert!(!paths::partial_path_for(&out).exists());

    let info = probe::probe(&h.t.ffprobe, &out).await.unwrap();
    assert_eq!((info.width, info.height), (640, 360));
    assert!(info.has_audio, "audio must be preserved by default");
    assert_eq!(info.audio_codec.as_deref(), Some("aac"));
    assert!((info.duration_sec - 2.0).abs() < 0.2);

    let inside = pixel(&h.t, &out, 560, 310).await;
    assert!(inside.iter().all(|c| *c > 225), "watermark pixel should be white, got {inside:?}");

    let history = database::history::list(&h.db, 10).await.unwrap();
    assert_eq!(history.len(), 1);
    assert_eq!(history[0].encoder, "libx264");
}

#[tokio::test(flavor = "multi_thread")]
async fn semi_transparent_logo_blends_with_video() {
    let Some(h) = harness().await else { return };
    let src = h.path("black.mp4");
    // Solid black source makes the blend easy to measure.
    let p = src.to_string_lossy().to_string();
    run(&h.t, &["-y", "-f", "lavfi", "-i", "color=c=black:s=320x240:r=25:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", &p]).await;
    let item = h.import(&src).await;
    let png = make_overlay(&h.t, &h.path("o.png"), 320, 240, (0, 0, 160, 240), "white@0.5").await;
    let jobs = h.queue.enqueue(vec![request(&item.id, settings(), png)], None).await.unwrap();
    let job = h.wait(&jobs[0].id, Duration::from_secs(60)).await;
    assert_eq!(job.status, JobStatus::Completed, "error: {:?}", job.error);
    let out = PathBuf::from(&job.output_path);

    let blended = pixel(&h.t, &out, 80, 120).await;
    let untouched = pixel(&h.t, &out, 240, 120).await;
    assert!(blended.iter().all(|c| (100..=160).contains(c)), "50% white over black ≈ mid grey, got {blended:?}");
    assert!(untouched.iter().all(|c| *c < 30), "transparent overlay area must not change the video, got {untouched:?}");
    assert!(!item.has_audio);
    assert!(!probe::probe(&h.t.ffprobe, &out).await.unwrap().has_audio);
}

#[tokio::test(flavor = "multi_thread")]
async fn scales_portrait_video_and_exports_webm() {
    let Some(h) = harness().await else { return };
    let src = h.path("portrait.mp4");
    make_video(&h.t, &src, 720, 1280, 1, true).await;
    let item = h.import(&src).await;
    assert_eq!((item.width, item.height), (720, 1280));

    let s = ExportSettings {
        container: Container::Webm,
        video_codec: VideoCodec::Vp9,
        resolution: Resolution::ShortEdge { size: 360 },
        ..settings()
    };
    // Output is 360x640; the overlay must be rendered at that size.
    let wrong = make_overlay(&h.t, &h.path("wrong.png"), 720, 1280, (0, 0, 10, 10), "white").await;
    let err = h.queue.enqueue(vec![request(&item.id, s.clone(), wrong)], None).await.unwrap_err();
    assert!(matches!(err, AppError::InvalidInput(_)), "mismatched overlay size must be rejected");

    let png = make_overlay(&h.t, &h.path("o.png"), 360, 640, (20, 20, 100, 40), "white").await;
    let jobs = h.queue.enqueue(vec![request(&item.id, s, png)], None).await.unwrap();
    let job = h.wait(&jobs[0].id, Duration::from_secs(120)).await;
    assert_eq!(job.status, JobStatus::Completed, "error: {:?}", job.error);
    assert!(job.output_path.ends_with(".webm"));
    let info = probe::probe(&h.t.ffprobe, Path::new(&job.output_path)).await.unwrap();
    assert_eq!((info.width, info.height), (360, 640));
    assert_eq!(info.video_codec, "vp9");
    assert_eq!(info.audio_codec.as_deref(), Some("opus"), "AAC is re-encoded to Opus for WebM");
    let px = pixel(&h.t, Path::new(&job.output_path), 60, 40).await;
    assert!(px.iter().all(|c| *c > 215), "watermark visible after scaling, got {px:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn batch_of_jobs_with_fade_and_audio_removal() {
    let Some(h) = harness().await else { return };
    let mut requests = Vec::new();
    for i in 0..3 {
        let src = h.path(&format!("clip{i}.mp4"));
        make_video(&h.t, &src, 320, 180, 1, true).await;
        let item = h.import(&src).await;
        let png = make_overlay(&h.t, &h.path(&format!("o{i}.png")), 320, 180, (10, 10, 50, 20), "white").await;
        let mut r = request(&item.id, ExportSettings { audio: AudioMode::Remove, ..settings() }, png);
        r.animation = AnimationSettings { kind: AnimationKind::Fade, fade_in_sec: 0.3, fade_out_sec: 0.3, start_sec: 0.0, end_sec: None };
        requests.push(r);
    }
    let jobs = h.queue.enqueue(requests, None).await.unwrap();
    assert_eq!(jobs.len(), 3);
    assert!(jobs.iter().all(|j| j.batch_id == jobs[0].batch_id));
    for j in &jobs {
        let done = h.wait(&j.id, Duration::from_secs(90)).await;
        assert_eq!(done.status, JobStatus::Completed, "error: {:?}", done.error);
        assert!(!probe::probe(&h.t.ffprobe, Path::new(&done.output_path)).await.unwrap().has_audio);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn cancels_running_job_and_cleans_up() {
    let Some(h) = harness().await else { return };
    let src = h.path("long.mp4");
    make_video(&h.t, &src, 1280, 720, 40, false).await;
    let item = h.import(&src).await;
    let png = make_overlay(&h.t, &h.path("o.png"), 1280, 720, (0, 0, 10, 10), "white").await;
    let s = ExportSettings { speed: EncoderSpeed::Quality, ..settings() };
    let jobs = h.queue.enqueue(vec![request(&item.id, s, png)], None).await.unwrap();
    let id = jobs[0].id.clone();

    let start = Instant::now();
    while jobs::get(&h.db, &id).await.unwrap().status != JobStatus::Running {
        assert!(start.elapsed() < Duration::from_secs(20), "job never started");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    tokio::time::sleep(Duration::from_millis(500)).await;
    eprintln!("phase: cancel while running");
    h.queue.cancel(&id).await.unwrap();
    let job = h.wait(&id, Duration::from_secs(20)).await;
    assert_eq!(job.status, JobStatus::Cancelled);
    let out = PathBuf::from(&job.output_path);
    assert!(!out.exists(), "cancelled job must not produce an output");
    assert!(!paths::partial_path_for(&out).exists(), "partial file must be removed");

    // Cancelled jobs can be retried.
    eprintln!("phase: retry then cancel");
    h.queue.retry(&id).await.unwrap();
    assert_eq!(jobs::get(&h.db, &id).await.unwrap().status.is_finished(), false);
    h.queue.cancel(&id).await.unwrap();
    h.wait(&id, Duration::from_secs(20)).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn recovers_interrupted_jobs_after_restart() {
    let Some(t) = tools().await else { return };
    let dir = tempfile::tempdir().unwrap();
    let db_file = dir.path().join("app.db");
    let src = dir.path().join("in.mp4");
    make_video(&t, &src, 320, 180, 1, true).await;
    let overlay = dir.path().join("o.png");
    make_overlay(&t, &overlay, 320, 180, (0, 0, 20, 20), "white").await;
    let output = dir.path().join("in_branded.mp4");
    let partial = paths::partial_path_for(&output);

    // Session 1: a job is mid-encode when the app dies.
    {
        let db = database::connect(&db_file).await.unwrap();
        let info = probe::probe(&t.ffprobe, &src).await.unwrap();
        let job = jobs::Job {
            id: "job-1".into(),
            batch_id: "b".into(),
            media_id: None,
            input_path: src.to_string_lossy().into(),
            output_path: output.to_string_lossy().into(),
            overlay_path: overlay.to_string_lossy().into(),
            profile_id: None,
            profile_name: "Test".into(),
            settings: settings(),
            animation: AnimationSettings::default(),
            out_width: 320,
            out_height: 180,
            duration_sec: info.duration_sec,
            has_audio: true,
            audio_codec: Some("aac".into()),
            status: JobStatus::Queued,
            progress: 0.0,
            error: None,
            encoder: None,
            attempts: 0,
            created_at: database::now(),
            started_at: None,
            finished_at: None,
        };
        jobs::insert(&db, &job).await.unwrap();
        jobs::mark_running(&db, "job-1", "libx264").await.unwrap();
        std::fs::write(&partial, b"half-written").unwrap();
        db.close().await;
    }

    // Session 2: restart recovers and completes the job.
    let db = database::connect(&db_file).await.unwrap();
    let queue = QueueService::new(
        db.clone(),
        Arc::new(RwLock::new(Some(t.clone()))),
        Arc::new(RwLock::new(EncoderCaps::default())),
        Arc::new(NullSink),
        dir.path().join("overlays"),
        1,
        false,
    );
    assert_eq!(queue.recover().await.unwrap(), 1);
    assert!(!partial.exists(), "stale partial output removed on recovery");
    assert_eq!(jobs::get(&db, "job-1").await.unwrap().status, JobStatus::Queued);

    tokio::spawn(queue.clone().run());
    let start = Instant::now();
    let job = loop {
        let j = jobs::get(&db, "job-1").await.unwrap();
        if j.status.is_finished() {
            break j;
        }
        assert!(start.elapsed() < Duration::from_secs(60));
        tokio::time::sleep(Duration::from_millis(100)).await;
    };
    assert_eq!(job.status, JobStatus::Completed, "error: {:?}", job.error);
    assert_eq!(job.attempts, 2);
    assert!(output.is_file());
}

#[tokio::test(flavor = "multi_thread")]
async fn rejects_invalid_and_corrupted_media() {
    let Some(t) = tools().await else { return };
    let dir = tempfile::tempdir().unwrap();

    let fake = dir.path().join("fake.mp4");
    std::fs::write(&fake, b"this is not a video at all").unwrap();
    let err = probe::probe(&t.ffprobe, &fake).await.unwrap_err();
    assert!(matches!(err, AppError::InvalidMedia(_)), "got {err:?}");

    // Truncated file: valid header, missing data.
    let good = dir.path().join("good.mp4");
    make_video(&t, &good, 320, 180, 2, false).await;
    let bytes = std::fs::read(&good).unwrap();
    let truncated = dir.path().join("truncated.mp4");
    std::fs::write(&truncated, &bytes[..bytes.len() / 10]).unwrap();
    assert!(probe::probe(&t.ffprobe, &truncated).await.is_err());

    // Audio-only file is rejected as having no video stream.
    let audio = dir.path().join("tone.m4a");
    let p = audio.to_string_lossy().to_string();
    run(&t, &["-y", "-f", "lavfi", "-i", "sine=duration=1", "-c:a", "aac", &p]).await;
    let err = probe::probe(&t.ffprobe, &audio).await.unwrap_err();
    assert!(err.to_string().contains("No video stream"), "got {err}");

    // Unsupported extension and relative paths are refused before FFmpeg runs.
    assert!(paths::validate_video_file(&dir.path().join("x.txt").to_string_lossy()).is_err());
    assert!(paths::validate_video_file("relative/clip.mp4").is_err());
}
