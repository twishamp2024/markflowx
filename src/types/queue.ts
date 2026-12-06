// Mirrors src-tauri/src/database/jobs.rs, history.rs and queue/progress.rs.
import type { AnimationSettings, ExportSettings } from './export'

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'

export interface Job {
  id: string
  batchId: string
  mediaId: string | null
  inputPath: string
  outputPath: string
  overlayPath: string
  profileId: string | null
  profileName: string
  settings: ExportSettings
  animation: AnimationSettings
  outWidth: number
  outHeight: number
  durationSec: number
  hasAudio: boolean
  audioCodec: string | null
  status: JobStatus
  progress: number
  error: string | null
  encoder: string | null
  attempts: number
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}

export interface JobProgress {
  jobId: string
  progress: number
  outTimeSec: number
  fps: number | null
  speed: number | null
  etaSec: number | null
}

export interface EnqueueRequest {
  mediaId: string
  profileId: string | null
  profileName: string
  settings: ExportSettings
  animation: AnimationSettings
  /** Base64 PNG rendered at the planned output resolution. */
  overlayPng: string
}

export interface HistoryEntry {
  id: string
  jobId: string | null
  inputPath: string
  outputPath: string
  profileName: string
  encoder: string
  outWidth: number
  outHeight: number
  outputSize: number
  elapsedMs: number
  finishedAt: string
}
