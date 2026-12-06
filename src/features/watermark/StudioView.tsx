import { ChevronDown, CopyPlus, Download, FilePlus2, FolderOpen, Frame, Redo2, Save, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Field } from '@/components/common/fields'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Select } from '@/components/ui/select'
import { Tooltip } from '@/components/ui/tooltip'
import { AddToQueueDialog } from '@/features/batch/AddToQueueDialog'
import { cn, formatDuration, modKey } from '@/lib/utils'
import { useMediaStore } from '@/stores/mediaStore'
import { useProfileStore } from '@/stores/profileStore'
import { selectedLayer, useStudioStore } from '@/stores/studioStore'
import { DesignInspector } from './inspector/DesignInspector'
import { ImageInspector } from './inspector/ImageInspector'
import { TextInspector } from './inspector/TextInspector'
import { LayerPanel } from './LayerPanel'
import { PreviewStage } from './PreviewStage'
import { confirmDiscard, openProfileInStudio, saveStudioProfile } from './studioActions'
import { Timeline } from './Timeline'

import { OPEN_EXPORT_EVENT } from './studioBus'

export function StudioView() {
  const media = useMediaStore((s) => s.items)
  const profiles = useProfileStore((s) => s.profiles)
  const studio = useStudioStore()
  const layer = useStudioStore(selectedLayer)
  const [exportOpen, setExportOpen] = useState(false)
  const [safeArea, setSafeArea] = useState(true)
  useEffect(() => {
    const open = () => setExportOpen(true)
    window.addEventListener(OPEN_EXPORT_EVENT, open)
    return () => window.removeEventListener(OPEN_EXPORT_EVENT, open)
  }, [])

  const current = media.find((m) => m.id === studio.mediaId) ?? null

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-[15px] font-semibold">{studio.profileName}</h1>
            {studio.dirty ? <span className="h-1.5 w-1.5 rounded-full bg-warning" title="Unsaved changes" aria-label="Unsaved changes" /> : null}
          </div>
          <p className="text-xs text-muted">{studio.profileId ? 'Brand profile' : 'Unsaved design'} · Watermark Studio</p>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <Tooltip content={`Undo (${modKey}+Z)`}>
            <Button variant="ghost" size="icon" onClick={studio.undo} disabled={!studio.past.length} aria-label="Undo">
              <Undo2 />
            </Button>
          </Tooltip>
          <Tooltip content={`Redo (${modKey}+Shift+Z)`}>
            <Button variant="ghost" size="icon" onClick={studio.redo} disabled={!studio.future.length} aria-label="Redo">
              <Redo2 />
            </Button>
          </Tooltip>
          <Tooltip content="Show safe-area margins">
            <Button variant="ghost" size="icon" onClick={() => setSafeArea(!safeArea)} aria-pressed={safeArea} aria-label="Toggle safe area" className={cn(safeArea && 'text-accent')}>
              <Frame />
            </Button>
          </Tooltip>
          <div className="mx-1 h-5 w-px bg-border" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="sm">
                <FolderOpen /> Profiles <ChevronDown className="!size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-96 overflow-y-auto">
              <DropdownMenuItem
                onSelect={async () => {
                  if (await confirmDiscard()) studio.newDesign()
                }}
              >
                <FilePlus2 /> New design
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void saveStudioProfile(true)} disabled={!studio.layers.length}>
                <CopyPlus /> Save as new profile
              </DropdownMenuItem>
              {profiles.length ? <DropdownMenuSeparator /> : null}
              {profiles.map((p) => (
                <DropdownMenuItem key={p.id} onSelect={() => void openProfileInStudio(p)}>
                  <span className={cn('h-1.5 w-1.5 rounded-full', p.id === studio.profileId ? 'bg-accent' : 'bg-transparent')} />
                  {p.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip content={`Save profile (${modKey}+S)`}>
            <Button variant="secondary" size="sm" onClick={() => void saveStudioProfile()} disabled={!studio.layers.length}>
              <Save /> Save
            </Button>
          </Tooltip>
          <Tooltip content={`Export (${modKey}+E)`}>
            <Button size="sm" onClick={() => setExportOpen(true)} disabled={!studio.layers.length || !media.length}>
              <Download /> Export
            </Button>
          </Tooltip>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-64 shrink-0 flex-col border-r border-border bg-surface/40">
          <div className="border-b border-border p-4">
            <Field label="Preview video">
              <Select
                value={studio.mediaId ?? undefined}
                placeholder={media.length ? 'Choose a video…' : 'Import videos in the Library'}
                disabled={!media.length}
                onChange={(id) => studio.setMedia(id)}
                options={media.map((m) => ({ value: m.id, label: m.fileName }))}
              />
            </Field>
            {current ? (
              <p className="mt-1.5 text-[11px] text-subtle">
                {current.width}×{current.height} · {Math.round(current.fps * 100) / 100} fps · {formatDuration(current.durationSec)}
              </p>
            ) : null}
          </div>
          <LayerPanel />
        </aside>

        <main className="flex min-w-0 flex-1 flex-col bg-background">
          <div className="min-h-0 flex-1 p-6">
            <PreviewStage media={current} showSafeArea={safeArea} />
          </div>
          <Timeline disabled={!current} />
        </main>

        <aside className="w-80 shrink-0 overflow-y-auto border-l border-border bg-surface/40" aria-label="Inspector">
          {layer?.kind === 'text' ? (
            <TextInspector key={layer.id} layer={layer} />
          ) : layer?.kind === 'image' ? (
            <ImageInspector key={layer.id} layer={layer} />
          ) : (
            <DesignInspector />
          )}
        </aside>
      </div>
      <AddToQueueDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        initialMediaIds={studio.mediaId ? [studio.mediaId] : []}
        preferStudioDesign
      />
    </div>
  )
}
