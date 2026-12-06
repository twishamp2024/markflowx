// The single watermark renderer used by BOTH the live preview and export.
//
// Each layer is rasterised into its own offscreen bitmap (text, outline,
// background or image), then composited onto the frame with rotation, opacity
// and drop shadow. Export renders the same layers at the output resolution and
// hands the transparent PNG to FFmpeg, so what you see is what you get.
import type { ImageLayer, TextLayer, TextLayerConfig, WatermarkLayer } from '@/types/watermark'
import { pctToPx, placeLayer, refEdge, type LayerBox, type Size } from './layout'

/** Minimal 2D context surface used by the engine (satisfied by browsers and @napi-rs/canvas). */
export type Ctx2D = CanvasRenderingContext2D

export interface CanvasLike {
  width: number
  height: number
  getContext(type: '2d'): Ctx2D | null
}

export type CanvasFactory = (w: number, h: number) => CanvasLike

/** Image sources for image layers, keyed by asset id. */
export type ImageSourceMap = Map<string, { source: CanvasImageSource; width: number; height: number }>

export interface RenderedLayer {
  id: string
  box: LayerBox
}

export const browserCanvasFactory: CanvasFactory = (w, h) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c as unknown as CanvasLike
}

export function fontString(c: Pick<TextLayerConfig, 'italic' | 'fontWeight' | 'fontFamily'>, px: number): string {
  const family = c.fontFamily.includes(' ') || /\d/.test(c.fontFamily) ? `"${c.fontFamily}"` : c.fontFamily
  return `${c.italic ? 'italic ' : ''}${c.fontWeight} ${px.toFixed(2)}px ${family}, sans-serif`
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex.trim())
  if (!m) return `rgba(0,0,0,${alpha})`
  let h = m[1]
  if (h.length === 3) h = h.split('').map((x) => x + x).join('')
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
  return `rgba(${r},${g},${b},${(a * alpha).toFixed(4)})`
}

const supportsLetterSpacing = (ctx: Ctx2D) => 'letterSpacing' in ctx

/** Width of a line including letter spacing (between characters only). */
function measureLine(ctx: Ctx2D, line: string, spacingPx: number, native: boolean): number {
  if (native) {
    // Native letterSpacing adds spacing after every character, including the last.
    const w = ctx.measureText(line).width
    return line.length > 0 ? w - spacingPx : w
  }
  return ctx.measureText(line).width + Math.max(0, [...line].length - 1) * spacingPx
}

function drawLine(
  ctx: Ctx2D,
  line: string,
  x: number,
  y: number,
  spacingPx: number,
  native: boolean,
  mode: 'fill' | 'stroke',
) {
  if (native || spacingPx === 0) {
    if (mode === 'fill') ctx.fillText(line, x, y)
    else ctx.strokeText(line, x, y)
    return
  }
  let cx = x
  for (const ch of line) {
    if (mode === 'fill') ctx.fillText(ch, cx, y)
    else ctx.strokeText(ch, cx, y)
    cx += ctx.measureText(ch).width + spacingPx
  }
}

function roundRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

/** Rasterises a text layer (unrotated, at frame scale). */
export function renderTextBitmap(layer: TextLayer, frame: Size, factory: CanvasFactory): CanvasLike | null {
  const c = layer.config
  const text = (c.uppercase ? c.text.toUpperCase() : c.text).replace(/\r\n/g, '\n')
  if (!text.trim()) return null
  const fontPx = Math.max(1, pctToPx(c.fontSize, frame))
  const spacingPx = c.letterSpacing * fontPx
  const lines = text.split('\n')
  const lineH = fontPx * c.lineHeight
  const outlinePx = c.outline.enabled ? Math.max(0, c.outline.width * fontPx) : 0
  const padX = c.background.enabled ? c.background.paddingX * fontPx : 0
  const padY = c.background.enabled ? c.background.paddingY * fontPx : 0

  // Measure with a scratch context.
  const scratch = factory(1, 1).getContext('2d')
  if (!scratch) return null
  scratch.font = fontString(c, fontPx)
  const native = supportsLetterSpacing(scratch)
  if (native) (scratch as Ctx2D & { letterSpacing: string }).letterSpacing = `${spacingPx}px`
  const widths = lines.map((l) => measureLine(scratch, l, spacingPx, native))
  const textW = Math.max(1, ...widths)
  const textH = lineH * lines.length

  const w = Math.ceil(textW + padX * 2 + outlinePx * 2)
  const h = Math.ceil(textH + padY * 2 + outlinePx * 2)
  const canvas = factory(w, h)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  if (c.background.enabled) {
    ctx.fillStyle = hexToRgba(c.background.color, c.background.opacity)
    roundRect(ctx, 0, 0, w, h, c.background.radius * fontPx)
    ctx.fill()
  }

  ctx.font = fontString(c, fontPx)
  if (native) (ctx as Ctx2D & { letterSpacing: string }).letterSpacing = `${spacingPx}px`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  const contentX = padX + outlinePx
  const contentY = padY + outlinePx

  lines.forEach((line, i) => {
    const lw = widths[i]
    const x = c.align === 'left' ? contentX : c.align === 'right' ? contentX + textW - lw : contentX + (textW - lw) / 2
    const y = contentY + lineH * i + lineH / 2
    if (outlinePx > 0) {
      ctx.strokeStyle = c.outline.color
      ctx.lineWidth = outlinePx * 2
      ctx.lineJoin = 'round'
      ctx.miterLimit = 2
      drawLine(ctx, line, x, y, spacingPx, native, 'stroke')
    }
    ctx.fillStyle = c.color
    drawLine(ctx, line, x, y, spacingPx, native, 'fill')
  })
  return canvas
}

/** Box size of an image layer in frame pixels. */
export function imageLayerSize(layer: ImageLayer, frame: Size, natural: { width: number; height: number }): Size {
  const w = Math.max(1, pctToPx(layer.config.size, frame))
  const aspect = natural.width > 0 ? natural.height / natural.width : 1
  return { w, h: Math.max(1, w * aspect) }
}

/** Draws all visible layers onto `ctx` (bottom layer first) and returns their boxes. */
export function renderOverlay(
  ctx: Ctx2D,
  frame: Size,
  layers: WatermarkLayer[],
  images: ImageSourceMap,
  factory: CanvasFactory,
): RenderedLayer[] {
  const placed: RenderedLayer[] = []
  const ref = refEdge(frame)
  for (const layer of layers) {
    if (!layer.visible) continue
    const cfg = layer.config
    let bitmap: { draw: (x: number, y: number, w: number, h: number) => void; w: number; h: number } | null = null

    if (layer.kind === 'text') {
      const canvas = renderTextBitmap(layer, frame, factory)
      if (canvas) {
        bitmap = {
          w: canvas.width,
          h: canvas.height,
          draw: (x, y, w, h) => ctx.drawImage(canvas as unknown as CanvasImageSource, x, y, w, h),
        }
      }
    } else {
      const img = images.get(layer.assetId)
      if (img) {
        const size = imageLayerSize(layer, frame, img)
        bitmap = { w: size.w, h: size.h, draw: (x, y, w, h) => ctx.drawImage(img.source, x, y, w, h) }
      }
    }
    if (!bitmap) continue

    const box = placeLayer(cfg.position, { w: bitmap.w, h: bitmap.h }, cfg.rotation, frame)
    ctx.save()
    ctx.translate(box.cx, box.cy)
    ctx.rotate((cfg.rotation * Math.PI) / 180)
    ctx.globalAlpha = Math.min(1, Math.max(0, cfg.opacity))
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    if (cfg.shadow.enabled) {
      ctx.shadowColor = hexToRgba(cfg.shadow.color, cfg.shadow.opacity)
      ctx.shadowBlur = (cfg.shadow.blur / 100) * ref
      ctx.shadowOffsetX = (cfg.shadow.offsetX / 100) * ref
      ctx.shadowOffsetY = (cfg.shadow.offsetY / 100) * ref
    }
    bitmap.draw(-bitmap.w / 2, -bitmap.h / 2, bitmap.w, bitmap.h)
    ctx.restore()
    placed.push({ id: layer.id, box })
  }
  return placed
}
