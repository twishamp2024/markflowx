// Persists the Studio working session inside the project record so an
// unsaved design survives restarts. The payload is versioned; older payloads
// are migrated, unknown future versions are ignored rather than crashing.
import { normalizeLayers } from '@/features/watermark/engine/normalize'
import { debounce } from '@/lib/utils'
import { api } from '@/services/api'
import { useStudioStore, type StudioState } from '@/stores/studioStore'
import { DEFAULT_ANIMATION, DEFAULT_EXPORT_SETTINGS, type AnimationSettings, type ExportSettings } from '@/types/export'
import type { WatermarkLayer } from '@/types/watermark'

export const PROJECT_SESSION_VERSION = 1

export interface ProjectSessionV1 {
  schemaVersion: 1
  mediaId: string | null
  profileId: string | null
  profileName: string
  description: string
  layers: WatermarkLayer[]
  animation: AnimationSettings
  exportSettings: ExportSettings
  dirty: boolean
}

type Raw = Record<string, unknown>

export function migrateSession(raw: unknown): ProjectSessionV1 | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Raw
  const version = typeof r.schemaVersion === 'number' ? r.schemaVersion : 0
  if (version > PROJECT_SESSION_VERSION || version < 1) return null
  return {
    schemaVersion: 1,
    mediaId: typeof r.mediaId === 'string' ? r.mediaId : null,
    profileId: typeof r.profileId === 'string' ? r.profileId : null,
    profileName: typeof r.profileName === 'string' && r.profileName ? r.profileName : 'Untitled profile',
    description: typeof r.description === 'string' ? r.description : '',
    layers: normalizeLayers(r.layers),
    animation: { ...DEFAULT_ANIMATION, ...(r.animation as Partial<AnimationSettings>) },
    exportSettings: { ...DEFAULT_EXPORT_SETTINGS, ...(r.exportSettings as Partial<ExportSettings>) },
    dirty: r.dirty === true,
  }
}

function snapshot(s: StudioState): ProjectSessionV1 {
  return {
    schemaVersion: 1,
    mediaId: s.mediaId,
    profileId: s.profileId,
    profileName: s.profileName,
    description: s.description,
    layers: s.layers,
    animation: s.animation,
    exportSettings: s.exportSettings,
    dirty: s.dirty,
  }
}

/** Loads the saved session into the Studio. Returns true if one was restored. */
export async function restoreSession(validMediaIds: Set<string>): Promise<boolean> {
  try {
    const project = await api.getProject()
    const session = migrateSession(JSON.parse(project.data || '{}'))
    if (!session) return false
    useStudioStore.getState().restore({
      ...session,
      mediaId: session.mediaId && validMediaIds.has(session.mediaId) ? session.mediaId : null,
      selectedLayerId: null,
      past: [],
      future: [],
    })
    return true
  } catch {
    return false
  }
}

/** Saves the session whenever the Studio changes (debounced). Returns an unsubscribe function. */
export function autosaveSession(): () => void {
  const save = debounce((s: StudioState) => {
    void api.saveProjectState(PROJECT_SESSION_VERSION, JSON.stringify(snapshot(s))).catch(() => undefined)
  }, 800)
  return useStudioStore.subscribe((s, prev) => {
    if (
      s.layers !== prev.layers ||
      s.animation !== prev.animation ||
      s.exportSettings !== prev.exportSettings ||
      s.mediaId !== prev.mediaId ||
      s.profileId !== prev.profileId ||
      s.profileName !== prev.profileName ||
      s.description !== prev.description ||
      s.dirty !== prev.dirty
    ) {
      save(s)
    }
  })
}
