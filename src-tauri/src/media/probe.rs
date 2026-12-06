//! Media inspection via `ffprobe -print_format json`.

use super::ffmpeg::run_capture;
use crate::error::{AppError, AppResult};
use crate::paths::ffmpeg_file_arg;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub duration_sec: f64,
    /// Display width (after applying rotation metadata).
    pub width: u32,
    /// Display height (after applying rotation metadata).
    pub height: u32,
    pub rotation: i32,
    pub fps: f64,
    pub video_codec: String,
    pub audio_codec: Option<String>,
    pub has_audio: bool,
    pub bitrate: Option<i64>,
    pub container: String,
}

#[derive(Deserialize)]
struct RawProbe {
    #[serde(default)]
    streams: Vec<RawStream>,
    format: Option<RawFormat>,
}

#[derive(Deserialize)]
struct RawStream {
    codec_type: Option<String>,
    codec_name: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    avg_frame_rate: Option<String>,
    r_frame_rate: Option<String>,
    duration: Option<String>,
    #[serde(default)]
    tags: std::collections::HashMap<String, String>,
    #[serde(default)]
    side_data_list: Vec<serde_json::Value>,
    disposition: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct RawFormat {
    format_name: Option<String>,
    duration: Option<String>,
    bit_rate: Option<String>,
}

pub fn parse_rational(s: &str) -> Option<f64> {
    let (n, d) = match s.split_once('/') {
        Some((n, d)) => (n.trim().parse::<f64>().ok()?, d.trim().parse::<f64>().ok()?),
        None => (s.trim().parse::<f64>().ok()?, 1.0),
    };
    if d == 0.0 || n <= 0.0 {
        return None;
    }
    Some(n / d)
}

fn stream_rotation(s: &RawStream) -> i32 {
    for sd in &s.side_data_list {
        if let Some(r) = sd.get("rotation").and_then(|r| r.as_f64()) {
            return normalize_rotation(r as i32);
        }
    }
    s.tags
        .get("rotate")
        .and_then(|r| r.parse::<i32>().ok())
        .map(normalize_rotation)
        .unwrap_or(0)
}

fn normalize_rotation(r: i32) -> i32 {
    ((r % 360) + 360) % 360
}

/// Parses ffprobe JSON output. Separated from process execution for testing.
pub fn parse_probe_json(json: &[u8]) -> AppResult<ProbeResult> {
    let raw: RawProbe = serde_json::from_slice(json)
        .map_err(|_| AppError::InvalidMedia("FFprobe returned unreadable output".into()))?;

    let video = raw
        .streams
        .iter()
        .find(|s| {
            s.codec_type.as_deref() == Some("video")
                && !s
                    .disposition
                    .as_ref()
                    .and_then(|d| d.get("attached_pic"))
                    .and_then(|v| v.as_i64())
                    .is_some_and(|v| v == 1)
        })
        .ok_or_else(|| AppError::InvalidMedia("No video stream found".into()))?;

    let (w, h) = match (video.width, video.height) {
        (Some(w), Some(h)) if w > 0 && h > 0 => (w, h),
        _ => return Err(AppError::InvalidMedia("Video stream has no dimensions".into())),
    };
    let rotation = stream_rotation(video);
    let (width, height) = if rotation == 90 || rotation == 270 { (h, w) } else { (w, h) };

    let fps = video
        .avg_frame_rate
        .as_deref()
        .and_then(parse_rational)
        .or_else(|| video.r_frame_rate.as_deref().and_then(parse_rational))
        .filter(|f| *f > 0.0 && *f < 1000.0)
        .unwrap_or(30.0);

    let format = raw.format.as_ref();
    let duration_sec = format
        .and_then(|f| f.duration.as_deref())
        .and_then(|d| d.parse::<f64>().ok())
        .or_else(|| video.duration.as_deref().and_then(|d| d.parse::<f64>().ok()))
        .unwrap_or(0.0);
    if !(duration_sec > 0.0) {
        return Err(AppError::InvalidMedia("Video has no measurable duration".into()));
    }

    let audio = raw.streams.iter().find(|s| s.codec_type.as_deref() == Some("audio"));

    Ok(ProbeResult {
        duration_sec,
        width,
        height,
        rotation,
        fps,
        video_codec: video.codec_name.clone().unwrap_or_else(|| "unknown".into()),
        audio_codec: audio.and_then(|a| a.codec_name.clone()),
        has_audio: audio.is_some(),
        bitrate: format.and_then(|f| f.bit_rate.as_deref()).and_then(|b| b.parse().ok()),
        container: format
            .and_then(|f| f.format_name.clone())
            .unwrap_or_else(|| "unknown".into()),
    })
}

pub async fn probe(ffprobe: &Path, file: &Path) -> AppResult<ProbeResult> {
    let args = vec![
        "-v".into(),
        "error".into(),
        "-print_format".into(),
        "json".into(),
        "-show_format".into(),
        "-show_streams".into(),
        ffmpeg_file_arg(file),
    ];
    let out = run_capture(ffprobe, &args).await.map_err(|e| match e {
        AppError::Ffmpeg(msg) => AppError::InvalidMedia(format!("Unreadable or corrupted video: {msg}")),
        other => other,
    })?;
    parse_probe_json(&out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_rationals() {
        assert!((parse_rational("30000/1001").unwrap() - 29.97).abs() < 0.01);
        assert_eq!(parse_rational("25"), Some(25.0));
        assert_eq!(parse_rational("0/0"), None);
    }

    #[test]
    fn parses_rotated_portrait_video() {
        let json = br#"{
          "streams": [
            {"codec_type":"video","codec_name":"h264","width":1920,"height":1080,
             "avg_frame_rate":"30/1","side_data_list":[{"rotation":-90}]},
            {"codec_type":"audio","codec_name":"aac"}
          ],
          "format": {"format_name":"mov,mp4,m4a,3gp,3g2,mj2","duration":"12.5","bit_rate":"8000000"}
        }"#;
        let p = parse_probe_json(json).unwrap();
        assert_eq!((p.width, p.height, p.rotation), (1080, 1920, 270));
        assert!(p.has_audio);
        assert_eq!(p.audio_codec.as_deref(), Some("aac"));
        assert_eq!(p.duration_sec, 12.5);
    }

    #[test]
    fn rejects_audio_only_and_cover_art() {
        let json = br#"{"streams":[{"codec_type":"audio","codec_name":"mp3"},
            {"codec_type":"video","codec_name":"mjpeg","width":500,"height":500,"disposition":{"attached_pic":1}}],
            "format":{"duration":"3.0"}}"#;
        assert!(matches!(parse_probe_json(json), Err(AppError::InvalidMedia(_))));
    }

    #[test]
    fn rejects_garbage() {
        assert!(parse_probe_json(b"not json").is_err());
    }
}
