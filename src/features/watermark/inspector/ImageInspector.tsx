import { ImageIcon, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Section, SliderField } from '@/components/common/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useStudioStore } from '@/stores/studioStore'
import type { ImageLayer, ImageLayerConfig } from '@/types/watermark'
import { loadAsset } from '../engine/assets'
import { pickImageAsset } from '../LayerPanel'
import { PositionSection, ShadowSection, TransformFields, useGestureProps } from './common'

export function ImageInspector({ layer }: { layer: ImageLayer }) {
  const update = useStudioStore((s) => s.updateImageConfig)
  const updateLayer = useStudioStore((s) => s.updateLayer)
  const replaceAsset = useStudioStore((s) => s.replaceImageAsset)
  const c = layer.config
  const set = (patch: Partial<ImageLayerConfig>) => update(layer.id, patch)
  const g = useGestureProps()
  const [info, setInfo] = useState<{ url: string; name: string; w: number; h: number } | null>(null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    let alive = true
    setMissing(false)
    loadAsset(layer.assetId)
      .then((e) => alive && setInfo({ url: e.url, name: e.fileName, w: e.width, h: e.height }))
      .catch(() => alive && setMissing(true))
    return () => {
      alive = false
    }
  }, [layer.assetId])

  const replace = async () => {
    const a = await pickImageAsset()
    if (!a) return
    // Replacing the image keeps styling and placement.
    replaceAsset(layer.id, a.id)
  }

  return (
    <>
      <Section title="Image">
        <div className="flex items-center gap-3">
          <div className="checkerboard flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border">
            {info ? <img src={info.url} alt="" className="max-h-full max-w-full object-contain" /> : <ImageIcon className="h-5 w-5 text-subtle" />}
          </div>
          <div className="min-w-0 flex-1">
            <Input value={layer.name} onChange={(e) => updateLayer(layer.id, { name: e.target.value })} aria-label="Layer name" className="h-7" />
            <p className="mt-1 truncate text-[11px] text-subtle">
              {missing ? 'Image file is missing' : info ? `${info.name} · ${info.w}×${info.h}` : 'Loading…'}
            </p>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={replace}>
          <RefreshCw /> Replace image
        </Button>
        <SliderField label="Size" value={c.size} min={1} max={100} step={0.5} precision={1} suffix="%" onChange={(size) => set({ size })} {...g} />
        <TransformFields opacity={c.opacity} rotation={c.rotation} onChange={set} />
      </Section>
      <ShadowSection value={c.shadow} onChange={(shadow) => set({ shadow })} />
      <PositionSection value={c.position} onChange={(position) => set({ position })} />
    </>
  )
}
