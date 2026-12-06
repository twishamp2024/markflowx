# MarkFlowX implementation plan

Approach: build a stable MVP first, and build and test each milestone before
moving on. Legend:

- `[x]` done and verified. The note says how: **unit** test, **int** (integration
  test with real FFmpeg), or **app** (exercised by hand in the running Windows dev
  build).
- `[~]` implemented but not yet verified as stated.
- `[ ]` not done.

## M1: Foundation
- [x] Tauri 2 + React + TS + Vite + Tailwind v4 scaffold, dark theme tokens (app)
- [x] Modular layout: `features/`, `stores/`, `services/`, `components/`; Rust `commands/ database/ media/ watermark/ queue/`
- [x] Typed IPC (`services/api.ts`) and structured `AppError {kind, message}` (unit)
- [x] SQLite with versioned migrations, WAL, foreign keys, seeded presets (unit)
- [x] FFmpeg/FFprobe discovery: settings → bundled → exe dir → PATH (app: found the system FFmpeg 9.0.2)

## M2: Media import
- [x] File picker with multi-select (app)
- [x] Probing: duration, display size after rotation, fps, codecs, audio (unit + int + app)
- [x] Thumbnails, cached and shown in the library (app)
- [x] Invalid media rejected gracefully: text renamed `.mp4`, truncated file, audio-only (int; app: 2 of 3 imported, the broken one reported)
- [~] Duplicate detection by path (implemented; not covered by a test)
- [~] Folder import (recursive scan is unit-tested; folder picker and Ctrl+Shift+O open correctly, but a folder import was not completed in the app)
- [~] Drag and drop onto the window (wired to Tauri's drag-drop event; not tested by hand)

## M3: Watermark engine and Studio
- [x] Text layers: font, weight, size, colour, opacity, spacing, line height, italic/uppercase, outline, shadow, background, rotation (unit pixels + app)
- [x] Image layers: PNG/SVG/WebP/JPEG with transparency, size, opacity, rotation, shadow (unit pixels + int blend + app)
- [x] 9 preset anchors with safe-area margins, custom X/Y, drag on preview, snap guides (unit + app)
- [x] Resolution independence: % of shorter edge / % of frame (unit at 3 resolutions; app: landscape and portrait exports match the preview)
- [x] Custom positions clamped inside the frame (unit + app; fixed after the first portrait export cut off text)
- [x] Multiple layers, reorder, duplicate, hide, delete; undo/redo with gesture coalescing (unit + app)
- [x] Playback timeline; fade in/out and start/end timing shared by preview and export (unit + int)
- [x] Studio session autosave and restore after restart (unit + app)

## M4: Brand profiles
- [x] Create, edit, save (app), delete with cascade (unit)
- [~] Duplicate, export to `.markflowx.json` with embedded logos, import with asset-ID remapping and "(imported)" names (implemented; not yet clicked through)
- [x] Profiles store layers, animation and export preferences (unit)

## M5: Export and batch queue
- [x] MP4/MOV/WebM; H.264/H.265/VP9/ProRes; resolution, fps, CRF or bitrate, speed (unit args; int: MP4/H.264 and WebM/VP9)
- [x] Audio kept by default (copy when compatible), re-encoded, or removed (int + app)
- [x] Hardware encoders detected with test encodes; NVENC used for real exports (app: `h264_nvenc`)
- [x] GPU→software fallback (unit-tested selection; the fallback path itself has not been forced in a test)
- [x] Output folder, naming template, never overwrite the source, ` (n)` suffix on collisions (unit + int + app)
- [x] Queue: cancel running/queued, retry, 3-job batch with 2 parallel slots (int); 2-job batch (app)
- [~] Pause/resume, cancel all, remove finished (implemented; not exercised in a test)
- [x] Per-job and overall progress (app, unit); fps/speed/ETA parsed from `-progress` (unit)
- [x] Recovery after restart: running → queued, partial files deleted (int)
- [x] Fixed: a cancel arriving while the scheduler was starting a job could be lost (unit + int)
- [x] Fixed: the enqueue response no longer overwrites newer job events in the UI (unit)
- [x] Export history (int + app)

## M6: Polish, docs and packaging
- [x] Keyboard shortcuts and shortcut reference in Settings (app for view switching; the rest wired)
- [x] Window fits small screens (maximizes when the default size does not fit) (app)
- [x] README, ARCHITECTURE, IMPLEMENTATION_PLAN, CHANGELOG
- [x] FFmpeg fetch scripts (`scripts/fetch-ffmpeg.ps1`, `.sh`) — written, not yet run
- [x] CI workflow for Windows/macOS/Linux builds — written, not yet run
- [x] Windows NSIS installer built locally (`MarkFlowX_0.1.0_x64-setup.exe`, 5.2 MiB without FFmpeg; ships WebView2Loader.dll); release exe launched and rendered the library (app)
- [ ] macOS and Linux builds verified on real machines
- [ ] Code signing and notarization
- [ ] Auto-update

## Known limitations and next steps
- AMF (AMD) and VideoToolbox (macOS) encoders have argument builders but have not run on matching hardware.
- Animation is limited to fade in/out and a visibility window; motion presets (slide, scale) would need per-frame overlays or FFmpeg expressions.
- Very long batches render one overlay PNG per distinct output size. Memory is fine, but rendering is sequential in the webview.
- Fonts are limited to the bundled Fontsource families (offline by design). System font picking is a possible addition.
