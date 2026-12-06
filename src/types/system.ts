// Mirrors src-tauri/src/commands/system.rs and database/settings.rs.

export interface FfmpegTools {
  ffmpeg: string
  ffprobe: string
  version: string
  source: 'custom' | 'bundled' | 'system' | string
}

export interface EncoderCaps {
  hardware: string[]
  software: string[]
  detected: boolean
}

export interface SystemInfo {
  appVersion: string
  platform: string
  arch: string
  dataDir: string
  ffmpeg: FfmpegTools | null
  ffmpegError: string | null
  encoders: EncoderCaps
  queuePaused: boolean
}

export interface AppSettings {
  ffmpegPath: string | null
  ffprobePath: string | null
  concurrency: number
  queuePaused: boolean
  defaultOutputDir: string | null
}

export interface Project {
  id: string
  name: string
  schemaVersion: number
  data: string
  createdAt: string
  updatedAt: string
}

export type AppErrorKind =
  | 'invalidInput'
  | 'notFound'
  | 'invalidMedia'
  | 'ffmpegMissing'
  | 'ffmpeg'
  | 'database'
  | 'io'
  | 'cancelled'
  | 'internal'
  | 'unknown'

/** Structured error returned by every backend command. */
export class AppError extends Error {
  readonly kind: AppErrorKind
  constructor(kind: AppErrorKind, message: string) {
    super(message)
    this.kind = kind
    this.name = 'AppError'
  }

  static from(e: unknown): AppError {
    if (e instanceof AppError) return e
    if (e && typeof e === 'object' && 'kind' in e && 'message' in e) {
      const o = e as { kind: string; message: string }
      return new AppError(o.kind as AppErrorKind, String(o.message))
    }
    if (e instanceof Error) return new AppError('unknown', e.message)
    return new AppError('unknown', String(e))
  }
}
