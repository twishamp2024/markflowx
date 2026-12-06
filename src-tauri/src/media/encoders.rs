//! Encoder capability detection, including working hardware encoders.
//!
//! An encoder being *listed* by `ffmpeg -encoders` does not mean the GPU or
//! driver is present, so each hardware candidate is verified with a tiny test
//! encode before it is offered.

use super::ffmpeg::command;
use crate::watermark::settings::VideoCodec;
use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderCaps {
    /// Every encoder name FFmpeg reports.
    #[serde(skip)]
    pub available: HashSet<String>,
    /// Hardware encoders that passed a test encode.
    pub hardware: Vec<String>,
    /// Software encoders relevant to MarkFlowX that are present.
    pub software: Vec<String>,
    pub detected: bool,
}

const SOFTWARE: &[&str] = &["libx264", "libx265", "libvpx-vp9", "prores_ks", "aac", "libopus", "opus"];

fn hardware_candidates() -> Vec<&'static str> {
    if cfg!(target_os = "macos") {
        vec!["h264_videotoolbox", "hevc_videotoolbox"]
    } else if cfg!(windows) {
        vec!["h264_nvenc", "hevc_nvenc", "h264_qsv", "hevc_qsv", "h264_amf", "hevc_amf"]
    } else {
        vec!["h264_nvenc", "hevc_nvenc", "h264_vaapi", "hevc_vaapi", "h264_qsv", "hevc_qsv"]
    }
}

pub fn parse_encoder_list(text: &str) -> HashSet<String> {
    let mut set = HashSet::new();
    let mut in_list = false;
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("------") {
            in_list = true;
            continue;
        }
        if !in_list {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let (Some(flags), Some(name)) = (parts.next(), parts.next()) else { continue };
        if flags.len() == 6 {
            set.insert(name.to_string());
        }
    }
    set
}

async fn test_encode(ffmpeg: &Path, encoder: &str) -> bool {
    let mut cmd = command(ffmpeg);
    cmd.args([
        "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.2:r=10",
    ]);
    if encoder.ends_with("_vaapi") {
        cmd.args(["-vaapi_device", "/dev/dri/renderD128", "-vf", "format=nv12,hwupload"]);
    } else {
        cmd.args(["-pix_fmt", "yuv420p"]);
    }
    cmd.args(["-c:v", encoder, "-f", "null", "-"]);
    cmd.stdout(Stdio::null()).stderr(Stdio::null());
    match tokio::time::timeout(Duration::from_secs(8), cmd.status()).await {
        Ok(Ok(status)) => status.success(),
        _ => false,
    }
}

pub async fn detect(ffmpeg: &Path) -> EncoderCaps {
    let out = command(ffmpeg)
        .args(["-hide_banner", "-encoders"])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .await;
    let available = match out {
        Ok(o) => parse_encoder_list(&String::from_utf8_lossy(&o.stdout)),
        Err(_) => HashSet::new(),
    };
    let mut hardware = Vec::new();
    for enc in hardware_candidates() {
        if available.contains(enc) && test_encode(ffmpeg, enc).await {
            hardware.push(enc.to_string());
        }
    }
    let software = SOFTWARE
        .iter()
        .filter(|e| available.contains(**e))
        .map(|e| e.to_string())
        .collect();
    EncoderCaps { available, hardware, software, detected: true }
}

impl EncoderCaps {
    pub fn has(&self, name: &str) -> bool {
        self.available.contains(name)
    }

    /// Chooses the encoder for a codec. Hardware is used only when requested and verified.
    pub fn select(&self, codec: VideoCodec, prefer_hardware: bool) -> Option<String> {
        let (hw_prefix, software): (&str, &[&str]) = match codec {
            VideoCodec::H264 => ("h264_", &["libx264", "libopenh264"]),
            VideoCodec::H265 => ("hevc_", &["libx265"]),
            VideoCodec::Vp9 => ("", &["libvpx-vp9"]),
            VideoCodec::Prores => ("", &["prores_ks", "prores"]),
        };
        if prefer_hardware && !hw_prefix.is_empty() {
            if let Some(hw) = self.hardware.iter().find(|e| e.starts_with(hw_prefix)) {
                return Some(hw.clone());
            }
        }
        software
            .iter()
            .find(|e| self.available.is_empty() || self.has(e))
            .map(|e| e.to_string())
    }

    pub fn software_fallback(&self, codec: VideoCodec) -> Option<String> {
        self.select(codec, false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_encoder_listing() {
        let text = "Encoders:\n V..... = Video\n ------\n V....D libx264              libx264 H.264\n A....D aac                  AAC\n";
        let set = parse_encoder_list(text);
        assert!(set.contains("libx264"));
        assert!(set.contains("aac"));
        assert!(!set.contains("="));
    }

    #[test]
    fn prefers_verified_hardware() {
        let caps = EncoderCaps {
            available: ["libx264", "h264_nvenc"].iter().map(|s| s.to_string()).collect(),
            hardware: vec!["h264_nvenc".into()],
            software: vec!["libx264".into()],
            detected: true,
        };
        assert_eq!(caps.select(VideoCodec::H264, true).as_deref(), Some("h264_nvenc"));
        assert_eq!(caps.select(VideoCodec::H264, false).as_deref(), Some("libx264"));
        assert_eq!(caps.select(VideoCodec::H265, true), None);
    }
}
