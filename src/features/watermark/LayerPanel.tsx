import { open } from '@tauri-apps/plugin-dialog'
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, ImagePlus, Image as ImageIcon, Trash2, Type } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { IMAGE_EXTENSIONS } from '@/features/media/importActions'
import { cn } from '@/lib/utils'
import { api } from '@/services/api'
import { notifyError } from '@/stores/appStore'
import { useStudioStore } from '@/stores/studioStore'
import { primeAsset } from './engine/assets'

export async function pickImageAsset(): Promise<{ id: string; name: string } | null> {
  const picked = await open({ title: 'Choose a logo or image', filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS }] })
  if (!picked || Array.isArray(picked)) return null
  try {
    const data = await api.importImageAsset(picked)
    await primeAsset(data)
    return { id: data.asset.id, name: data.asset.fileName.replace(/\.[^.]+$/, '') }
  } catch (e) {
    notifyError(e, 'Could not import image')
    return null
  }
}

export function LayerPanel() {
  const { layers, selectedLayerId, selectLayer, addTextLayer, addImageLayer, updateLayer, removeLayer, duplicateLayer, moveLayer } =
    useStudioStore()

  const addImage = async () => {
    const a = await pickImageAsset()
    if (a) addImageLayer(a.id, a.name)
  }

  // Top of the list = top-most layer (drawn last).
  const ordered = [...layers].reverse()

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-4 pb-2 pt-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Layers</span>
        <div className="flex gap-1">
          <Tooltip content="Add text layer (T)">
            <Button variant="secondary" size="sm" onClick={addTextLayer}>
              <Type /> Text
            </Button>
          </Tooltip>
          <Tooltip content="Add image / logo layer (I)">
            <Button variant="secondary" size="sm" onClick={addImage}>
              <ImagePlus /> Image
            </Button>
          </Tooltip>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" role="listbox" aria-label="Layers">
        {ordered.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-subtle">No layers yet. Add text or a logo to start branding.</p>
        ) : null}
        {ordered.map((l) => {
          const i = layers.indexOf(l)
          const active = l.id === selectedLayerId
          return (
            <div
              key={l.id}
              role="option"
              aria-selected={active}
              tabIndex={0}
              onClick={() => selectLayer(l.id)}
              onKeyDown={(e) => e.key === 'Enter' && selectLayer(l.id)}
              className={cn(
                'group mb-0.5 flex h-9 items-center gap-2 rounded-md px-2 text-[13px]',
                active ? 'bg-primary/20 text-foreground' : 'text-foreground/85 hover:bg-surface-2',
              )}
            >
              <span className="text-muted [&_svg]:size-3.5">{l.kind === 'text' ? <Type /> : <ImageIcon />}</span>
              <span className={cn('min-w-0 flex-1 truncate', !l.visible && 'text-subtle line-through')}>
                {l.kind === 'text' ? l.config.text.split('\n')[0] || l.name : l.name}
              </span>
              <div className={cn('flex items-center', active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}>
                <button type="button" className="rounded p-1 text-muted hover:text-foreground" aria-label="Move up" disabled={i === layers.length - 1} onClick={(e) => { e.stopPropagation(); moveLayer(l.id, 1) }}>
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button type="button" className="rounded p-1 text-muted hover:text-foreground" aria-label="Move down" disabled={i === 0} onClick={(e) => { e.stopPropagation(); moveLayer(l.id, -1) }}>
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button type="button" className="rounded p-1 text-muted hover:text-foreground" aria-label="Duplicate" onClick={(e) => { e.stopPropagation(); duplicateLayer(l.id) }}>
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button type="button" className="rounded p-1 text-muted hover:text-danger" aria-label="Delete layer" onClick={(e) => { e.stopPropagation(); removeLayer(l.id) }}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <button
                type="button"
                className="rounded p-1 text-muted hover:text-foreground"
                aria-label={l.visible ? 'Hide layer' : 'Show layer'}
                onClick={(e) => {
                  e.stopPropagation()
                  updateLayer(l.id, { visible: !l.visible })
                }}
              >
                {l.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
