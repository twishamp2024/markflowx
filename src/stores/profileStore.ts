import { create } from 'zustand'
import { api } from '@/services/api'
import { normalizeLayers } from '@/features/watermark/engine/normalize'
import type { ExportPreset, ExportSettings } from '@/types/export'
import type { BrandProfile, ProfileInput } from '@/types/watermark'
import { notifyError, toast } from './appStore'

interface ProfileState {
  profiles: BrandProfile[]
  presets: ExportPreset[]
  loaded: boolean
  load: () => Promise<void>
  save: (input: ProfileInput) => Promise<BrandProfile | null>
  remove: (id: string) => Promise<void>
  importFromFile: (path: string) => Promise<BrandProfile | null>
  exportToFile: (id: string, path: string) => Promise<void>
  savePreset: (id: string | null, name: string, s: ExportSettings) => Promise<ExportPreset | null>
  deletePreset: (id: string) => Promise<void>
  byId: (id: string | null | undefined) => BrandProfile | undefined
}

const normalize = (p: BrandProfile): BrandProfile => ({ ...p, layers: normalizeLayers(p.layers) })

export const useProfileStore = create<ProfileState>((set, get) => ({
  profiles: [],
  presets: [],
  loaded: false,
  load: async () => {
    try {
      const [profiles, presets] = await Promise.all([api.listProfiles(), api.listPresets()])
      set({ profiles: profiles.map(normalize), presets, loaded: true })
    } catch (e) {
      notifyError(e, 'Could not load brand profiles')
      set({ loaded: true })
    }
  },
  save: async (input) => {
    try {
      const saved = normalize(await api.saveProfile(input))
      set((s) => ({ profiles: [saved, ...s.profiles.filter((p) => p.id !== saved.id)] }))
      return saved
    } catch (e) {
      notifyError(e, 'Could not save profile')
      return null
    }
  },
  remove: async (id) => {
    try {
      await api.deleteProfile(id)
      set((s) => ({ profiles: s.profiles.filter((p) => p.id !== id) }))
      toast({ kind: 'success', title: 'Profile deleted' })
    } catch (e) {
      notifyError(e, 'Could not delete profile')
    }
  },
  importFromFile: async (path) => {
    try {
      const p = normalize(await api.importProfile(path))
      set((s) => ({ profiles: [p, ...s.profiles] }))
      toast({ kind: 'success', title: `Imported “${p.name}”` })
      return p
    } catch (e) {
      notifyError(e, 'Could not import profile')
      return null
    }
  },
  exportToFile: async (id, path) => {
    try {
      const written = await api.exportProfile(id, path)
      toast({ kind: 'success', title: 'Profile exported', description: written })
    } catch (e) {
      notifyError(e, 'Could not export profile')
    }
  },
  savePreset: async (id, name, settings) => {
    try {
      const p = await api.savePreset(id, name, settings)
      set((s) => ({ presets: [...s.presets.filter((x) => x.id !== p.id), p] }))
      toast({ kind: 'success', title: `Preset “${p.name}” saved` })
      return p
    } catch (e) {
      notifyError(e, 'Could not save preset')
      return null
    }
  },
  deletePreset: async (id) => {
    try {
      await api.deletePreset(id)
      set((s) => ({ presets: s.presets.filter((p) => p.id !== id) }))
    } catch (e) {
      notifyError(e, 'Could not delete preset')
    }
  },
  byId: (id) => (id ? get().profiles.find((p) => p.id === id) : undefined),
}))
