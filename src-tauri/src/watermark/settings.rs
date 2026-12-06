//! Export and animation settings shared by profiles, presets and jobs.
//! Mirrors `src/types/export.ts` on the frontend.

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Container {
    Mp4,
    Mov,
    Webm,
}

impl Container {
    pub fn extension(self) -> &'static str {
        match self {
            Container::Mp4 => "mp4",
            Container::Mov => "mov",
            Container::Webm => "webm",
        }
    }
    pub fn muxer(self) -> &'static str {
        match self {
            Container::Mp4 => "mp4",
            Container::Mov => "mov",
            Container::Webm => "webm",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum VideoCodec {
    H264,
    H265,
    Vp9,
    Prores,
}

impl VideoCodec {
    pub fn allowed_in(self, c: Container) -> bool {
        matches!(
            (self, c),
            (VideoCodec::H264, Container::Mp4 | Container::Mov)
                | (VideoCodec::H265, Container::Mp4 | Container::Mov)
                | (VideoCodec::Vp9, Container::Webm)
                | (VideoCodec::Prores, Container::Mov)
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum Resolution {
    /// Keep the source dimensions.
    Source,
    /// Scale so the shorter edge equals `size` (e.g. 1080), keeping aspect ratio. Never upscales.
    ShortEdge { size: u32 },
    /// Fit inside `width`x`height`, padding with black bars when aspect ratios differ.
    Custom { width: u32, height: u32 },
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum RateControl {
    /// Constant quality (CRF / CQ) driven by `quality`.
    Quality,
    /// Target average bitrate driven by `video_bitrate_kbps`.
    Bitrate,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum EncoderSpeed {
    Fast,
    Balanced,
    Quality,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AudioMode {
    /// Copy the original audio when the container supports it, otherwise re-encode.
    Auto,
    /// Always re-encode (AAC for MP4/MOV, Opus for WebM).
    Reencode,
    /// Drop the audio track.
    Remove,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExportSettings {
    pub container: Container,
    pub video_codec: VideoCodec,
    pub resolution: Resolution,
    /// `None` keeps the source frame rate.
    pub frame_rate: Option<f64>,
    pub rate_control: RateControl,
    /// 0 (smallest) ..= 100 (best).
    pub quality: u8,
    pub video_bitrate_kbps: u32,
    pub speed: EncoderSpeed,
    pub hardware_acceleration: bool,
    pub audio: AudioMode,
    pub audio_bitrate_kbps: u32,
    /// `None` writes next to the source video.
    pub output_dir: Option<String>,
    pub naming_template: String,
    pub overwrite: bool,
}

impl Default for ExportSettings {
    fn default() -> Self {
        Self {
            container: Container::Mp4,
            video_codec: VideoCodec::H264,
            resolution: Resolution::Source,
            frame_rate: None,
            rate_control: RateControl::Quality,
            quality: 75,
            video_bitrate_kbps: 8000,
            speed: EncoderSpeed::Balanced,
            hardware_acceleration: true,
            audio: AudioMode::Auto,
            audio_bitrate_kbps: 192,
            output_dir: None,
            naming_template: "{name}_branded".into(),
            overwrite: false,
        }
    }
}

impl ExportSettings {
    pub fn validate(&self) -> AppResult<()> {
        if !self.video_codec.allowed_in(self.container) {
            return Err(AppError::invalid(format!(
                "{:?} video cannot be stored in a {} file",
                self.video_codec,
                self.container.extension().to_uppercase()
            )));
        }
        if self.quality > 100 {
            return Err(AppError::invalid("Quality must be between 0 and 100"));
        }
        if let Some(fps) = self.frame_rate {
            if !(1.0..=240.0).contains(&fps) {
                return Err(AppError::invalid("Frame rate must be between 1 and 240"));
            }
        }
        if self.rate_control == RateControl::Bitrate && !(100..=200_000).contains(&self.video_bitrate_kbps) {
            return Err(AppError::invalid("Video bitrate must be between 100 and 200000 kbps"));
        }
        if !(32..=1024).contains(&self.audio_bitrate_kbps) {
            return Err(AppError::invalid("Audio bitrate must be between 32 and 1024 kbps"));
        }
        match self.resolution {
            Resolution::ShortEdge { size } if !(144..=4320).contains(&size) => {
                return Err(AppError::invalid("Resolution must be between 144p and 4320p"))
            }
            Resolution::Custom { width, height }
                if !(64..=8192).contains(&width) || !(64..=8192).contains(&height) =>
            {
                return Err(AppError::invalid("Custom resolution must be between 64 and 8192 pixels"))
            }
            _ => {}
        }
        if self.naming_template.len() > 200 {
            return Err(AppError::invalid("Naming template is too long"));
        }
        Ok(())
    }
}

fn even(v: f64) -> u32 {
    let r = v.round() as u32;
    (r + (r % 2)).max(2)
}

/// Computes output frame dimensions. Results are always even (required by 4:2:0 encoders).
pub fn output_dimensions(src_w: u32, src_h: u32, res: &Resolution) -> (u32, u32) {
    match *res {
        Resolution::Source => (even(src_w as f64), even(src_h as f64)),
        Resolution::ShortEdge { size } => {
            let short = src_w.min(src_h) as f64;
            if size as f64 >= short {
                return (even(src_w as f64), even(src_h as f64));
            }
            let scale = size as f64 / short;
            (even(src_w as f64 * scale), even(src_h as f64 * scale))
        }
        Resolution::Custom { width, height } => (even(width as f64), even(height as f64)),
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AnimationKind {
    None,
    Fade,
}

/// Timing and animation of the whole watermark overlay.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnimationSettings {
    pub kind: AnimationKind,
    pub fade_in_sec: f64,
    pub fade_out_sec: f64,
    /// Seconds from the start of the video at which the watermark appears.
    pub start_sec: f64,
    /// Seconds from the start at which it disappears; `None` = until the end.
    pub end_sec: Option<f64>,
}

impl Default for AnimationSettings {
    fn default() -> Self {
        Self {
            kind: AnimationKind::None,
            fade_in_sec: 0.5,
            fade_out_sec: 0.5,
            start_sec: 0.0,
            end_sec: None,
        }
    }
}

impl AnimationSettings {
    pub fn validate(&self) -> AppResult<()> {
        let ok = |v: f64| v.is_finite() && (0.0..=86_400.0).contains(&v);
        if !ok(self.fade_in_sec) || !ok(self.fade_out_sec) || !ok(self.start_sec) {
            return Err(AppError::invalid("Animation timings must be positive numbers"));
        }
        if let Some(end) = self.end_sec {
            if !ok(end) || end <= self.start_sec {
                return Err(AppError::invalid("Watermark end time must be after its start time"));
            }
        }
        Ok(())
    }

    /// True when the overlay is not a static full-length image.
    pub fn is_dynamic(&self) -> bool {
        self.kind != AnimationKind::None || self.start_sec > 0.0 || self.end_sec.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_even_dimensions() {
        assert_eq!(output_dimensions(1920, 1080, &Resolution::Source), (1920, 1080));
        assert_eq!(output_dimensions(1919, 1079, &Resolution::Source), (1920, 1080));
        assert_eq!(output_dimensions(3840, 2160, &Resolution::ShortEdge { size: 1080 }), (1920, 1080));
        // Portrait keeps orientation.
        assert_eq!(output_dimensions(1080, 1920, &Resolution::ShortEdge { size: 720 }), (720, 1280));
        // Never upscale.
        assert_eq!(output_dimensions(1280, 720, &Resolution::ShortEdge { size: 2160 }), (1280, 720));
        assert_eq!(
            output_dimensions(1920, 1080, &Resolution::Custom { width: 1080, height: 1080 }),
            (1080, 1080)
        );
    }

    #[test]
    fn rejects_incompatible_codec_container() {
        let s = ExportSettings { container: Container::Webm, ..Default::default() };
        assert!(s.validate().is_err());
        let s = ExportSettings {
            container: Container::Webm,
            video_codec: VideoCodec::Vp9,
            ..Default::default()
        };
        assert!(s.validate().is_ok());
    }

    #[test]
    fn settings_round_trip_json() {
        let s = ExportSettings {
            resolution: Resolution::ShortEdge { size: 720 },
            ..Default::default()
        };
        let json = serde_json::to_string(&s).unwrap();
        assert!(json.contains("\"mode\":\"shortEdge\""));
        assert!(json.contains("\"videoCodec\":\"h264\""));
        let back: ExportSettings = serde_json::from_str(&json).unwrap();
        assert_eq!(back, s);
    }

    #[test]
    fn validates_animation_window() {
        let a = AnimationSettings { start_sec: 5.0, end_sec: Some(2.0), ..Default::default() };
        assert!(a.validate().is_err());
        assert!(!AnimationSettings::default().is_dynamic());
    }
}
