# MarkFlowX

**Your videos. Your identity.**

MarkFlowX is a cross-platform desktop app (Windows 10/11, macOS, Linux) for adding
text and logo watermarks to videos, saving them as reusable brand profiles and
exporting whole batches through a background queue. It works fully offline and
needs no account.

- **Import** single files, multi-selections or whole folders (recursive), or drag
  and drop. Thumbnails and metadata (resolution, fps, codec, audio, duration) are
  read with FFprobe; unreadable files are reported and skipped.
- **Text watermarks**: font family and weight, size, colour, opacity, letter
  spacing, line height, italic/uppercase, outline, shadow, background box,
  rotation.
- **Logo watermarks**: PNG, SVG, WebP, JPEG with transparency, size, rotation,
  opacity and shadow.
- **Positioning**: 9 presets with safe-area margins, or drag freely on the preview
  (snapping to centre lines). Sizes and positions are stored as percentages, so a
  design looks the same at 720p, 4K, portrait or square, and layers never leave
  the frame.
- **Live preview** with playback, multiple layers, undo/redo and fade timing. The
  preview and the export are drawn by the same renderer.
- **Brand profiles**: create, edit, duplicate, delete, import and export
  (`.markflowx.json` with logos embedded). A profile stores layers, styling,
  animation and export preferences.
- **Batch queue**: 1–4 parallel jobs, per-job and overall progress, cancel, retry,
  pause, and recovery after a crash or restart.
- **Export**: MP4, MOV or WebM; H.264, H.265, VP9 or ProRes; resolution, frame
  rate, quality or bitrate, audio copy/re-encode/remove, output folder and file
  name template. GPU encoders (NVENC, Quick Sync, AMF, VideoToolbox) are detected
  automatically, and a job falls back to the software encoder if the GPU fails.
  Original audio is kept by default, and source videos are never overwritten.

## Requirements

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 20+ (22 recommended) | |
| Rust | stable (1.80+) | via [rustup](https://rustup.rs) |
| FFmpeg + FFprobe | 6.0+ | bundled, on `PATH`, or chosen in Settings |
| Platform deps | — | see [Tauri prerequisites](https://tauri.app/start/prerequisites/) |

**Windows:** Tauri needs the **WebView2** runtime (preinstalled on Windows 11) and
a Rust linker.

- **Recommended:** Visual Studio Build Tools with *Desktop development with C++*,
  including the **MSVC** toolset **and** a **Windows 10/11 SDK**. Use the default
  `x86_64-pc-windows-msvc` toolchain.
- **Alternative:** the GNU toolchain (`rustup toolchain install stable-x86_64-pc-windows-gnu`)
  with MSYS2/MinGW-w64 `gcc` on `PATH`. Run Cargo from PowerShell or cmd, because
  Git Bash's `/usr/bin/link.exe` shadows the MSVC linker.

**Linux:** `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`.

## Getting started

```bash
npm install
npm run app:dev        # starts Vite + the Tauri app with hot reload
```

The app looks for FFmpeg in this order:
1. The path set in **Settings**.
2. `resources/ffmpeg/` (the bundled copy).
3. Next to the executable.
4. `PATH`.

The Settings page shows which FFmpeg it found and which hardware encoders work.

## Testing

```bash
npm test               # frontend unit tests (Vitest), incl. real-pixel canvas rendering
npm run typecheck
npm run lint
npm run test:rust      # Rust unit tests + FFmpeg integration tests
```

The Rust integration tests (`src-tauri/tests/pipeline.rs`) create test videos
with FFmpeg's `lavfi` sources and run the real export queue. They cover:

- watermarking with pixel checks;
- transparent-logo blending;
- portrait scaling and WebM/VP9 output;
- audio preservation and removal;
- batches;
- cancelling a running job;
- restart recovery;
- invalid, truncated and audio-only files.

If FFmpeg is not installed, they are skipped.

## Building installers

```bash
# 1. Put FFmpeg/FFprobe into resources/ffmpeg/ so they ship with the app
powershell -ExecutionPolicy Bypass -File scripts/fetch-ffmpeg.ps1   # Windows
bash scripts/fetch-ffmpeg.sh                                          # macOS / Linux

# 2. Build
npm run app:build      # all bundle formats for the current OS
```

Output goes to `src-tauri/target/release/bundle/`:

| OS | Formats |
| --- | --- |
| Windows | NSIS `.exe`, `.msi` |
| macOS | `.app`, `.dmg` |
| Linux | `.deb`, `.rpm`, `.AppImage` |

`.github/workflows/build.yml` builds and tests all three platforms on CI and
uploads the installers as artifacts.

**FFmpeg licensing:**

- The fetch scripts download **GPL** builds, because libx264 and libx265 are GPL.
- If you distribute those binaries, you must follow the GPL: include the licence
  (the scripts copy it to `resources/ffmpeg/FFMPEG-LICENSE.txt`) and offer the
  corresponding source.
- To avoid that, ship an LGPL build without x264/x265. MarkFlowX will then list
  only the encoders that build supports.

**Code signing:** none is set up. Unsigned Windows installers trigger SmartScreen,
and unsigned macOS apps must be opened with right-click → Open, or be signed and
notarized. See Tauri's signing guides.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl/⌘ 1–5 | Library · Studio · Profiles · Queue · Settings |
| Ctrl/⌘ O, Ctrl/⌘ Shift O | Import videos / folder |
| Ctrl/⌘ S | Save brand profile |
| Ctrl/⌘ E | Export |
| Ctrl/⌘ Z, Ctrl/⌘ Shift Z / Y | Undo / redo |
| Ctrl/⌘ D | Duplicate layer |
| Delete / Backspace | Remove layer |
| Arrow keys (+Shift) | Nudge layer (or seek when nothing is selected) |
| Space, Home | Play/pause, go to start |
| T, I | Add text / image layer |
| M | Mute preview |
| Esc | Deselect |

## Data locations

App data lives in the OS app-data directory under `app.markflowx.desktop`:

- `markflowx.db`: SQLite (projects, media, profiles, layers, presets, jobs, history).
- `assets/`: imported logos.
- `overlays/`: rendered overlay PNGs for queued jobs.

Thumbnails are stored in the OS cache directory.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): how it works and why.
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md): milestones and checklist.
- [CHANGELOG.md](CHANGELOG.md)
