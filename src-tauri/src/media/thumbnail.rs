//! Thumbnail and preview-frame extraction.

use super::ffmpeg::run_capture;
use crate::error::AppResult;
use crate::paths::ffmpeg_file_arg;
use std::path::Path;

fn frame_args(input: &Path, at_sec: f64, max_width: u32, output: String, format: &str) -> Vec<String> {
    let at = format!("{:.3}", at_sec.max(0.0));
    vec![
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-ss".into(),
        at,
        "-i".into(),
        ffmpeg_file_arg(input),
        "-frames:v".into(),
        "1".into(),
        "-vf".into(),
        // Never upscale; keep even dimensions for encoders.
        format!("scale='min({max_width},iw)':-2"),
        "-f".into(),
        format.into(),
        "-q:v".into(),
        "3".into(),
        "-y".into(),
        output,
    ]
}

/// Writes a JPEG thumbnail to `output`.
pub async fn write_thumbnail(ffmpeg: &Path, input: &Path, duration: f64, output: &Path) -> AppResult<()> {
    let at = (duration * 0.1).min(2.0);
    let args = frame_args(input, at, 480, ffmpeg_file_arg(output), "image2");
    run_capture(ffmpeg, &args).await?;
    Ok(())
}

/// Returns a JPEG frame at `at_sec`, used when the webview cannot decode a codec.
pub async fn extract_frame(ffmpeg: &Path, input: &Path, at_sec: f64, max_width: u32) -> AppResult<Vec<u8>> {
    let mut args = frame_args(input, at_sec, max_width.clamp(64, 3840), "pipe:1".into(), "image2pipe");
    // image2pipe needs an explicit codec.
    let pos = args.len() - 2;
    args.insert(pos, "-c:v".into());
    args.insert(pos + 1, "mjpeg".into());
    run_capture(ffmpeg, &args).await
}
