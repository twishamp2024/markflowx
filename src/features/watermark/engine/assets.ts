// Loads watermark image assets (logos) from the backend into decoded images.
import { api } from '@/services/api'
import type { AssetData } from '@/types/media'
import type { WatermarkLayer } from '@/types/watermark'
import type { ImageSourceMap } from './render'

interface Entry {
  source: HTMLImageElement
  width: number
  height: number
  fileName: string
  url: string
}

const cache = new Map<string, Promise<Entry>>()

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/**
 * SVGs without explicit width/height have no intrinsic size in some engines.
 * Give them one from the viewBox so they scale crisply on canvas.
 */
export function ensureSvgDimensions(svg: string): string {
  const open = /<svg\b[^>]*>/i.exec(svg)
  if (!open) return svg
  const tag = open[0]
  const hasW = /\swidth\s*=/.test(tag)
  const hasH = /\sheight\s*=/.test(tag)
  if (hasW && hasH) return svg
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(tag)
  const w = vb ? parseFloat(vb[1]) : 512
  const h = vb ? parseFloat(vb[2]) : 512
  const scale = 1024 / Math.max(w, h)
  const attrs = `${hasW ? '' : ` width="${(w * scale).toFixed(2)}"`}${hasH ? '' : ` height="${(h * scale).toFixed(2)}"`}`
  return svg.replace(tag, tag.replace(/<svg\b/i, `<svg${attrs}`))
}

async function decode(data: AssetData): Promise<Entry> {
  let blob: Blob
  if (data.asset.mime === 'image/svg+xml') {
    const text = new TextDecoder().decode(base64ToBytes(data.dataBase64))
    blob = new Blob([ensureSvgDimensions(text)], { type: 'image/svg+xml' })
  } else {
    blob = new Blob([base64ToBytes(data.dataBase64)], { type: data.asset.mime })
  }
  const url = URL.createObjectURL(blob)
  const img = new Image()
  img.decoding = 'async'
  img.src = url
  await img.decode()
  return {
    source: img,
    width: img.naturalWidth || 512,
    height: img.naturalHeight || 512,
    fileName: data.asset.fileName,
    url,
  }
}

/** Registers freshly imported asset data so it doesn't need a round trip. */
export function primeAsset(data: AssetData): Promise<Entry> {
  const p = decode(data)
  cache.set(data.asset.id, p)
  return p
}

export function loadAsset(id: string): Promise<Entry> {
  let p = cache.get(id)
  if (!p) {
    p = api.readAsset(id).then(decode)
    cache.set(id, p)
    p.catch(() => cache.delete(id))
  }
  return p
}

/** Loads every image used by `layers`. Missing assets are skipped (the layer simply isn't drawn). */
export async function loadLayerImages(layers: WatermarkLayer[]): Promise<{ images: ImageSourceMap; missing: string[] }> {
  const images: ImageSourceMap = new Map()
  const missing: string[] = []
  await Promise.all(
    layers
      .filter((l) => l.kind === 'image')
      .map(async (l) => {
        try {
          const e = await loadAsset(l.assetId)
          images.set(l.assetId, { source: e.source, width: e.width, height: e.height })
        } catch {
          missing.push(l.name)
        }
      }),
  )
  return { images, missing }
}
