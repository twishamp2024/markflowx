# MarkFlowX architecture

## Overview

```
┌──────────────────────────── WebView (React + TypeScript) ────────────────────────────┐
│  features/            stores/ (Zustand)        watermark engine (Canvas 2D)           │
│  media · watermark ·  app · media · studio ·   layout · render · animation ·          │
│  branding · batch ·   profiles · queue         fonts · assets · overlay               │
│  export · settings                                                                    │
│         │  services/api.ts (typed invoke)   services/events.ts (typed listen)         │
└─────────┼────────────────────────────────────────────▲────────────────────────────────┘
          │ IPC commands (JSON)                        │ events: queue:job-updated,
          ▼                                            │ queue:progress, queue:job-removed
┌──────────────────────────────── Rust core (Tauri 2) ──────────────────────────────────┐
│ commands/  →  database/ (SQLx + SQLite, migrations)                                   │
│               media/    (ffmpeg discovery, ffprobe, thumbnails, encoder detection)    │
│               watermark/(export settings, FFmpeg filter graph + args)                 │
│               queue/    (scheduler, cancellation, progress parsing, recovery)         │
│               paths.rs  (validation, safe output naming)   error.rs (AppError)        │
└───────────────────────────────────────────────┬───────────────────────────────────────┘
                                                │ argv only, no shell
                                                ▼
                                         ffmpeg / ffprobe
```

The frontend owns **design**: layers, styling, layout and rendering. The backend
owns **files and processes**: validation, probing, persistence, the queue and
FFmpeg.

## The key decision: one renderer for preview and export

FFmpeg's `drawtext`/`overlay` filters and a browser canvas never agree pixel for
pixel. Fonts, kerning, shadows, outlines and rotation all differ. MarkFlowX
therefore draws watermarks in exactly one place:

1. `src/features/watermark/engine/render.ts` draws every visible layer onto a
   Canvas 2D context at a given frame size.
2. **Preview:** `PreviewStage` calls it on a canvas sized to the on-screen video.
3. **Export:** `overlay.ts` calls it on an offscreen canvas at the exact
   **output** resolution (computed by the backend, `plan_exports`). It encodes the
   result as a transparent PNG and sends it with the job.
4. FFmpeg only scales the source, overlays that full-frame PNG at `0:0`, applies
   optional alpha fades, and encodes.

Consequences:

- What you see is what you export, for every font, effect and rotation.
- No user text ever reaches an FFmpeg filter string, so there is no filter
  injection and no escaping bugs.
- The backend rejects an overlay unless it exactly matches the output size
  (`watermark/overlay.rs`).
- Fades are applied in FFmpeg (`fade=...:alpha=1`). The preview evaluates the
  same curve (`engine/animation.ts`).

### Resolution independence

- Sizes (font size, logo size, shadow blur/offset, outline width) are a
  **percentage of the frame's shorter edge**.
- Positions are a **percentage of the frame**.
- Preset anchors place the layer's rotated bounding box against the safe-area
  margins.
- Custom positions are clamped so the whole layer stays inside the frame. A
  layer placed on a landscape preview therefore stays fully visible on a
  portrait export.

`render.test.ts` verifies with real Skia rendering (`@napi-rs/canvas`) that the
relative placement is identical at 640×360, 1280×720 and 1920×1080.

## Backend modules (`src-tauri/src`)

| Module | Responsibility |
| --- | --- |
| `error.rs` | `AppError` enum, serialized to the frontend as `{ kind, message }` |
| `paths.rs` | Validation (absolute, exists, extension, size), folder scanning (skips symlinks, hidden dirs, partial files), output naming template, `unique_output_path` (never returns the source, appends ` (n)`), `file:` prefix for FFmpeg args |
| `media/ffmpeg.rs` | Locates FFmpeg/FFprobe (settings → bundled → exe dir → PATH), runs them with `kill_on_drop` and no console window |
| `media/probe.rs` | FFprobe JSON → `ProbeResult` (display size after rotation; ignores cover-art streams; rejects files with no video or no duration) |
| `media/encoders.rs` | Detects working hardware encoders with tiny test encodes; picks GPU or software per codec |
| `watermark/settings.rs` | `ExportSettings`, validation, output dimensions (even sizes, never upscales) |
| `watermark/compose.rs` | Builds the FFmpeg filter graph and argument vector |
| `database/` | SQLx pool (WAL, foreign keys), versioned migrations, one repository per table |
| `queue/` | `QueueService` scheduler, job execution, `-progress` parser, export planning |
| `commands/` | Thin `#[tauri::command]` handlers: validate, call services, map errors |
| `state.rs` | App directories and shared state |

### Export pipeline

```
plan_exports(mediaIds, settings)  → output size + destination for each video
frontend renders overlay PNG(s)   (de-duplicated per output size)
enqueue_jobs(requests)            → validate settings + overlay, write PNG, insert jobs
QueueService::run (scheduler)     → picks queued jobs up to the concurrency limit
  execute(job):
    queued → running (conditional UPDATE: a job cancelled in the gap stays cancelled)
    re-check source / overlay / destination
    ffmpeg … -progress pipe:1 → <output>.mfx-partial
    on GPU-encoder failure → retry once with the software encoder
    success → rename partial to final, write history
    cancel  → kill FFmpeg, delete partial, mark cancelled
```

The FFmpeg command looks like this (simplified):

```
ffmpeg -hide_banner -nostdin -y -i file:<src> [-loop 1 -framerate 30] -i file:<overlay.png>
  -filter_complex "[0:v]scale=W:H…,setsar=1[,fps=N][base];
                   [1:v]format=rgba[,fade=in…:alpha=1,fade=out…:alpha=1][wm];
                   [base][wm]overlay=0:0:format=auto[:enable='between(t,a,b)'],format=yuv420p[vout]"
  -map [vout] -map 0:a:0? <video encoder args> <audio args> -map_metadata 0
  [-movflags +faststart] -progress pipe:1 -f <muxer> file:<out>.mfx-partial
```

Audio handling:

- **Auto** (the default) copies the source audio when the container accepts the
  codec.
- Otherwise it is re-encoded: AAC for MP4/MOV, Opus for WebM.
- It can also be removed.

### Queue reliability

- Jobs live in SQLite. On startup `QueueService::recover` resets `running` jobs
  to `queued` and deletes their partial files, so a crash never leaves
  half-written outputs. The original overlay PNG stays on disk until the job is
  removed, so retries and recovery need nothing from the frontend.
- Cancellation uses a `CancellationToken` per running job. Queued jobs are
  cancelled with a conditional SQL update.
- Concurrency (1–4) and pause/resume are runtime settings. The scheduler wakes
  through `tokio::sync::Notify`.
- Progress events are throttled and carry fps, speed and ETA.
- `EventSink` abstracts event delivery: `TauriSink` in the app, `NullSink` in
  tests.

## Database

The migrations are in `src-tauri/migrations/` (versioned, run on startup by
`sqlx::migrate!`). The tables are:

- `projects` (studio session JSON);
- `media`;
- `assets` (imported logos);
- `brand_profiles`, and `watermark_layers` (cascade delete);
- `export_presets` (6 built-in);
- `jobs`;
- `export_history`;
- `settings` (key/value).

Two kinds of data are stored as JSON with a `schemaVersion` and migrated on load:

- Layer configs (`LAYER_CONFIG_VERSION`), migrated by `engine/normalize.ts`.
- The studio session (`features/project/session.ts`).

Unknown or future versions are ignored rather than crashing.

## Security

- **Processes:** FFmpeg runs from argument vectors, never a shell. Paths use a
  `file:` prefix so names starting with `-` or containing `:` cannot be read as
  options or protocols. User text never reaches filter strings.
- **Input paths:** every path from the frontend is validated as absolute, existing,
  the right extension and size. Logos are also checked by magic bytes.
- **Outputs:** a source file is never overwritten, even with *Overwrite* on.
  Outputs are written to `.mfx-partial` files and renamed only on success.
- **Webview access:** the asset protocol scope starts empty. Each imported video
  is allowed individually, plus the thumbnail directory. Logos are read through
  a command, not the asset protocol. The CSP allows only `self`, `asset:`, `blob:`
  and `data:`.
- **Plugins:** only the dialog, opener and log plugins are enabled, with minimal
  capabilities.

## Frontend structure (`src`)

```
components/ui        shadcn-style primitives (Radix + Tailwind)
components/common    form fields, toaster, empty states
components/layout    sidebar, view header
features/media       library, import actions (picker, folder, drag & drop)
features/watermark   studio view, preview stage, timeline, layer panel, inspectors, engine/
features/branding    profiles view, thumbnails
features/export      export settings form
features/batch       export dialog, queue view, enqueue pipeline
features/settings    settings and shortcuts
features/project     session persistence and migration
stores/              Zustand stores (studio store has undo/redo and gesture coalescing)
services/            typed API and event wrappers
types/               shared TypeScript types mirroring the Rust structs (camelCase)
```

## Testing strategy

| Layer | Tests |
| --- | --- |
| Rust unit (33) | Settings validation and output sizes, filter graph and args, probe parsing, progress parsing, path validation and naming, profile and job repositories (incl. cancel race), error serialization |
| Rust integration (7, real FFmpeg) | `src-tauri/tests/pipeline.rs`: pixel-checked watermarking, semi-transparent logo blend, portrait scaling + WebM, audio kept / removed, batch, cancel running job, restart recovery, invalid / truncated / audio-only media |
| Frontend unit (27) | Layout maths, fade curve, config normalization, real-pixel rendering (text, background, transparent logo, opacity, cross-resolution placement), studio undo/redo, session migration, queue store |
