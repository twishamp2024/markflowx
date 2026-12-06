import { create } from 'zustand'
import { api } from '@/services/api'
import type { ImportReport, MediaItem } from '@/types/media'
import { notifyError, toast } from './appStore'

interface MediaState {
  items: MediaItem[]
  loaded: boolean
  importing: boolean
  selected: Set<string>
  load: () => Promise<void>
  importFiles: (paths: string[]) => Promise<ImportReport | null>
  importDirectory: (path: string, recursive: boolean) => Promise<ImportReport | null>
  remove: (ids: string[]) => Promise<void>
  toggleSelect: (id: string, additive: boolean) => void
  selectAll: () => void
  clearSelection: () => void
  byId: (id: string | null | undefined) => MediaItem | undefined
}

function reportToast(r: ImportReport) {
  const parts: string[] = []
  if (r.duplicates.length) parts.push(`${r.duplicates.length} already in library`)
  if (r.failed.length) {
    const first = r.failed[0]
    parts.push(`${r.failed.length} failed — ${first.path.split(/[\\/]/).pop()}: ${first.reason}`)
  }
  toast({
    kind: r.failed.length && !r.imported.length ? 'error' : 'success',
    title: r.imported.length ? `Imported ${r.imported.length} video${r.imported.length === 1 ? '' : 's'}` : 'No new videos imported',
    description: parts.join(' · ') || undefined,
  })
}

export const useMediaStore = create<MediaState>((set, get) => ({
  items: [],
  loaded: false,
  importing: false,
  selected: new Set(),
  load: async () => {
    try {
      set({ items: await api.listMedia(), loaded: true })
    } catch (e) {
      notifyError(e, 'Could not load the media library')
      set({ loaded: true })
    }
  },
  importFiles: async (paths) => {
    if (!paths.length) return null
    set({ importing: true })
    try {
      const r = await api.importMedia(paths)
      set((s) => ({ items: [...r.imported, ...s.items] }))
      reportToast(r)
      return r
    } catch (e) {
      notifyError(e, 'Import failed')
      return null
    } finally {
      set({ importing: false })
    }
  },
  importDirectory: async (path, recursive) => {
    set({ importing: true })
    try {
      const r = await api.importDirectory(path, recursive)
      set((s) => ({ items: [...r.imported, ...s.items] }))
      reportToast(r)
      return r
    } catch (e) {
      notifyError(e, 'Folder import failed')
      return null
    } finally {
      set({ importing: false })
    }
  },
  remove: async (ids) => {
    try {
      await api.removeMedia(ids)
      const gone = new Set(ids)
      set((s) => ({
        items: s.items.filter((i) => !gone.has(i.id)),
        selected: new Set([...s.selected].filter((id) => !gone.has(id))),
      }))
    } catch (e) {
      notifyError(e, 'Could not remove media')
    }
  },
  toggleSelect: (id, additive) =>
    set((s) => {
      const next = new Set(additive ? s.selected : [])
      if (s.selected.has(id) && additive) next.delete(id)
      else next.add(id)
      return { selected: next }
    }),
  selectAll: () => set((s) => ({ selected: new Set(s.items.map((i) => i.id)) })),
  clearSelection: () => set({ selected: new Set() }),
  byId: (id) => (id ? get().items.find((i) => i.id === id) : undefined),
}))
