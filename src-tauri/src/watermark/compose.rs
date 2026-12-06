//! Builds the FFmpeg command line that composites a watermark overlay onto a video.
//!
//! The overlay is a full-frame transparent PNG rendered by the shared canvas
//! engine (`src/features/watermark/engine`) at exactly the output resolution.
//! Because the same renderer drives the live preview, preview and export are
//! pixel-consistent. FFmpeg only scales the source, alpha-composites the PNG at
//! (0,0) and encodes — no text or user data ever appears inside a filter string.

use super::settings::{
    AnimationKind, AnimationSettings, AudioMode, Container, EncoderSpeed, ExportSettings, RateControl,
    Resolution, VideoCodec,
};
use crate::paths::ffmpeg_file_arg;
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct ComposeSpec {
    pub input: PathBuf,
    pub overlay: PathBuf,
    pub output: PathBuf,
    pub src_width: u32,
    pub src_height: u32,
    pub out_width: u32,
    pub out_height: u32,
    pub duration_sec: f64,
    pub has_audio: bool,
    pub audio_codec: Option<String>,
    pub settings: ExportSettings,
    pub animation: AnimationSettings,
    pub encoder: String,
}

fn fmt_num(v: f64) -> String {
    let s = format!("{v:.3}");
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s.is_empty() { "0".into() } else { s.to_string() }
}

/// Whether the source audio codec can be stream-copied into the container.
pub fn audio_copy_compatible(container: Container, codec: &str) -> bool {
    let codec = codec.to_ascii_lowercase();
    match container {
        Container::Mp4 => matches!(codec.as_str(), "aac" | "mp3" | "ac3" | "eac3" | "alac" | "opus" | "flac"),
        Container::Mov => {
            matches!(codec.as_str(), "aac" | "mp3" | "ac3" | "eac3" | "alac") || codec.starts_with("pcm_")
        }
        Container::Webm => matches!(codec.as_str(), "opus" | "vorbis"),
    }
}

fn pixel_format(codec: VideoCodec, encoder: &str) -> &'static str {
    match codec {
        VideoCodec::Prores => "yuv422p10le",
        _ if encoder.ends_with("_qsv") || encoder.ends_with("_vaapi") => "nv12",
        _ => "yuv420p",
    }
}

/// Maps the 0–100 quality slider to an encoder-specific constant-quality value.
pub fn quality_value(encoder: &str, quality: u8) -> u32 {
    let q = quality.min(100) as f64;
    let v = if encoder == "libvpx-vp9" {
        50.0 - q * 0.35 // 100 -> 15, 75 -> 24
    } else if encoder == "libx265" || encoder.starts_with("hevc_") {
        38.0 - q * 0.22 // 100 -> 16, 75 -> 22
    } else {
        35.0 - q * 0.2 // 100 -> 15, 75 -> 20
    };
    v.round().clamp(0.0, 51.0) as u32
}

fn video_encoder_args(spec: &ComposeSpec) -> Vec<String> {
    let s = &spec.settings;
    let enc = spec.encoder.as_str();
    let mut a: Vec<String> = vec!["-c:v".into(), enc.into()];
    let push = |a: &mut Vec<String>, k: &str, v: String| {
        a.push(k.into());
        a.push(v);
    };
    let bitrate = format!("{}k", s.video_bitrate_kbps);
    let q = quality_value(enc, s.quality);

    match enc {
        "libx264" | "libx265" => {
            let preset = match s.speed {
                EncoderSpeed::Fast => "veryfast",
                EncoderSpeed::Balanced => "medium",
                EncoderSpeed::Quality => "slow",
            };
            push(&mut a, "-preset", preset.into());
            match s.rate_control {
                RateControl::Quality => push(&mut a, "-crf", q.to_string()),
                RateControl::Bitrate => {
                    push(&mut a, "-b:v", bitrate.clone());
                    push(&mut a, "-maxrate", format!("{}k", s.video_bitrate_kbps * 3 / 2));
                    push(&mut a, "-bufsize", format!("{}k", s.video_bitrate_kbps * 2));
                }
            }
            if enc == "libx265" {
                push(&mut a, "-x265-params", "log-level=error".into());
            }
        }
        "libvpx-vp9" => {
            let cpu = match s.speed {
                EncoderSpeed::Fast => "5",
                EncoderSpeed::Balanced => "3",
                EncoderSpeed::Quality => "1",
            };
            push(&mut a, "-deadline", "good".into());
            push(&mut a, "-cpu-used", cpu.into());
            push(&mut a, "-row-mt", "1".into());
            match s.rate_control {
                RateControl::Quality => {
                    push(&mut a, "-crf", q.to_string());
                    push(&mut a, "-b:v", "0".into());
                }
                RateControl::Bitrate => push(&mut a, "-b:v", bitrate.clone()),
            }
        }
        "prores_ks" | "prores" => {
            let profile = if s.quality >= 85 { "3" } else if s.quality >= 50 { "2" } else { "1" };
            push(&mut a, "-profile:v", profile.into());
            push(&mut a, "-vendor", "apl0".into());
        }
        e if e.ends_with("_nvenc") => {
            let preset = match s.speed {
                EncoderSpeed::Fast => "p2",
                EncoderSpeed::Balanced => "p4",
                EncoderSpeed::Quality => "p6",
            };
            push(&mut a, "-preset", preset.into());
            match s.rate_control {
                RateControl::Quality => {
                    push(&mut a, "-rc", "vbr".into());
                    push(&mut a, "-cq", q.to_string());
                    push(&mut a, "-b:v", "0".into());
                }
                RateControl::Bitrate => push(&mut a, "-b:v", bitrate.clone()),
            }
        }
        e if e.ends_with("_qsv") => match s.rate_control {
            RateControl::Quality => push(&mut a, "-global_quality", q.to_string()),
            RateControl::Bitrate => push(&mut a, "-b:v", bitrate.clone()),
        },
        e if e.ends_with("_amf") => match s.rate_control {
            RateControl::Quality => {
                push(&mut a, "-rc", "cqp".into());
                push(&mut a, "-qp_i", q.to_string());
                push(&mut a, "-qp_p", q.to_string());
            }
            RateControl::Bitrate => push(&mut a, "-b:v", bitrate.clone()),
        },
        e if e.ends_with("_videotoolbox") => match s.rate_control {
            // VideoToolbox -q:v is 1..100 where higher is better.
            RateControl::Quality => push(&mut a, "-q:v", (s.quality.clamp(1, 100) as u32).to_string()),
            RateControl::Bitrate => push(&mut a, "-b:v", bitrate.clone()),
        },
        _ => {
            if s.rate_control == RateControl::Bitrate {
                push(&mut a, "-b:v", bitrate.clone());
            }
        }
    }

    if s.video_codec == VideoCodec::H265 && matches!(s.container, Container::Mp4 | Container::Mov) {
        push(&mut a, "-tag:v", "hvc1".into());
    }
    a
}

fn audio_args(spec: &ComposeSpec) -> Vec<String> {
    let s = &spec.settings;
    if !spec.has_audio || s.audio == AudioMode::Remove {
        return vec!["-an".into()];
    }
    let copy = s.audio == AudioMode::Auto
        && spec
            .audio_codec
            .as_deref()
            .is_some_and(|c| audio_copy_compatible(s.container, c));
    if copy {
        return vec!["-c:a".into(), "copy".into()];
    }
    let codec = if s.container == Container::Webm { "libopus" } else { "aac" };
    vec![
        "-c:a".into(),
        codec.into(),
        "-b:a".into(),
        format!("{}k", s.audio_bitrate_kbps),
    ]
}

/// Builds the `-filter_complex` graph.
pub fn filter_graph(spec: &ComposeSpec) -> String {
    let (w, h) = (spec.out_width, spec.out_height);
    let mut base: Vec<String> = Vec::new();

    let needs_scale = (spec.src_width, spec.src_height) != (w, h);
    if needs_scale {
        match spec.settings.resolution {
            Resolution::Custom { .. } => {
                base.push(format!(
                    "scale={w}:{h}:force_original_aspect_ratio=decrease:flags=lanczos"
                ));
                base.push(format!("pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black"));
            }
            _ => base.push(format!("scale={w}:{h}:flags=lanczos")),
        }
    }
    base.push("setsar=1".into());
    if let Some(fps) = spec.settings.frame_rate {
        base.push(format!("fps={}", fmt_num(fps)));
    }

    let anim = &spec.animation;
    let mut wm: Vec<String> = vec!["format=rgba".into()];
    let start = anim.start_sec.max(0.0);
    let end = anim.end_sec.unwrap_or(spec.duration_sec).min(spec.duration_sec.max(start));
    if anim.kind == AnimationKind::Fade {
        if anim.fade_in_sec > 0.0 {
            wm.push(format!("fade=t=in:st={}:d={}:alpha=1", fmt_num(start), fmt_num(anim.fade_in_sec)));
        }
        if anim.fade_out_sec > 0.0 {
            let st = (end - anim.fade_out_sec).max(start);
            wm.push(format!("fade=t=out:st={}:d={}:alpha=1", fmt_num(st), fmt_num(anim.fade_out_sec)));
        }
    }

    let mut overlay = "overlay=0:0:format=auto".to_string();
    if anim.is_dynamic() {
        overlay.push_str(":shortest=1");
        if start > 0.0 || anim.end_sec.is_some() {
            overlay.push_str(&format!(":enable='between(t,{},{})'", fmt_num(start), fmt_num(end)));
        }
    }

    let pix = pixel_format(spec.settings.video_codec, &spec.encoder);
    format!(
        "[0:v]{}[base];[1:v]{}[wm];[base][wm]{},format={}[vout]",
        base.join(","),
        wm.join(","),
        overlay,
        pix
    )
}

/// Full FFmpeg argument vector. Progress is reported on stdout (`-progress pipe:1`).
pub fn build_args(spec: &ComposeSpec) -> Vec<String> {
    let mut args: Vec<String> = vec![
        "-hide_banner".into(),
        "-nostdin".into(),
        "-loglevel".into(),
        "error".into(),
        "-progress".into(),
        "pipe:1".into(),
        "-nostats".into(),
        "-y".into(),
        "-i".into(),
        ffmpeg_file_arg(&spec.input),
    ];
    if spec.animation.is_dynamic() {
        // A looping still lets fade filters see a timeline.
        args.extend(["-loop".into(), "1".into(), "-framerate".into(), "30".into()]);
    }
    args.extend(["-i".into(), ffmpeg_file_arg(&spec.overlay)]);
    args.extend(["-filter_complex".into(), filter_graph(spec)]);
    args.extend(["-map".into(), "[vout]".into()]);
    if spec.has_audio && spec.settings.audio != AudioMode::Remove {
        args.extend(["-map".into(), "0:a:0?".into()]);
    }
    args.extend(video_encoder_args(spec));
    args.extend(audio_args(spec));
    // Keep container metadata (title, creation time…). Rotation is already baked
    // into the pixels by FFmpeg's autorotate, and display matrices are not copied.
    args.extend(["-map_metadata".into(), "0".into()]);
    if matches!(spec.settings.container, Container::Mp4 | Container::Mov) {
        args.extend(["-movflags".into(), "+faststart".into()]);
    }
    args.extend([
        "-f".into(),
        spec.settings.container.muxer().into(),
        ffmpeg_file_arg(&spec.output),
    ]);
    args
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec() -> ComposeSpec {
        ComposeSpec {
            input: PathBuf::from("/videos/in put.mov"),
            overlay: PathBuf::from("/cache/overlay.png"),
            output: PathBuf::from("/out/result.mfx-partial.mp4"),
            src_width: 1920,
            src_height: 1080,
            out_width: 1920,
            out_height: 1080,
            duration_sec: 10.0,
            has_audio: true,
            audio_codec: Some("aac".into()),
            settings: ExportSettings::default(),
            animation: AnimationSettings::default(),
            encoder: "libx264".into(),
        }
    }

    #[test]
    fn static_overlay_without_scaling() {
        let g = filter_graph(&spec());
        assert_eq!(g, "[0:v]setsar=1[base];[1:v]format=rgba[wm];[base][wm]overlay=0:0:format=auto,format=yuv420p[vout]");
        let args = build_args(&spec());
        assert!(!args.contains(&"-loop".to_string()));
        assert!(args.contains(&"file:/videos/in put.mov".to_string()));
        // Audio preserved by stream copy by default.
        let i = args.iter().position(|a| a == "-c:a").unwrap();
        assert_eq!(args[i + 1], "copy");
        assert!(args.contains(&"0:a:0?".to_string()));
    }

    #[test]
    fn scales_and_changes_frame_rate() {
        let mut s = spec();
        s.out_width = 1280;
        s.out_height = 720;
        s.settings.resolution = Resolution::ShortEdge { size: 720 };
        s.settings.frame_rate = Some(29.97);
        let g = filter_graph(&s);
        assert!(g.starts_with("[0:v]scale=1280:720:flags=lanczos,setsar=1,fps=29.97[base]"));
    }

    #[test]
    fn custom_resolution_pads() {
        let mut s = spec();
        s.out_width = 1080;
        s.out_height = 1080;
        s.settings.resolution = Resolution::Custom { width: 1080, height: 1080 };
        assert!(filter_graph(&s).contains("pad=1080:1080"));
    }

    #[test]
    fn fade_animation_uses_loop_and_alpha_fades() {
        let mut s = spec();
        s.animation = AnimationSettings {
            kind: AnimationKind::Fade,
            fade_in_sec: 1.0,
            fade_out_sec: 0.5,
            start_sec: 2.0,
            end_sec: Some(8.0),
        };
        let g = filter_graph(&s);
        assert!(g.contains("fade=t=in:st=2:d=1:alpha=1"));
        assert!(g.contains("fade=t=out:st=7.5:d=0.5:alpha=1"));
        assert!(g.contains("enable='between(t,2,8)'"));
        assert!(build_args(&s).contains(&"-loop".to_string()));
    }

    #[test]
    fn webm_reencodes_incompatible_audio() {
        let mut s = spec();
        s.settings.container = Container::Webm;
        s.settings.video_codec = VideoCodec::Vp9;
        s.encoder = "libvpx-vp9".into();
        let args = build_args(&s);
        let i = args.iter().position(|a| a == "-c:a").unwrap();
        assert_eq!(args[i + 1], "libopus");
        assert!(!args.contains(&"-movflags".to_string()));
    }

    #[test]
    fn removes_audio_and_handles_silent_sources() {
        let mut s = spec();
        s.settings.audio = AudioMode::Remove;
        assert!(build_args(&s).contains(&"-an".to_string()));
        let mut s = spec();
        s.has_audio = false;
        let args = build_args(&s);
        assert!(args.contains(&"-an".to_string()));
        assert!(!args.contains(&"0:a:0?".to_string()));
    }

    #[test]
    fn hevc_gets_hvc1_tag_and_prores_profile() {
        let mut s = spec();
        s.settings.video_codec = VideoCodec::H265;
        s.encoder = "libx265".into();
        assert!(build_args(&s).contains(&"hvc1".to_string()));
        let mut s = spec();
        s.settings.container = Container::Mov;
        s.settings.video_codec = VideoCodec::Prores;
        s.encoder = "prores_ks".into();
        assert!(filter_graph(&s).ends_with("format=yuv422p10le[vout]"));
    }

    #[test]
    fn quality_mapping_is_monotonic() {
        assert!(quality_value("libx264", 100) < quality_value("libx264", 50));
        assert_eq!(quality_value("libx264", 75), 20);
    }
}
