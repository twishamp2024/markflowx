// Mirrors src-tauri/src/watermark/settings.rs — keep in sync.

export type Container = 'mp4' | 'mov' | 'webm'
export type VideoCodec = 'h264' | 'h265' | 'vp9' | 'prores'
export type RateControl = 'quality' | 'bitrate'
export type EncoderSpeed = 'fast' | 'balanced' | 'quality'
export type AudioMode = 'auto' | 'reencode' | 'remove'

export type Resolution =
  | { mode: 'source' }
  | { mode: 'shortEdge'; size: number }
  | { mode: 'custom'; width: number; height: number }

export interface ExportSettings {
  container: Container
  videoCodec: VideoCodec
  resolution: Resolution
  frameRate: number | null
  rateControl: RateControl
  quality: number
  videoBitrateKbps: number
  speed: EncoderSpeed
  hardwareAcceleration: boolean
  audio: AudioMode
  audioBitrateKbps: number
  outputDir: string | null
  namingTemplate: string
  overwrite: boolean
}

export type AnimationKind = 'none' | 'fade'

export interface AnimationSettings {
  kind: AnimationKind
  fadeInSec: number
  fadeOutSec: number
  startSec: number
  endSec: number | null
}

export interface ExportPreset {
  id: string
  name: string
  builtin: boolean
  settings: ExportSettings
  createdAt: string
}

export interface ExportPlan {
  mediaId: string
  outWidth: number
  outHeight: number
  outputPath: string
}

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  container: 'mp4',
  videoCodec: 'h264',
  resolution: { mode: 'source' },
  frameRate: null,
  rateControl: 'quality',
  quality: 75,
  videoBitrateKbps: 8000,
  speed: 'balanced',
  hardwareAcceleration: true,
  audio: 'auto',
  audioBitrateKbps: 192,
  outputDir: null,
  namingTemplate: '{name}_branded',
  overwrite: false,
}

export const DEFAULT_ANIMATION: AnimationSettings = {
  kind: 'none',
  fadeInSec: 0.5,
  fadeOutSec: 0.5,
  startSec: 0,
  endSec: null,
}

export const CODECS_BY_CONTAINER: Record<Container, VideoCodec[]> = {
  mp4: ['h264', 'h265'],
  mov: ['h264', 'h265', 'prores'],
  webm: ['vp9'],
}

export const CODEC_LABELS: Record<VideoCodec, string> = {
  h264: 'H.264 / AVC',
  h265: 'H.265 / HEVC',
  vp9: 'VP9',
  prores: 'Apple ProRes',
}
