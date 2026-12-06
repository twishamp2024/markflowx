// Mirrors src-tauri/src/database/media.rs and commands/media.rs.

export interface MediaItem {
  id: string
  projectId: string
  path: string
  fileName: string
  sizeBytes: number
  durationSec: number
  /** Display width (rotation applied). */
  width: number
  /** Display height (rotation applied). */
  height: number
  rotation: number
  fps: number
  videoCodec: string
  audioCodec: string | null
  hasAudio: boolean
  bitrate: number | null
  container: string
  thumbnailPath: string | null
  importedAt: string
}

export interface ImportFailure {
  path: string
  reason: string
}

export interface ImportReport {
  imported: MediaItem[]
  duplicates: string[]
  failed: ImportFailure[]
}

export interface Asset {
  id: string
  fileName: string
  mime: string
  path: string
  sizeBytes: number
  createdAt: string
}

export interface AssetData {
  asset: Asset
  dataBase64: string
}
