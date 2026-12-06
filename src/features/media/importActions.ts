import { open } from '@tauri-apps/plugin-dialog'
import { useMediaStore } from '@/stores/mediaStore'

export const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', 'mts', 'm2ts', '3gp', 'ogv']
export const IMAGE_EXTENSIONS = ['png', 'svg', 'webp', 'jpg', 'jpeg']

export async function pickAndImportFiles() {
  const picked = await open({
    multiple: true,
    title: 'Import videos',
    filters: [{ name: 'Videos', extensions: VIDEO_EXTENSIONS }],
  })
  if (!picked) return
  const paths = Array.isArray(picked) ? picked : [picked]
  await useMediaStore.getState().importFiles(paths)
}

export async function pickAndImportFolder(recursive: boolean) {
  const dir = await open({ directory: true, title: recursive ? 'Import folder and subfolders' : 'Import folder' })
  if (!dir || Array.isArray(dir)) return
  await useMediaStore.getState().importDirectory(dir, recursive)
}

/** Handles paths dropped from the OS: video files are imported, folders are scanned recursively. */
export async function importDroppedPaths(paths: string[]) {
  const store = useMediaStore.getState()
  const files = paths.filter((p) => VIDEO_EXTENSIONS.includes(p.split('.').pop()?.toLowerCase() ?? ''))
  const others = paths.filter((p) => !files.includes(p))
  if (files.length) await store.importFiles(files)
  // Anything without a video extension may be a folder; the backend validates it.
  for (const p of others) {
    if (!/\.[a-z0-9]{2,5}$/i.test(p)) await store.importDirectory(p, true)
  }
}
