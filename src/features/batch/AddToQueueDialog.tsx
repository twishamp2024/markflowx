import { Loader2, Palette } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Field } from '@/components/common/fields'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogBody, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Select } from '@/components/ui/select'
import { ExportSettingsForm } from '@/features/export/ExportSettingsForm'
import { formatDuration } from '@/lib/utils'
import { notifyError, toast, useAppStore } from '@/stores/appStore'
import { useMediaStore } from '@/stores/mediaStore'
import { useProfileStore } from '@/stores/profileStore'
import { useStudioStore } from '@/stores/studioStore'
import { DEFAULT_EXPORT_SETTINGS, type ExportSettings } from '@/types/export'
import { enqueueExports, type DesignSource } from './enqueue'

const CURRENT = '__studio__'

/**
 * Batch export dialog: choose videos, a brand profile (or the current Studio
 * design) and export settings, then queue one job per video.
 */
export function AddToQueueDialog({
  open,
  onOpenChange,
  initialMediaIds = [],
  preferStudioDesign = false,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  initialMediaIds?: string[]
  preferStudioDesign?: boolean
}) {
  const media = useMediaStore((s) => s.items)
  const profiles = useProfileStore((s) => s.profiles)
  const studio = useStudioStore()
  const setView = useAppStore((s) => s.setView)
  const defaultDir = useAppStore((s) => s.settings?.defaultOutputDir ?? null)

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [designId, setDesignId] = useState<string>(CURRENT)
  const [settings, setSettings] = useState<ExportSettings>(DEFAULT_EXPORT_SETTINGS)
  const [busy, setBusy] = useState<string | null>(null)

  const hasStudioDesign = studio.layers.length > 0

  // Reset when (re)opened.
  useEffect(() => {
    if (!open) return
    setSelected(new Set(initialMediaIds.length ? initialMediaIds : media.map((m) => m.id)))
    const useStudio = (preferStudioDesign || !profiles.length) && hasStudioDesign
    const first = useStudio ? CURRENT : (studio.profileId ?? profiles[0]?.id ?? CURRENT)
    setDesignId(first)
    const fromProfile = profiles.find((p) => p.id === first)?.exportSettings
    const base = first === CURRENT ? studio.exportSettings : (fromProfile ?? studio.exportSettings)
    setSettings({ ...base, outputDir: base.outputDir ?? defaultDir })
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const design: DesignSource | null = useMemo(() => {
    if (designId === CURRENT) {
      return {
        profileId: studio.profileId,
        profileName: studio.profileName,
        layers: studio.layers,
        animation: studio.animation,
      }
    }
    const p = profiles.find((x) => x.id === designId)
    return p ? { profileId: p.id, profileName: p.name, layers: p.layers, animation: p.animation } : null
  }, [designId, profiles, studio.layers, studio.animation, studio.profileId, studio.profileName])

  const designOptions = [
    ...(hasStudioDesign ? [{ value: CURRENT, label: `Current Studio design${studio.dirty ? ' (unsaved)' : ''} — ${studio.profileName}` }] : []),
    ...profiles.map((p) => ({ value: p.id, label: p.name })),
  ]

  const submit = async () => {
    if (!design) return
    setBusy('Preparing…')
    try {
      const jobs = await enqueueExports([...selected], design, settings, (d, t) => setBusy(`Rendering overlays ${d}/${t}…`))
      toast({ kind: 'success', title: `Queued ${jobs.length} export${jobs.length === 1 ? '' : 's'}` })
      onOpenChange(false)
      setView('queue')
    } catch (e) {
      notifyError(e, 'Could not add to queue')
    } finally {
      setBusy(null)
    }
  }

  const allChecked = selected.size === media.length && media.length > 0

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent title="Export videos" description="Each video becomes a job in the processing queue." className="max-w-4xl">
        <DialogBody className="grid grid-cols-[1fr_1.1fr] gap-6">
          <div className="flex min-h-0 flex-col gap-4">
            <Field label="Watermark">
              {designOptions.length ? (
                <Select
                  value={designId}
                  onChange={(id) => {
                    setDesignId(id)
                    const p = profiles.find((x) => x.id === id)
                    if (p?.exportSettings) setSettings({ ...p.exportSettings, outputDir: settings.outputDir })
                  }}
                  options={designOptions}
                />
              ) : (
                <p className="flex items-center gap-2 rounded-md border border-dashed border-border p-3 text-xs text-muted">
                  <Palette className="h-4 w-4" /> Create a design in the Studio or a brand profile first.
                </p>
              )}
            </Field>
            <div className="flex min-h-0 flex-1 flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted">
                  Videos ({selected.size}/{media.length})
                </span>
                <button
                  type="button"
                  className="text-xs text-accent hover:underline"
                  onClick={() => setSelected(allChecked ? new Set() : new Set(media.map((m) => m.id)))}
                >
                  {allChecked ? 'Select none' : 'Select all'}
                </button>
              </div>
              <div className="max-h-[46vh] min-h-40 overflow-y-auto rounded-md border border-border">
                {media.length === 0 ? (
                  <p className="p-4 text-center text-xs text-muted">Import videos in the Library first.</p>
                ) : (
                  media.map((m) => (
                    <label key={m.id} className="flex items-center gap-2.5 border-b border-border/60 px-3 py-2 last:border-0 hover:bg-surface-2">
                      <Checkbox
                        checked={selected.has(m.id)}
                        onCheckedChange={(c) =>
                          setSelected((s) => {
                            const n = new Set(s)
                            if (c) n.add(m.id)
                            else n.delete(m.id)
                            return n
                          })
                        }
                      />
                      <span className="min-w-0 flex-1 truncate text-[13px]">{m.fileName}</span>
                      <span className="shrink-0 text-[11px] text-subtle">
                        {m.width}×{m.height} · {formatDuration(m.durationSec)}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>
          <div className="min-h-0">
            <ExportSettingsForm value={settings} onChange={setSettings} />
          </div>
        </DialogBody>
        <DialogFooter>
          {busy ? (
            <span className="mr-auto flex items-center gap-2 text-xs text-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> {busy}
            </span>
          ) : null}
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={!!busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!!busy || !design || selected.size === 0}>
            Add {selected.size || ''} to queue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
