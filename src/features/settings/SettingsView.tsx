import { open } from '@tauri-apps/plugin-dialog'
import { CheckCircle2, Cpu, FolderOpen, Keyboard, RefreshCw, X, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Field, Kbd } from '@/components/common/fields'
import { ViewHeader } from '@/components/layout/ViewHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { modKey } from '@/lib/utils'
import { useAppStore } from '@/stores/appStore'
import type { AppSettings } from '@/types/system'

export const SHORTCUTS: [string, string][] = [
  [`${modKey}+1…5`, 'Switch view'],
  [`${modKey}+O`, 'Import videos'],
  [`${modKey}+Shift+O`, 'Import folder (with subfolders)'],
  [`${modKey}+S`, 'Save brand profile'],
  [`${modKey}+E`, 'Export current design'],
  [`${modKey}+Z / ${modKey}+Shift+Z`, 'Undo / redo'],
  ['Space', 'Play / pause preview'],
  ['← / →', 'Seek 1 s (Shift: 5 s) when no layer is selected'],
  ['Arrow keys', 'Nudge selected layer 0.5% (Shift: 2%)'],
  ['T / I', 'Add text / image layer'],
  ['Delete', 'Delete selected layer'],
  [`${modKey}+D`, 'Duplicate selected layer'],
  ['Esc', 'Deselect layer'],
]

function PathPicker({ label, value, onChange, directory }: { label: string; value: string | null; onChange: (v: string | null) => void; directory?: boolean }) {
  return (
    <Field label={label}>
      <div className="flex gap-2">
        <Input value={value ?? ''} placeholder={directory ? 'Next to source video' : 'Automatic'} readOnly className="text-xs" />
        {value ? (
          <Button variant="ghost" size="icon" onClick={() => onChange(null)} aria-label={`Clear ${label}`}>
            <X />
          </Button>
        ) : null}
        <Button
          variant="secondary"
          onClick={async () => {
            const p = await open({ directory: !!directory, title: label })
            if (p && !Array.isArray(p)) onChange(p)
          }}
        >
          <FolderOpen /> Browse
        </Button>
      </div>
    </Field>
  )
}

export function SettingsView() {
  const { system, settings, saveSettings, redetect } = useAppStore()
  const [draft, setDraft] = useState<AppSettings | null>(settings)
  const [busy, setBusy] = useState(false)
  useEffect(() => setDraft(settings), [settings])
  if (!draft) return null
  const changed = JSON.stringify(draft) !== JSON.stringify(settings)

  return (
    <div className="flex h-full flex-col">
      <ViewHeader title="Settings" subtitle={`MarkFlowX ${system?.appVersion ?? ''} · ${system?.platform ?? ''} ${system?.arch ?? ''}`}>
        <Button size="sm" disabled={!changed} onClick={() => saveSettings(draft)}>
          Save changes
        </Button>
      </ViewHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
          <section className="rounded-lg border border-border bg-surface p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold">FFmpeg</h2>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  await redetect().finally(() => setBusy(false))
                }}
              >
                <RefreshCw className={busy ? 'animate-spin' : ''} /> Re-detect
              </Button>
            </div>
            {system?.ffmpeg ? (
              <div className="mb-4 flex items-start gap-2.5 rounded-md bg-success/10 p-3 text-xs">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-foreground">{system.ffmpeg.version}</p>
                  <p className="truncate text-muted" title={system.ffmpeg.ffmpeg}>
                    {system.ffmpeg.ffmpeg} <Badge variant="muted">{system.ffmpeg.source}</Badge>
                  </p>
                </div>
              </div>
            ) : (
              <div className="mb-4 flex items-start gap-2.5 rounded-md bg-danger/10 p-3 text-xs">
                <XCircle className="h-4 w-4 shrink-0 text-danger" />
                <p className="text-foreground">{system?.ffmpegError ?? 'FFmpeg was not found.'}</p>
              </div>
            )}
            <div className="mb-4 flex items-center gap-2 text-xs text-muted">
              <Cpu className="h-4 w-4" />
              {system?.encoders.detected ? (
                system.encoders.hardware.length ? (
                  <span>
                    Hardware encoders:{' '}
                    {system.encoders.hardware.map((h) => (
                      <Badge key={h} variant="success" className="mr-1">
                        {h}
                      </Badge>
                    ))}
                  </span>
                ) : (
                  'No working hardware encoder found — software encoding will be used.'
                )
              ) : (
                'Detecting encoders…'
              )}
            </div>
            <div className="flex flex-col gap-3">
              <PathPicker label="Custom FFmpeg executable" value={draft.ffmpegPath} onChange={(ffmpegPath) => setDraft({ ...draft, ffmpegPath })} />
              <PathPicker label="Custom FFprobe executable" value={draft.ffprobePath} onChange={(ffprobePath) => setDraft({ ...draft, ffprobePath })} />
            </div>
          </section>

          <section className="rounded-lg border border-border bg-surface p-5">
            <h2 className="mb-4 text-sm font-semibold">Processing</h2>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Simultaneous exports" hint="More parallel jobs use more CPU/GPU and memory.">
                <Select
                  value={String(draft.concurrency)}
                  onChange={(v) => setDraft({ ...draft, concurrency: Number(v) })}
                  options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n} job${n > 1 ? 's' : ''} at a time` }))}
                />
              </Field>
              <PathPicker directory label="Default output folder" value={draft.defaultOutputDir} onChange={(defaultOutputDir) => setDraft({ ...draft, defaultOutputDir })} />
            </div>
          </section>

          <section className="rounded-lg border border-border bg-surface p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold">
              <Keyboard className="h-4 w-4 text-muted" /> Keyboard shortcuts
            </h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-xs">
              {SHORTCUTS.map(([k, d]) => (
                <div key={k} className="contents">
                  <dt>
                    <Kbd>{k}</Kbd>
                  </dt>
                  <dd className="text-muted">{d}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="rounded-lg border border-border bg-surface p-5 text-xs text-muted">
            <h2 className="mb-2 text-sm font-semibold text-foreground">Data</h2>
            <p className="select-text break-all">Library, profiles and queue are stored locally in {system?.dataDir}</p>
            <p className="mt-1">MarkFlowX works fully offline — no account or subscription required.</p>
          </section>
        </div>
      </div>
    </div>
  )
}
