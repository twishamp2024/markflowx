// Renders real pixels with @napi-rs/canvas (Skia) to verify text rendering,
// transparent logo compositing and placement at multiple resolutions.
import { createCanvas } from '@napi-rs/canvas'
import { describe, expect, it } from 'vitest'
import type { WatermarkLayer } from '@/types/watermark'
import { createImageLayer, createTextLayer } from './defaults'
import { renderOverlay, type CanvasFactory, type Ctx2D, type ImageSourceMap } from './render'

const factory: CanvasFactory = (w, h) => createCanvas(w, h) as unknown as ReturnType<CanvasFactory>

function render(w: number, h: number, layers: WatermarkLayer[], images: ImageSourceMap = new Map()) {
  const canvas = createCanvas(w, h)
  const ctx = canvas.getContext('2d') as unknown as Ctx2D
  const placed = renderOverlay(ctx, { w, h }, layers, images, factory)
  const data = ctx.getImageData(0, 0, w, h).data
  const alphaAt = (x: number, y: number) => data[(Math.round(y) * w + Math.round(x)) * 4 + 3]
  const rgbaAt = (x: number, y: number) => {
    const i = (Math.round(y) * w + Math.round(x)) * 4
    return [data[i], data[i + 1], data[i + 2], data[i + 3]]
  }
  let opaque = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] > 0) opaque++
  return { placed, alphaAt, rgbaAt, opaque }
}

/** A 40×20 logo: left half opaque red, right half fully transparent. */
function halfTransparentLogo(): ImageSourceMap {
  const c = createCanvas(40, 20)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#ff0000'
  ctx.fillRect(0, 0, 20, 20)
  return new Map([['logo', { source: c as unknown as CanvasImageSource, width: 40, height: 20 }]])
}

describe('renderOverlay', () => {
  it('renders text pixels inside the placed box and nothing elsewhere', () => {
    const layer = createTextLayer({ text: 'MARKFLOWX', fontFamily: 'sans-serif', fontSize: 10, opacity: 1, shadow: { ...createTextLayer().config.shadow, enabled: false } })
    const { placed, opaque, alphaAt } = render(640, 360, [layer])
    expect(placed).toHaveLength(1)
    const b = placed[0].box
    expect(opaque).toBeGreaterThan(200)
    // Bottom-right preset: box sits inside the frame.
    expect(b.cx + b.w / 2).toBeLessThanOrEqual(640)
    expect(b.cy + b.h / 2).toBeLessThanOrEqual(360)
    // Top-left corner of the frame stays transparent.
    expect(alphaAt(5, 5)).toBe(0)
  })

  it('draws an opaque background box behind text', () => {
    const base = createTextLayer()
    const layer = createTextLayer({
      text: 'Hi',
      fontFamily: 'sans-serif',
      opacity: 1,
      shadow: { ...base.config.shadow, enabled: false },
      background: { ...base.config.background, enabled: true, color: '#0000FF', opacity: 1, radius: 0 },
      position: { ...base.config.position, anchor: 'top-left', marginX: 0, marginY: 0 },
    })
    const { rgbaAt } = render(400, 200, [layer])
    expect(rgbaAt(1, 1)).toEqual([0, 0, 255, 255])
  })

  it('preserves logo transparency when compositing', () => {
    const layer = createImageLayer('logo', 'Logo', {
      size: 40,
      opacity: 1,
      position: { anchor: 'center', x: 50, y: 50, marginX: 0, marginY: 0 },
    })
    const { placed, rgbaAt, alphaAt } = render(200, 100, [layer], halfTransparentLogo())
    const b = placed[0].box
    expect(b.w).toBeCloseTo(40) // 40% of the 100px shorter edge
    expect(b.h).toBeCloseTo(20)
    expect(rgbaAt(b.cx - b.w / 4, b.cy)).toEqual([255, 0, 0, 255]) // opaque half
    expect(alphaAt(b.cx + b.w / 4, b.cy)).toBe(0) // transparent half stays transparent
  })

  it('applies layer opacity', () => {
    const layer = createImageLayer('logo', 'Logo', { size: 40, opacity: 0.5, position: { anchor: 'center', x: 50, y: 50, marginX: 0, marginY: 0 } })
    const { placed, alphaAt } = render(200, 100, [layer], halfTransparentLogo())
    const b = placed[0].box
    expect(alphaAt(b.cx - b.w / 4, b.cy)).toBeGreaterThan(115)
    expect(alphaAt(b.cx - b.w / 4, b.cy)).toBeLessThan(140)
  })

  it('places layers at the same relative position across resolutions', () => {
    const layer = createImageLayer('logo', 'Logo', { size: 15, position: { anchor: 'top-right', x: 0, y: 0, marginX: 4, marginY: 6 } })
    const rel = (w: number, h: number) => {
      const b = render(w, h, [layer], halfTransparentLogo()).placed[0].box
      return [b.cx / w, b.cy / h, b.w / Math.min(w, h)]
    }
    const a = rel(640, 360)
    const b = rel(1280, 720)
    const c = rel(1920, 1080)
    for (let i = 0; i < 3; i++) {
      expect(b[i]).toBeCloseTo(a[i], 6)
      expect(c[i]).toBeCloseTo(a[i], 6)
    }
  })

  it('skips hidden layers and images that are not loaded', () => {
    const hidden = { ...createTextLayer({ text: 'x' }), visible: false }
    const missing = createImageLayer('nope')
    expect(render(100, 100, [hidden, missing]).placed).toHaveLength(0)
  })
})
