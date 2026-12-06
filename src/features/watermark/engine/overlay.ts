// Export-side rendering: produces the full-frame transparent PNG handed to FFmpeg.
import type { WatermarkLayer } from '@/types/watermark'
import { loadLayerImages } from './assets'
import { ensureFontsLoaded } from './fonts'
import { browserCanvasFactory, renderOverlay, type ImageSourceMap } from './render'

export interface PreparedDesign {
  layers: WatermarkLayer[]
  images: ImageSourceMap
}

/** Loads fonts and images once so many overlays can be rendered quickly. */
export async function prepareDesign(layers: WatermarkLayer[]): Promise<PreparedDesign> {
  const { images, missing } = await loadLayerImages(layers)
  if (missing.length) {
    throw new Error(`Watermark image missing for layer(s): ${missing.join(', ')}`)
  }
  await ensureFontsLoaded(layers.flatMap((l) => (l.kind === 'text' ? [l.config] : [])))
  return { layers, images }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => {
      const s = String(r.result)
      resolve(s.slice(s.indexOf(',') + 1))
    }
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

/** Renders the overlay at exactly width×height and returns base64 PNG data. */
export async function renderOverlayPng(design: PreparedDesign, width: number, height: number): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is not available')
  renderOverlay(ctx, { w: width, h: height }, design.layers, design.images, browserCanvasFactory)
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
  if (!blob) throw new Error('Could not encode the watermark overlay')
  return blobToBase64(blob)
}
