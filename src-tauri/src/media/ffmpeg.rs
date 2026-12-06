//! Locating and invoking the FFmpeg / FFprobe executables.
//!
//! Resolution order:
//! 1. Explicit paths from user settings.
//! 2. Binaries bundled in the app's resource directory (`ffmpeg/ffmpeg[.exe]`).
//! 3. Binaries next to the application executable.
//! 4. `PATH`.

use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegTools {
    pub ffmpeg: PathBuf,
    pub ffprobe: PathBuf,
    pub version: String,
    pub source: String,
}

fn exe_name(base: &str) -> String {
    if cfg!(windows) {
        format!("{base}.exe")
    } else {
        base.to_string()
    }
}

/// Builds a `Command` that never opens a console window on Windows and is
/// killed if its handle is dropped (e.g. when a job is cancelled).
pub fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    cmd.stdin(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

async fn read_version(ffmpeg: &Path) -> Option<String> {
    let out = command(ffmpeg).arg("-version").output().await.ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines().next().map(|l| l.trim().to_string())
}

async fn try_pair(ffmpeg: PathBuf, ffprobe: PathBuf, source: &str) -> Option<FfmpegTools> {
    if !ffmpeg.is_file() || !ffprobe.is_file() {
        return None;
    }
    let version = read_version(&ffmpeg).await?;
    Some(FfmpegTools {
        ffmpeg,
        ffprobe,
        version,
        source: source.into(),
    })
}

pub async fn locate(
    custom_ffmpeg: Option<&str>,
    custom_ffprobe: Option<&str>,
    resource_dir: Option<&Path>,
) -> AppResult<FfmpegTools> {
    if let Some(ff) = custom_ffmpeg.filter(|s| !s.trim().is_empty()) {
        let ff = PathBuf::from(ff);
        let probe = custom_ffprobe
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| ff.with_file_name(exe_name("ffprobe")));
        return try_pair(ff, probe, "custom").await.ok_or_else(|| {
            AppError::FfmpegMissing("the configured FFmpeg/FFprobe paths are not valid".into())
        });
    }

    if let Some(res) = resource_dir {
        for dir in [res.join("ffmpeg"), res.join("resources").join("ffmpeg")] {
            if let Some(t) =
                try_pair(dir.join(exe_name("ffmpeg")), dir.join(exe_name("ffprobe")), "bundled").await
            {
                return Ok(t);
            }
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if let Some(t) =
                try_pair(dir.join(exe_name("ffmpeg")), dir.join(exe_name("ffprobe")), "bundled").await
            {
                return Ok(t);
            }
        }
    }

    if let (Ok(ff), Ok(fp)) = (which::which("ffmpeg"), which::which("ffprobe")) {
        if let Some(t) = try_pair(ff, fp, "system").await {
            return Ok(t);
        }
    }

    Err(AppError::FfmpegMissing(
        "install FFmpeg, place it in resources/ffmpeg, or set its path in Settings".into(),
    ))
}

/// Runs a short-lived FFmpeg/FFprobe process and returns stdout on success.
pub async fn run_capture(program: &Path, args: &[String]) -> AppResult<Vec<u8>> {
    let out = command(program)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| AppError::Ffmpeg(format!("failed to start {}: {e}", program.display())))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(AppError::Ffmpeg(tail_lines(&stderr, 6)));
    }
    Ok(out.stdout)
}

pub fn tail_lines(text: &str, n: usize) -> String {
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    let start = lines.len().saturating_sub(n);
    let joined = lines[start..].join("\n");
    if joined.is_empty() {
        "FFmpeg exited with an error".into()
    } else {
        joined
    }
}
