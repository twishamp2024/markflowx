// Pure, resolution-independent layout math shared by preview, drag handling and export.
import type { Anchor, LayerPosition } from '@/types/watermark'

export interface Size {
  w: number
  h: number
}

/** A placed layer: centre, unrotated box size and rotation (all in frame pixels / degrees). */
export interface LayerBox {
  cx: number
  cy: number
  w: number
  h: number
  rotation: number
}

/** All relative sizes (font size, logo size, shadow) scale with the frame's shorter edge. */
export const refEdge = (frame: Size) => Math.min(frame.w, frame.h)

export const pctToPx = (pct: number, frame: Size) => (pct / 100) * refEdge(frame)

/** Axis-aligned bounding box of a w×h box rotated by `deg`. */
export function rotatedExtent(w: number, h: number, deg: number): Size {
  const r = (deg * Math.PI) / 180
  const c = Math.abs(Math.cos(r))
  const s = Math.abs(Math.sin(r))
  return { w: w * c + h * s, h: w * s + h * c }
}

const COLUMN: Record<Exclude<Anchor, 'custom'>, 0 | 1 | 2> = {
  'top-left': 0,
  'middle-left': 0,
  'bottom-left': 0,
  'top-center': 1,
  center: 1,
  'bottom-center': 1,
  'top-right': 2,
  'middle-right': 2,
  'bottom-right': 2,
}
const ROW: Record<Exclude<Anchor, 'custom'>, 0 | 1 | 2> = {
  'top-left': 0,
  'top-center': 0,
  'top-right': 0,
  'middle-left': 1,
  center: 1,
  'middle-right': 1,
  'bottom-left': 2,
  'bottom-center': 2,
  'bottom-right': 2,
}

export const PRESET_ANCHORS: Exclude<Anchor, 'custom'>[] = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
]

/** Computes the layer centre in frame pixels for a box of `size` rotated by `rotation`. */
export function placeLayer(pos: LayerPosition, size: Size, rotation: number, frame: Size): LayerBox {
  const ext = rotatedExtent(size.w, size.h, rotation)
  if (pos.anchor === 'custom') {
    // Keep the whole layer inside the frame: a position chosen on a landscape
    // preview must not push the layer off-screen on a portrait or narrower video.
    const fit = (c: number, extent: number, total: number) =>
      extent >= total ? total / 2 : Math.min(total - extent / 2, Math.max(extent / 2, c))
    return {
      cx: fit((pos.x / 100) * frame.w, ext.w, frame.w),
      cy: fit((pos.y / 100) * frame.h, ext.h, frame.h),
      w: size.w,
      h: size.h,
      rotation,
    }
  }
  const mx = (pos.marginX / 100) * frame.w
  const my = (pos.marginY / 100) * frame.h
  const col = COLUMN[pos.anchor]
  const row = ROW[pos.anchor]
  const cx = col === 0 ? mx + ext.w / 2 : col === 1 ? frame.w / 2 : frame.w - mx - ext.w / 2
  const cy = row === 0 ? my + ext.h / 2 : row === 1 ? frame.h / 2 : frame.h - my - ext.h / 2
  return { cx, cy, w: size.w, h: size.h, rotation }
}

/** Converts a centre point in pixels back to the custom-position percentages. */
export function centerToPercent(cx: number, cy: number, frame: Size): { x: number; y: number } {
  return { x: (cx / frame.w) * 100, y: (cy / frame.h) * 100 }
}

/** True if point (px, py) lies inside the rotated box. */
export function hitTest(box: LayerBox, px: number, py: number, tolerance = 0): boolean {
  const r = (-box.rotation * Math.PI) / 180
  const dx = px - box.cx
  const dy = py - box.cy
  const lx = dx * Math.cos(r) - dy * Math.sin(r)
  const ly = dx * Math.sin(r) + dy * Math.cos(r)
  return Math.abs(lx) <= box.w / 2 + tolerance && Math.abs(ly) <= box.h / 2 + tolerance
}

/** Corner points of a rotated box (for selection outlines). */
export function boxCorners(box: LayerBox): [number, number][] {
  const r = (box.rotation * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  const hw = box.w / 2
  const hh = box.h / 2
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ].map(([x, y]) => [box.cx + x * c - y * s, box.cy + x * s + y * c] as [number, number])
}

/** Keeps a custom-positioned box inside the safe area when possible. */
export function clampToSafeArea(box: LayerBox, pos: LayerPosition, frame: Size): { cx: number; cy: number } {
  const ext = rotatedExtent(box.w, box.h, box.rotation)
  const mx = (pos.marginX / 100) * frame.w
  const my = (pos.marginY / 100) * frame.h
  const minX = mx + ext.w / 2
  const maxX = frame.w - mx - ext.w / 2
  const minY = my + ext.h / 2
  const maxY = frame.h - my - ext.h / 2
  return {
    cx: minX <= maxX ? Math.min(maxX, Math.max(minX, box.cx)) : frame.w / 2,
    cy: minY <= maxY ? Math.min(maxY, Math.max(minY, box.cy)) : frame.h / 2,
  }
}
