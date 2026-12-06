# Changelog

All notable changes to MarkFlowX are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed
- A cancel could still be lost right after a retry. `cancel` checked the running job's
  token before cancelling the queued job, so a stale token from the previous run, or a
  job that started between the two steps, let the export run anyway. It now cancels
  the queued job first and then signals the token. The same change applies to *Cancel all*.
  Found by CI on Linux.
- The macOS FFmpeg fetch script used a download source that no longer exists (HTTP 410).
  It now uses Martin Riedl's static builds.

## [0.1.0] - 2026-12-06

First MVP.

### Added
- **Media library**:
  - import files, multiple files or folders (recursive), or drag and drop;
  - FFprobe metadata, cached thumbnails;
  - clear reporting of unreadable files and duplicates.
- **Watermark Studio**:
  - text and image layers with full styling, 9 preset anchors with safe-area
    margins, drag/resize/rotate on the preview, snap guides;
  - live playback preview, undo/redo, fade in/out and visibility window;
  - autosave and restore of the studio session.
- **Shared renderer:** the same Canvas engine draws the preview and the export
  overlay, so exports match what you see at any resolution or aspect ratio.
- **Brand profiles:** create, edit, duplicate, delete, import and export (with
  embedded logos).
- **Export:**
  - formats and codecs: MP4/MOV/WebM with H.264/H.265/VP9/ProRes;
  - output: resolution, frame rate, quality or bitrate, encoder speed;
  - audio: copy (default), re-encode or remove;
  - files: output folder and naming template;
  - presets, including 6 built-in ones.
- **Hardware encoding:**
  - supported: NVENC, Quick Sync, AMF, VideoToolbox;
  - detected with test encodes;
  - automatic fallback to the software encoder.
- **Batch queue:**
  - 1–4 parallel jobs, pause, cancel, retry;
  - per-job and overall progress with ETA;
  - export history;
  - crash/restart recovery.
- **Safety:**
  - source videos are never overwritten;
  - outputs are written to partial files and renamed on success;
  - FFmpeg runs without a shell;
  - all paths and media are validated;
  - the asset protocol scope is restricted.
- **Settings:** custom FFmpeg/FFprobe paths, concurrency, default output folder,
  keyboard shortcut reference.
- **Tests and tooling:**
  - Rust unit tests and FFmpeg integration tests (`src-tauri/tests/pipeline.rs`);
  - Vitest unit tests, including real-pixel rendering;
  - FFmpeg fetch scripts and a CI workflow for Windows, macOS and Linux.

### Fixed during MVP verification
- A cancel issued while the scheduler was starting a job could be ignored and the
  job would run anyway. Moving a job to *running* is now conditional on it still
  being queued.
- Custom-positioned layers could hang off the frame on exports with a different
  aspect ratio (for example, landscape design → portrait video). They are now
  clamped inside the frame.
- The queue view could briefly show a running job as *Queued*, when the enqueue
  response arrived after its progress events.
- Library cards with portrait thumbnails stretched the grid.
- The default window could be taller than small screens. It is now 1280×800 and
  maximizes when it does not fit.
- Windows GNU builds failed with "export ordinal too large". The library is now
  built as an `rlib` only, since the app is desktop-only.
