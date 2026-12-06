import { useEffect, useRef } from 'react'
import { loadLayerImages } from '@/features/watermark/engine/assets'
import { ensureFontsLoaded } from '@/features/watermark/engine/fonts'
import { browserCanvasFactory, renderOverlay } from '@/features/watermark/engine/render'
import type { WatermarkLayer } from '@/types/watermark'

/** Renders a profile's watermark onto a neutral 16:9 frame using the shared engine. */
export function ProfileThumbnail({ layers, width = 480 }: { layers: WatermarkLayer[]; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const height = Math.round((width * 9) / 16)
  useEffect(() => {
    let alive = true
    void (async () => {
      const [{ images }] = await Promise.all([
        loadLayerImages(layers),
        ensureFontsLoaded(layers.flatMap((l) => (l.kind === 'text' ? [l.config] : []))),
      ])
      const c = ref.current
      const ctx = c?.getContext('2d')
      if (!alive || !c || !ctx) return
      const g = ctx.createLinearGradient(0, 0, width, height)
      g.addColorStop(0, '#334155')
      g.addColorStop(1, '#1e293b')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, width, height)
      renderOverlay(ctx, { w: width, h: height }, layers, images, browserCanvasFactory)
    })()
    return () => {
      alive = false
    }
  }, [layers, width, height])
  return <canvas ref={ref} width={width} height={height} className="aspect-video w-full" aria-hidden />
}
