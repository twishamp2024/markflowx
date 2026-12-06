-- MarkFlowX schema v1.
-- Migrations are append-only: never edit a released migration, add a new file instead.

CREATE TABLE IF NOT EXISTS projects (
    id              TEXT PRIMARY KEY NOT NULL,
    name            TEXT NOT NULL,
    schema_version  INTEGER NOT NULL DEFAULT 1,
    -- Opaque, versioned studio session state owned by the frontend (see src/features/project).
    data            TEXT NOT NULL DEFAULT '{}',
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media (
    id              TEXT PRIMARY KEY NOT NULL,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    path            TEXT NOT NULL,
    file_name       TEXT NOT NULL,
    size_bytes      INTEGER NOT NULL,
    duration_sec    REAL NOT NULL,
    width           INTEGER NOT NULL,
    height          INTEGER NOT NULL,
    rotation        INTEGER NOT NULL DEFAULT 0,
    fps             REAL NOT NULL,
    video_codec     TEXT NOT NULL,
    audio_codec     TEXT,
    has_audio       INTEGER NOT NULL,
    bitrate         INTEGER,
    container       TEXT NOT NULL,
    thumbnail_path  TEXT,
    imported_at     TEXT NOT NULL,
    UNIQUE(project_id, path)
);

CREATE TABLE IF NOT EXISTS assets (
    id              TEXT PRIMARY KEY NOT NULL,
    file_name       TEXT NOT NULL,
    mime            TEXT NOT NULL,
    path            TEXT NOT NULL,
    size_bytes      INTEGER NOT NULL,
    created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS brand_profiles (
    id              TEXT PRIMARY KEY NOT NULL,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    schema_version  INTEGER NOT NULL DEFAULT 1,
    animation       TEXT NOT NULL,
    export_settings TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watermark_layers (
    id              TEXT PRIMARY KEY NOT NULL,
    profile_id      TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
    position        INTEGER NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('text', 'image')),
    name            TEXT NOT NULL,
    visible         INTEGER NOT NULL DEFAULT 1,
    asset_id        TEXT REFERENCES assets(id) ON DELETE SET NULL,
    config          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_layers_profile ON watermark_layers(profile_id, position);

CREATE TABLE IF NOT EXISTS export_presets (
    id              TEXT PRIMARY KEY NOT NULL,
    name            TEXT NOT NULL,
    builtin         INTEGER NOT NULL DEFAULT 0,
    settings        TEXT NOT NULL,
    created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
    id              TEXT PRIMARY KEY NOT NULL,
    batch_id        TEXT NOT NULL,
    media_id        TEXT,
    input_path      TEXT NOT NULL,
    output_path     TEXT NOT NULL,
    overlay_path    TEXT NOT NULL,
    profile_id      TEXT,
    profile_name    TEXT NOT NULL,
    settings        TEXT NOT NULL,
    animation       TEXT NOT NULL,
    out_width       INTEGER NOT NULL,
    out_height      INTEGER NOT NULL,
    duration_sec    REAL NOT NULL,
    has_audio       INTEGER NOT NULL,
    audio_codec     TEXT,
    status          TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
    progress        REAL NOT NULL DEFAULT 0,
    error           TEXT,
    encoder         TEXT,
    attempts        INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, created_at);

CREATE TABLE IF NOT EXISTS export_history (
    id              TEXT PRIMARY KEY NOT NULL,
    job_id          TEXT,
    input_path      TEXT NOT NULL,
    output_path     TEXT NOT NULL,
    profile_name    TEXT NOT NULL,
    encoder         TEXT NOT NULL,
    out_width       INTEGER NOT NULL,
    out_height      INTEGER NOT NULL,
    output_size     INTEGER NOT NULL,
    elapsed_ms      INTEGER NOT NULL,
    finished_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key             TEXT PRIMARY KEY NOT NULL,
    value           TEXT NOT NULL
);
