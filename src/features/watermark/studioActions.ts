import { ask } from '@tauri-apps/plugin-dialog'
import { toast } from '@/stores/appStore'
import { useProfileStore } from '@/stores/profileStore'
import { useStudioStore } from '@/stores/studioStore'
import type { BrandProfile } from '@/types/watermark'

/** Saves the Studio design as a brand profile (updating the loaded one unless `asNew`). */
export async function saveStudioProfile(asNew = false): Promise<BrandProfile | null> {
  const s = useStudioStore.getState()
  let name = s.profileName.trim() || 'Untitled profile'
  if (asNew && s.profileId) name = `${name} copy`
  const saved = await useProfileStore.getState().save({
    id: asNew ? null : s.profileId,
    name,
    description: s.description,
    layers: s.layers,
    animation: s.animation,
    exportSettings: s.exportSettings,
  })
  if (saved) {
    useStudioStore.getState().markSaved(saved)
    toast({ kind: 'success', title: `Saved “${saved.name}”` })
  }
  return saved
}

/** Returns false if the user chose to keep their unsaved changes. */
export async function confirmDiscard(): Promise<boolean> {
  if (!useStudioStore.getState().dirty) return true
  return ask('The current design has unsaved changes. Discard them?', { title: 'Unsaved changes', kind: 'warning' })
}

export async function openProfileInStudio(p: BrandProfile): Promise<boolean> {
  if (useStudioStore.getState().profileId !== p.id && !(await confirmDiscard())) return false
  useStudioStore.getState().loadProfile(p)
  return true
}
