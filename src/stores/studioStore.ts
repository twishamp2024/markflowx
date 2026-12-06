// Working state of the Watermark Studio: the design being edited, the
// preview media, selection and an undo/redo history.
import { create } from 'zustand'
import { createImageLayer, createTextLayer } from '@/features/watermark/engine/defaults'
import { uid } from '@/lib/utils'
import { DEFAULT_ANIMATION, DEFAULT_EXPORT_SETTINGS, type AnimationSettings, type ExportSettings } from '@/types/export'
import type {
  BrandProfile,
  ImageLayerConfig,
  TextLayerConfig,
  WatermarkLayer,
} from '@/types/watermark'

interface Snapshot {
  layers: WatermarkLayer[]
  animation: AnimationSettings
}

export interface StudioState {
  mediaId: string | null
  profileId: string | null
  profileName: string
  description: string
  layers: WatermarkLayer[]
  animation: AnimationSettings
  exportSettings: ExportSettings
  selectedLayerId: string | null
  dirty: boolean
  past: Snapshot[]
  future: Snapshot[]
  /** True while a drag gesture is in progress (one undo entry per gesture). */
  gesture: boolean

  setMedia: (id: string | null) => void
  selectLayer: (id: string | null) => void
  addTextLayer: () => void
  addImageLayer: (assetId: string, name: string) => void
  updateLayer: (id: string, patch: Partial<Pick<WatermarkLayer, 'name' | 'visible'>>) => void
  updateTextConfig: (id: string, patch: Partial<TextLayerConfig>) => void
  updateImageConfig: (id: string, patch: Partial<ImageLayerConfig>) => void
  replaceImageAsset: (id: string, assetId: string) => void
  removeLayer: (id: string) => void
  duplicateLayer: (id: string) => void
  moveLayer: (id: string, delta: number) => void
  setAnimation: (patch: Partial<AnimationSettings>) => void
  setExportSettings: (s: ExportSettings) => void
  setProfileMeta: (name: string, description?: string) => void
  beginGesture: () => void
  endGesture: () => void
  undo: () => void
  redo: () => void
  loadProfile: (p: BrandProfile) => void
  newDesign: () => void
  markSaved: (p: BrandProfile) => void
  restore: (s: Partial<StudioState>) => void
}

const HISTORY_LIMIT = 100

export const useStudioStore = create<StudioState>((set, get) => {
  /** Applies a change to the design, recording undo history. */
  const commit = (fn: (s: StudioState) => Partial<StudioState>) =>
    set((s) => {
      const change = fn(s)
      if (s.gesture) return { ...change, dirty: true }
      const snap: Snapshot = { layers: s.layers, animation: s.animation }
      return { ...change, past: [...s.past.slice(-HISTORY_LIMIT + 1), snap], future: [], dirty: true }
    })

  const mapLayer = (id: string, fn: (l: WatermarkLayer) => WatermarkLayer) =>
    commit((s) => ({ layers: s.layers.map((l) => (l.id === id ? fn(l) : l)) }))

  return {
    mediaId: null,
    profileId: null,
    profileName: 'Untitled profile',
    description: '',
    layers: [],
    animation: DEFAULT_ANIMATION,
    exportSettings: DEFAULT_EXPORT_SETTINGS,
    selectedLayerId: null,
    dirty: false,
    past: [],
    future: [],
    gesture: false,

    setMedia: (mediaId) => set({ mediaId }),
    selectLayer: (selectedLayerId) => set({ selectedLayerId }),

    addTextLayer: () => {
      const n = get().layers.filter((l) => l.kind === 'text').length
      const layer = createTextLayer({}, n ? `Text ${n + 1}` : 'Text')
      commit((s) => ({ layers: [...s.layers, layer] }))
      set({ selectedLayerId: layer.id })
    },
    addImageLayer: (assetId, name) => {
      const layer = createImageLayer(assetId, name)
      commit((s) => ({ layers: [...s.layers, layer] }))
      set({ selectedLayerId: layer.id })
    },
    updateLayer: (id, patch) => mapLayer(id, (l) => ({ ...l, ...patch }) as WatermarkLayer),
    updateTextConfig: (id, patch) =>
      mapLayer(id, (l) => (l.kind === 'text' ? { ...l, config: { ...l.config, ...patch } } : l)),
    updateImageConfig: (id, patch) =>
      mapLayer(id, (l) => (l.kind === 'image' ? { ...l, config: { ...l.config, ...patch } } : l)),
    replaceImageAsset: (id, assetId) => mapLayer(id, (l) => (l.kind === 'image' ? { ...l, assetId } : l)),
    removeLayer: (id) => {
      commit((s) => ({ layers: s.layers.filter((l) => l.id !== id) }))
      if (get().selectedLayerId === id) set({ selectedLayerId: null })
    },
    duplicateLayer: (id) => {
      const src = get().layers.find((l) => l.id === id)
      if (!src) return
      const copy = structuredClone(src)
      copy.id = uid()
      copy.name = `${src.name} copy`
      if (copy.config.position.anchor === 'custom') {
        copy.config.position = { ...copy.config.position, x: copy.config.position.x + 3, y: copy.config.position.y + 3 }
      }
      commit((s) => {
        const i = s.layers.findIndex((l) => l.id === id)
        const layers = [...s.layers]
        layers.splice(i + 1, 0, copy)
        return { layers }
      })
      set({ selectedLayerId: copy.id })
    },
    moveLayer: (id, delta) =>
      commit((s) => {
        const i = s.layers.findIndex((l) => l.id === id)
        const j = i + delta
        if (i < 0 || j < 0 || j >= s.layers.length) return {}
        const layers = [...s.layers]
        ;[layers[i], layers[j]] = [layers[j], layers[i]]
        return { layers }
      }),
    setAnimation: (patch) => commit((s) => ({ animation: { ...s.animation, ...patch } })),
    setExportSettings: (exportSettings) => set({ exportSettings, dirty: true }),
    setProfileMeta: (profileName, description) =>
      set((s) => ({ profileName, description: description ?? s.description, dirty: true })),

    beginGesture: () =>
      set((s) =>
        s.gesture
          ? {}
          : { gesture: true, past: [...s.past.slice(-HISTORY_LIMIT + 1), { layers: s.layers, animation: s.animation }], future: [] },
      ),
    endGesture: () => set({ gesture: false }),

    undo: () =>
      set((s) => {
        const prev = s.past[s.past.length - 1]
        if (!prev) return {}
        return {
          past: s.past.slice(0, -1),
          future: [{ layers: s.layers, animation: s.animation }, ...s.future],
          layers: prev.layers,
          animation: prev.animation,
          dirty: true,
        }
      }),
    redo: () =>
      set((s) => {
        const next = s.future[0]
        if (!next) return {}
        return {
          future: s.future.slice(1),
          past: [...s.past, { layers: s.layers, animation: s.animation }],
          layers: next.layers,
          animation: next.animation,
          dirty: true,
        }
      }),

    loadProfile: (p) =>
      set({
        profileId: p.id,
        profileName: p.name,
        description: p.description,
        layers: structuredClone(p.layers),
        animation: { ...p.animation },
        exportSettings: p.exportSettings ? { ...p.exportSettings } : get().exportSettings,
        selectedLayerId: p.layers[0]?.id ?? null,
        dirty: false,
        past: [],
        future: [],
      }),
    newDesign: () =>
      set({
        profileId: null,
        profileName: 'Untitled profile',
        description: '',
        layers: [createTextLayer()],
        animation: DEFAULT_ANIMATION,
        selectedLayerId: null,
        dirty: false,
        past: [],
        future: [],
      }),
    markSaved: (p) => set({ profileId: p.id, profileName: p.name, dirty: false }),
    restore: (s) => set(s),
  }
})

export const selectedLayer = (s: StudioState) => s.layers.find((l) => l.id === s.selectedLayerId) ?? null
