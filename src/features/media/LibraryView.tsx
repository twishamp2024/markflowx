import { convertFileSrc } from '@tauri-apps/api/core'
import { ask } from '@tauri-apps/plugin-dialog'
import {
  CheckSquare,
  ChevronDown,
  FileVideo,
  FolderOpen,
  FolderTree,
  Layers,
  ListPlus,
  Loader2,
  Music2,
  Trash2,
  Upload,
  VolumeX,
} from 'lucide-react'
import { useState } from 'react'
import { EmptyState } from '@/components/common/fields'
import { ViewHeader } from '@/components/layout/ViewHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { AddToQueueDialog } from '@/features/batch/AddToQueueDialog'
import { cn, formatBytes, formatDuration, modKey } from '@/lib/utils'
import { useAppStore } from '@/stores/appStore'
import { useMediaStore } from '@/stores/mediaStore'
import { useStudioStore } from '@/stores/studioStore'
import type { MediaItem } from '@/types/media'
import { pickAndImportFiles, pickAndImportFolder } from './importActions'

function MediaCard({ item, selected, onClick, onOpen }: { item: MediaItem; selected: boolean; onClick: (e: React.MouseEvent) => void; onOpen: () => void }) {
  const [thumbFailed, setThumbFailed] = useState(false)
  return (
    <button
      type="button"
      onClick={onClick}
      onDoubleClick={onOpen}
      aria-pressed={selected}
      className={cn(
        'group flex flex-col overflow-hidden rounded-lg border bg-surface text-left transition-colors',
        selected ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-border-strong',
      )}
    >
      <div className="relative aspect-video w-full overflow-hidden bg-background">
        {item.thumbnailPath && !thumbFailed ? (
          <img
            src={convertFileSrc(item.thumbnailPath)}
            alt=""
            className="absolute inset-0 h-full w-full object-contain"
            loading="lazy"
            onError={() => setThumbFailed(true)}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-subtle">
            <FileVideo className="h-8 w-8" />
          </div>
        )}
        <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10.5px] text-white">
          {formatDuration(item.durationSec)}
        </span>
        {selected ? (
          <span className="absolute left-1.5 top-1.5 rounded bg-primary p-0.5 text-white">
            <CheckSquare className="h-3.5 w-3.5" />
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5 p-2.5">
        <p className="truncate text-[13px] font-medium" title={item.path}>
          {item.fileName}
        </p>
        <div className="flex flex-wrap items-center gap-1">
          <Badge variant="muted">
            {item.width}×{item.height}
          </Badge>
          <Badge variant="muted">{Math.round(item.fps * 100) / 100} fps</Badge>
          <Badge variant="muted" className="uppercase">
            {item.videoCodec}
          </Badge>
          {item.hasAudio ? (
            <Badge variant="muted" title={`Audio: ${item.audioCodec}`}>
              <Music2 className="h-3 w-3" />
            </Badge>
          ) : (
            <Badge variant="warning" title="No audio track">
              <VolumeX className="h-3 w-3" />
            </Badge>
          )}
          <span className="ml-auto text-[11px] text-subtle">{formatBytes(item.sizeBytes)}</span>
        </div>
      </div>
    </button>
  )
}

export function LibraryView() {
  const { items, loaded, importing, selected, toggleSelect, selectAll, clearSelection, remove } = useMediaStore()
  const setView = useAppStore((s) => s.setView)
  const setMedia = useStudioStore((s) => s.setMedia)
  const [queueOpen, setQueueOpen] = useState(false)
  const selectedIds = [...selected]

  const openInStudio = (id: string) => {
    setMedia(id)
    setView('studio')
  }

  const removeSelected = async () => {
    const ok = await ask(`Remove ${selectedIds.length} video(s) from the library? Files on disk are not deleted.`, {
      title: 'Remove from library',
      kind: 'warning',
    })
    if (ok) await remove(selectedIds)
  }

  return (
    <div className="flex h-full flex-col">
      <ViewHeader
        title="Media Library"
        subtitle={`${items.length} video${items.length === 1 ? '' : 's'}${selected.size ? ` · ${selected.size} selected` : ''}`}
      >
        {selected.size > 0 ? (
          <>
            <Button variant="ghost" size="sm" onClick={clearSelection}>
              Clear selection
            </Button>
            <Button variant="secondary" size="sm" onClick={removeSelected}>
              <Trash2 /> Remove
            </Button>
            {selected.size === 1 ? (
              <Button variant="secondary" size="sm" onClick={() => openInStudio(selectedIds[0])}>
                <Layers /> Open in Studio
              </Button>
            ) : null}
            <Button size="sm" onClick={() => setQueueOpen(true)}>
              <ListPlus /> Add to queue
            </Button>
          </>
        ) : items.length ? (
          <Button variant="ghost" size="sm" onClick={selectAll}>
            Select all
          </Button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant={selected.size ? 'secondary' : 'default'} size="sm" disabled={importing}>
              {importing ? <Loader2 className="animate-spin" /> : <Upload />} Import <ChevronDown className="!size-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void pickAndImportFiles()}>
              <FileVideo /> Video files… <span className="ml-auto text-[11px] text-subtle">{modKey}+O</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void pickAndImportFolder(false)}>
              <FolderOpen /> Folder…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void pickAndImportFolder(true)}>
              <FolderTree /> Folder with subfolders… <span className="ml-auto text-[11px] text-subtle">{modKey}+⇧+O</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </ViewHeader>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {!loaded ? (
          <div className="flex h-full items-center justify-center text-muted">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<FileVideo />}
            title="Import your first videos"
            description="Add individual files or whole folders, or drag and drop videos anywhere in this window. MP4, MOV, MKV, WebM, AVI and more are supported."
          >
            <Button onClick={() => void pickAndImportFiles()}>
              <FileVideo /> Import videos
            </Button>
            <Button variant="secondary" onClick={() => void pickAndImportFolder(true)}>
              <FolderTree /> Import folder
            </Button>
          </EmptyState>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
            {items.map((item) => (
              <MediaCard
                key={item.id}
                item={item}
                selected={selected.has(item.id)}
                onClick={(e) => toggleSelect(item.id, e.ctrlKey || e.metaKey || e.shiftKey || selected.size > 1)}
                onOpen={() => openInStudio(item.id)}
              />
            ))}
          </div>
        )}
      </div>
      <AddToQueueDialog open={queueOpen} onOpenChange={setQueueOpen} initialMediaIds={selectedIds} />
    </div>
  )
}
