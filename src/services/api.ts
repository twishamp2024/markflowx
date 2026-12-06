// Typed wrappers around Tauri commands. This file is the only place the UI
// talks to the backend; every function maps 1:1 to a #[tauri::command].
import { invoke as tauriInvoke } from '@tauri-apps/api/core'
import type { AnimationSettings, ExportPlan, ExportPreset, ExportSettings } from '@/types/export'
import type { AssetData, ImportReport, MediaItem } from '@/types/media'
import type { EnqueueRequest, HistoryEntry, Job } from '@/types/queue'
import { AppError, type AppSettings, type Project, type SystemInfo } from '@/types/system'
import type { BrandProfile, ProfileInput } from '@/types/watermark'

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await tauriInvoke<T>(cmd, args)
  } catch (e) {
    throw AppError.from(e)
  }
}

export const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export const api = {
  // Media
  listMedia: () => invoke<MediaItem[]>('list_media'),
  importMedia: (paths: string[]) => invoke<ImportReport>('import_media', { paths }),
  importDirectory: (path: string, recursive: boolean) => invoke<ImportReport>('import_directory', { path, recursive }),
  removeMedia: (ids: string[]) => invoke<void>('remove_media', { ids }),
  getPreviewFrame: (mediaId: string, timeSec: number, maxWidth: number) =>
    invoke<string>('get_preview_frame', { mediaId, timeSec, maxWidth }),

  // Assets & profiles
  importImageAsset: (path: string) => invoke<AssetData>('import_image_asset', { path }),
  readAsset: (id: string) => invoke<AssetData>('read_asset', { id }),
  listProfiles: () => invoke<BrandProfile[]>('list_profiles'),
  saveProfile: (input: ProfileInput) => invoke<BrandProfile>('save_profile', { input }),
  deleteProfile: (id: string) => invoke<void>('delete_profile', { id }),
  exportProfile: (id: string, path: string) => invoke<string>('export_profile', { id, path }),
  importProfile: (path: string) => invoke<BrandProfile>('import_profile', { path }),

  // Queue, presets, history
  planExports: (mediaIds: string[], settings: ExportSettings, profileName: string) =>
    invoke<ExportPlan[]>('plan_exports', { mediaIds, settings, profileName }),
  enqueueJobs: (requests: EnqueueRequest[]) => invoke<Job[]>('enqueue_jobs', { requests }),
  listJobs: () => invoke<Job[]>('list_jobs'),
  cancelJob: (id: string) => invoke<void>('cancel_job', { id }),
  cancelAllJobs: () => invoke<void>('cancel_all_jobs'),
  retryJob: (id: string) => invoke<void>('retry_job', { id }),
  removeJobs: (id: string | null) => invoke<number>('remove_jobs', { id }),
  setQueuePaused: (paused: boolean) => invoke<boolean>('set_queue_paused', { paused }),
  listPresets: () => invoke<ExportPreset[]>('list_presets'),
  savePreset: (id: string | null, name: string, settings: ExportSettings) =>
    invoke<ExportPreset>('save_preset', { id, name, settings }),
  deletePreset: (id: string) => invoke<void>('delete_preset', { id }),
  listHistory: (limit?: number) => invoke<HistoryEntry[]>('list_history', { limit: limit ?? null }),
  clearHistory: () => invoke<void>('clear_history'),

  // System
  getSystemInfo: () => invoke<SystemInfo>('get_system_info'),
  getSettings: () => invoke<AppSettings>('get_settings'),
  saveSettings: (settings: AppSettings) => invoke<AppSettings>('save_settings', { settings }),
  redetectFfmpeg: () => invoke<SystemInfo>('redetect_ffmpeg'),
  getProject: () => invoke<Project>('get_project'),
  saveProjectState: (schemaVersion: number, data: string) => invoke<void>('save_project_state', { schemaVersion, data }),
  revealInFolder: (path: string) => invoke<void>('reveal_in_folder', { path }),
  openFile: (path: string) => invoke<void>('open_file', { path }),
}

export type { AnimationSettings }
