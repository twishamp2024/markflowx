//! Path validation and output-name generation.
//!
//! All user-supplied paths go through these helpers before they reach the
//! file system or FFmpeg. FFmpeg is always invoked with an argument vector
//! (never through a shell) and paths are passed with the `file:` protocol
//! prefix, so a path can never be interpreted as an option or URL.

use crate::error::{AppError, AppResult};
use std::path::{Path, PathBuf};

pub const VIDEO_EXTENSIONS: &[&str] = &[
    "mp4", "m4v", "mov", "mkv", "webm", "avi", "wmv", "flv", "mpg", "mpeg", "ts", "mts", "m2ts",
    "3gp", "ogv",
];

pub const IMAGE_EXTENSIONS: &[&str] = &["png", "svg", "webp", "jpg", "jpeg"];

/// Maximum size accepted for a watermark image (logo).
pub const MAX_IMAGE_BYTES: u64 = 25 * 1024 * 1024;

fn extension_lower(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
}

pub fn has_video_extension(path: &Path) -> bool {
    extension_lower(path).is_some_and(|e| VIDEO_EXTENSIONS.contains(&e.as_str()))
}

pub fn has_image_extension(path: &Path) -> bool {
    extension_lower(path).is_some_and(|e| IMAGE_EXTENSIONS.contains(&e.as_str()))
}

pub fn image_mime(path: &Path) -> Option<&'static str> {
    match extension_lower(path)?.as_str() {
        "png" => Some("image/png"),
        "svg" => Some("image/svg+xml"),
        "webp" => Some("image/webp"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        _ => None,
    }
}

/// Strips the `\\?\` verbatim prefix that `canonicalize` adds on Windows so
/// paths stay readable and compatible with FFmpeg and the webview.
pub fn normalize(path: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        let s = path.to_string_lossy();
        if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{rest}"));
        }
        if let Some(rest) = s.strip_prefix(r"\\?\") {
            return PathBuf::from(rest.to_string());
        }
    }
    path
}

/// Validates that `raw` is an absolute path to an existing regular file.
pub fn validate_existing_file(raw: &str) -> AppResult<PathBuf> {
    if raw.trim().is_empty() {
        return Err(AppError::invalid("Path is empty"));
    }
    if raw.contains('\0') {
        return Err(AppError::invalid("Path contains a NUL byte"));
    }
    let p = Path::new(raw);
    if !p.is_absolute() {
        return Err(AppError::invalid(format!("Path must be absolute: {raw}")));
    }
    let canonical = p
        .canonicalize()
        .map_err(|_| AppError::not_found(format!("File not found: {raw}")))?;
    let meta = std::fs::metadata(&canonical)?;
    if !meta.is_file() {
        return Err(AppError::invalid(format!("Not a file: {raw}")));
    }
    Ok(normalize(canonical))
}

pub fn validate_video_file(raw: &str) -> AppResult<PathBuf> {
    let p = validate_existing_file(raw)?;
    if !has_video_extension(&p) {
        return Err(AppError::InvalidMedia(format!(
            "Unsupported video format: {}",
            p.file_name().unwrap_or_default().to_string_lossy()
        )));
    }
    Ok(p)
}

pub fn validate_image_file(raw: &str) -> AppResult<PathBuf> {
    let p = validate_existing_file(raw)?;
    if !has_image_extension(&p) {
        return Err(AppError::InvalidMedia(
            "Watermark images must be PNG, SVG, WebP or JPEG".into(),
        ));
    }
    let len = std::fs::metadata(&p)?.len();
    if len == 0 {
        return Err(AppError::InvalidMedia("Image file is empty".into()));
    }
    if len > MAX_IMAGE_BYTES {
        return Err(AppError::InvalidMedia("Image is larger than 25 MB".into()));
    }
    Ok(p)
}

pub fn validate_directory(raw: &str) -> AppResult<PathBuf> {
    if raw.trim().is_empty() || raw.contains('\0') {
        return Err(AppError::invalid("Directory path is empty or invalid"));
    }
    let p = Path::new(raw);
    if !p.is_absolute() {
        return Err(AppError::invalid(format!("Directory must be absolute: {raw}")));
    }
    let canonical = p
        .canonicalize()
        .map_err(|_| AppError::not_found(format!("Directory not found: {raw}")))?;
    if !canonical.is_dir() {
        return Err(AppError::invalid(format!("Not a directory: {raw}")));
    }
    Ok(normalize(canonical))
}

/// Recursively (or not) collects video files under `dir`, sorted by path.
pub fn scan_video_files(dir: &Path, recursive: bool, limit: usize) -> AppResult<Vec<PathBuf>> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let entries = match std::fs::read_dir(&current) {
            Ok(e) => e,
            Err(e) if current == dir => return Err(e.into()),
            Err(_) => continue, // unreadable sub-directory: skip
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(ft) = entry.file_type() else { continue };
            if ft.is_symlink() {
                continue; // avoid cycles
            }
            if ft.is_dir() {
                let hidden = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with('.'));
                if recursive && !hidden {
                    stack.push(path);
                }
            } else if ft.is_file() && has_video_extension(&path) && !is_partial_output(&path) {
                out.push(normalize(path));
                if out.len() >= limit {
                    out.sort();
                    return Ok(out);
                }
            }
        }
    }
    out.sort();
    Ok(out)
}

pub const PARTIAL_MARKER: &str = ".mfx-partial";

pub fn is_partial_output(path: &Path) -> bool {
    path.file_stem()
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.ends_with(PARTIAL_MARKER))
}

/// Path FFmpeg writes to while a job is running; renamed on success.
pub fn partial_path_for(output: &Path) -> PathBuf {
    let stem = output.file_stem().unwrap_or_default().to_string_lossy();
    let ext = output.extension().unwrap_or_default().to_string_lossy();
    output.with_file_name(format!("{stem}{PARTIAL_MARKER}.{ext}"))
}

const WINDOWS_RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Produces a file-name stem that is valid on Windows, macOS and Linux.
pub fn sanitize_file_stem(input: &str) -> String {
    let mut s: String = input
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    s = s.trim().trim_matches('.').trim().to_string();
    if s.chars().count() > 180 {
        s = s.chars().take(180).collect();
    }
    if s.is_empty() {
        s = "output".into();
    }
    if WINDOWS_RESERVED.contains(&s.to_ascii_uppercase().as_str()) {
        s = format!("{s}_");
    }
    s
}

pub struct NamingContext<'a> {
    pub source_stem: &'a str,
    pub profile_name: &'a str,
    pub index: usize,
    pub width: u32,
    pub height: u32,
    pub now: chrono::DateTime<chrono::Local>,
}

/// Expands an output naming template. Supported tokens:
/// `{name}` `{profile}` `{index}` `{date}` `{time}` `{width}` `{height}` `{resolution}`.
pub fn expand_template(template: &str, ctx: &NamingContext) -> String {
    let template = if template.trim().is_empty() {
        "{name}_branded"
    } else {
        template
    };
    let out = template
        .replace("{name}", ctx.source_stem)
        .replace("{profile}", ctx.profile_name)
        .replace("{index}", &format!("{:03}", ctx.index + 1))
        .replace("{date}", &ctx.now.format("%Y-%m-%d").to_string())
        .replace("{time}", &ctx.now.format("%H%M%S").to_string())
        .replace("{width}", &ctx.width.to_string())
        .replace("{height}", &ctx.height.to_string())
        .replace("{resolution}", &format!("{}x{}", ctx.width, ctx.height));
    sanitize_file_stem(&out)
}

pub fn same_file(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(x), Ok(y)) => x == y,
        _ => {
            let x = a.to_string_lossy().to_lowercase();
            let y = b.to_string_lossy().to_lowercase();
            if cfg!(windows) {
                x == y
            } else {
                a == b
            }
        }
    }
}

/// Picks `dir/stem.ext`, appending ` (n)` until the name is free and does not
/// collide with `reserved` (outputs already claimed by other queued jobs) or the source.
pub fn unique_output_path(
    dir: &Path,
    stem: &str,
    ext: &str,
    source: &Path,
    reserved: &[PathBuf],
    overwrite: bool,
) -> AppResult<PathBuf> {
    for n in 0..10_000 {
        let name = if n == 0 {
            format!("{stem}.{ext}")
        } else {
            format!("{stem} ({n}).{ext}")
        };
        let candidate = dir.join(name);
        if same_file(&candidate, source) {
            continue; // never overwrite the source video
        }
        let claimed = reserved.iter().any(|r| paths_equal(r, &candidate));
        if claimed {
            continue;
        }
        if overwrite || !candidate.exists() {
            return Ok(candidate);
        }
    }
    Err(AppError::invalid("Could not find a free output file name"))
}

pub fn paths_equal(a: &Path, b: &Path) -> bool {
    if cfg!(windows) {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    } else {
        a == b
    }
}

/// Formats a path for FFmpeg using the explicit `file:` protocol.
pub fn ffmpeg_file_arg(path: &Path) -> String {
    format!("file:{}", path.to_string_lossy())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_reserved_and_invalid_names() {
        assert_eq!(sanitize_file_stem("a<b>c:d"), "a_b_c_d");
        assert_eq!(sanitize_file_stem("  ..hidden.. "), "hidden");
        assert_eq!(sanitize_file_stem("CON"), "CON_");
        assert_eq!(sanitize_file_stem(""), "output");
        assert_eq!(sanitize_file_stem("../../etc/passwd"), "_.._etc_passwd");
    }

    #[test]
    fn expands_template_tokens() {
        let ctx = NamingContext {
            source_stem: "clip",
            profile_name: "Acme",
            index: 1,
            width: 1920,
            height: 1080,
            now: chrono::Local::now(),
        };
        assert_eq!(expand_template("{name}_{profile}_{index}", &ctx), "clip_Acme_002");
        assert_eq!(expand_template("{name}-{resolution}", &ctx), "clip-1920x1080");
        assert_eq!(expand_template("", &ctx), "clip_branded");
        // Path separators injected through tokens cannot escape the output directory.
        let evil = NamingContext { profile_name: "../x", ..ctx };
        assert!(!expand_template("{profile}", &evil).contains('/'));
    }

    #[test]
    fn rejects_relative_and_missing_paths() {
        assert!(matches!(validate_existing_file("relative.mp4"), Err(AppError::InvalidInput(_))));
        let missing = std::env::temp_dir().join("definitely-missing-markflowx.mp4");
        assert!(matches!(
            validate_existing_file(&missing.to_string_lossy()),
            Err(AppError::NotFound(_))
        ));
    }

    #[test]
    fn unique_path_never_returns_source() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("clip.mp4");
        std::fs::write(&src, b"x").unwrap();
        let out = unique_output_path(dir.path(), "clip", "mp4", &src, &[], true).unwrap();
        assert_ne!(out, src);
        assert!(out.ends_with("clip (1).mp4"));
        let reserved = vec![out.clone()];
        let out2 = unique_output_path(dir.path(), "clip", "mp4", &src, &reserved, false).unwrap();
        assert!(out2.ends_with("clip (2).mp4"));
    }

    #[test]
    fn partial_paths_are_detected() {
        let p = partial_path_for(Path::new("/tmp/out.mp4"));
        assert!(p.to_string_lossy().ends_with("out.mfx-partial.mp4"));
        assert!(is_partial_output(&p));
    }

    #[test]
    fn scans_only_video_files() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.mp4"), b"x").unwrap();
        std::fs::write(dir.path().join("b.txt"), b"x").unwrap();
        std::fs::create_dir(dir.path().join("sub")).unwrap();
        std::fs::write(dir.path().join("sub").join("c.MOV"), b"x").unwrap();
        let flat = scan_video_files(dir.path(), false, 100).unwrap();
        assert_eq!(flat.len(), 1);
        let deep = scan_video_files(dir.path(), true, 100).unwrap();
        assert_eq!(deep.len(), 2);
    }
}
