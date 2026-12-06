import { ask, open, save } from '@tauri-apps/plugin-dialog'
import { Copy, Download, FileUp, Layers, MoreHorizontal, Palette, Pencil, Plus, Trash2 } from 'lucide-react'
import { EmptyState } from '@/components/common/fields'
import { ViewHeader } from '@/components/layout/ViewHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { confirmDiscard, openProfileInStudio } from '@/features/watermark/studioActions'
import { formatDate } from '@/lib/utils'
import { useAppStore } from '@/stores/appStore'
import { useProfileStore } from '@/stores/profileStore'
import { useStudioStore } from '@/stores/studioStore'
import { CODEC_LABELS } from '@/types/export'
import type { BrandProfile } from '@/types/watermark'
import { ProfileThumbnail } from './ProfileThumbnail'

export function ProfilesView() {
  const { profiles, loaded, save: saveProfile, remove, importFromFile, exportToFile } = useProfileStore()
  const setView = useAppStore((s) => s.setView)
  const studio = useStudioStore()

  const edit = async (p: BrandProfile) => {
    if (await openProfileInStudio(p)) setView('studio')
  }

  const createNew = async () => {
    if (!(await confirmDiscard())) return
    studio.newDesign()
    setView('studio')
  }

  const duplicate = (p: BrandProfile) =>
    saveProfile({
      id: null,
      name: `${p.name} copy`,
      description: p.description,
      layers: p.layers,
      animation: p.animation,
      exportSettings: p.exportSettings,
    })

  const exportProfile = async (p: BrandProfile) => {
    const path = await save({
      title: 'Export brand profile',
      defaultPath: `${p.name.replace(/[<>:"/\\|?*]/g, '_')}.markflowx.json`,
      filters: [{ name: 'MarkFlowX profile', extensions: ['json'] }],
    })
    if (path) await exportToFile(p.id, path)
  }

  const importProfile = async () => {
    const path = await open({ title: 'Import brand profile', filters: [{ name: 'MarkFlowX profile', extensions: ['json'] }] })
    if (path && !Array.isArray(path)) await importFromFile(path)
  }

  const del = async (p: BrandProfile) => {
    if (await ask(`Delete the brand profile “${p.name}”? This cannot be undone.`, { title: 'Delete profile', kind: 'warning' })) {
      await remove(p.id)
      if (studio.profileId === p.id) useStudioStore.setState({ profileId: null, dirty: true })
    }
  }

  return (
    <div className="flex h-full flex-col">
      <ViewHeader title="Brand Profiles" subtitle="Reusable watermark designs with their export preferences">
        <Button variant="secondary" size="sm" onClick={importProfile}>
          <FileUp /> Import
        </Button>
        <Button size="sm" onClick={createNew}>
          <Plus /> New profile
        </Button>
      </ViewHeader>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {loaded && profiles.length === 0 ? (
          <EmptyState
            icon={<Palette />}
            title="No brand profiles yet"
            description="Design a watermark in the Studio and save it as a profile to reuse it across videos and batch exports."
          >
            <Button onClick={createNew}>
              <Plus /> Create profile
            </Button>
            <Button variant="secondary" onClick={importProfile}>
              <FileUp /> Import profile
            </Button>
          </EmptyState>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
            {profiles.map((p) => (
              <div key={p.id} className="group overflow-hidden rounded-lg border border-border bg-surface hover:border-border-strong">
                <button type="button" className="block w-full" onClick={() => edit(p)} aria-label={`Edit ${p.name}`}>
                  <ProfileThumbnail layers={p.layers} />
                </button>
                <div className="flex items-start gap-2 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[13px] font-semibold">{p.name}</p>
                      {studio.profileId === p.id ? <Badge>In Studio</Badge> : null}
                    </div>
                    <p className="mt-0.5 truncate text-[11.5px] text-subtle">
                      <Layers className="mr-1 inline h-3 w-3" />
                      {p.layers.length} layer{p.layers.length === 1 ? '' : 's'}
                      {p.animation.kind === 'fade' ? ' · fade' : ''}
                      {p.exportSettings ? ` · ${p.exportSettings.container.toUpperCase()} ${CODEC_LABELS[p.exportSettings.videoCodec]}` : ''}
                    </p>
                    <p className="text-[11px] text-subtle">Updated {formatDate(p.updatedAt)}</p>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${p.name}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => edit(p)}>
                        <Pencil /> Edit in Studio
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void duplicate(p)}>
                        <Copy /> Duplicate
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void exportProfile(p)}>
                        <Download /> Export to file…
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem danger onSelect={() => void del(p)}>
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
