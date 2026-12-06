import { describe, expect, it } from 'vitest'
import type { LayerPosition } from '@/types/watermark'
import { boxCorners, centerToPercent, clampToSafeArea, hitTest, placeLayer, pctToPx, refEdge, rotatedExtent } from './layout'

const pos = (p: Partial<LayerPosition>): LayerPosition => ({ anchor: 'center', x: 50, y: 50, marginX: 0, marginY: 0, ...p })

describe('layout', () => {
  it('scales relative sizes with the shorter edge', () => {
    expect(refEdge({ w: 1920, h: 1080 })).toBe(1080)
    expect(refEdge({ w: 1080, h: 1920 })).toBe(1080)
    expect(pctToPx(10, { w: 3840, h: 2160 })).toBe(216)
  })

  it('places all nine presets against the safe-area margins', () => {
    const frame = { w: 1000, h: 500 }
    const size = { w: 100, h: 50 }
    const m = { marginX: 5, marginY: 10 } // 50px, 50px
    expect(placeLayer(pos({ anchor: 'top-left', ...m }), size, 0, frame)).toMatchObject({ cx: 100, cy: 75 })
    expect(placeLayer(pos({ anchor: 'top-center', ...m }), size, 0, frame)).toMatchObject({ cx: 500, cy: 75 })
    expect(placeLayer(pos({ anchor: 'top-right', ...m }), size, 0, frame)).toMatchObject({ cx: 900, cy: 75 })
    expect(placeLayer(pos({ anchor: 'middle-left', ...m }), size, 0, frame)).toMatchObject({ cx: 100, cy: 250 })
    expect(placeLayer(pos({ anchor: 'center', ...m }), size, 0, frame)).toMatchObject({ cx: 500, cy: 250 })
    expect(placeLayer(pos({ anchor: 'middle-right', ...m }), size, 0, frame)).toMatchObject({ cx: 900, cy: 250 })
    expect(placeLayer(pos({ anchor: 'bottom-left', ...m }), size, 0, frame)).toMatchObject({ cx: 100, cy: 425 })
    expect(placeLayer(pos({ anchor: 'bottom-center', ...m }), size, 0, frame)).toMatchObject({ cx: 500, cy: 425 })
    expect(placeLayer(pos({ anchor: 'bottom-right', ...m }), size, 0, frame)).toMatchObject({ cx: 900, cy: 425 })
  })

  it('keeps relative placement identical across resolutions', () => {
    const p = pos({ anchor: 'bottom-right', marginX: 3, marginY: 4 })
    const at = (w: number, h: number) => {
      const s = pctToPx(10, { w, h })
      const b = placeLayer(p, { w: s, h: s / 2 }, 0, { w, h })
      return { x: b.cx / w, y: b.cy / h }
    }
    const hd = at(1920, 1080)
    const uhd = at(3840, 2160)
    const sd = at(1280, 720)
    expect(uhd.x).toBeCloseTo(hd.x, 10)
    expect(uhd.y).toBeCloseTo(hd.y, 10)
    expect(sd.x).toBeCloseTo(hd.x, 10)
  })

  it('accounts for rotation when anchoring', () => {
    const ext = rotatedExtent(100, 20, 90)
    expect(ext.w).toBeCloseTo(20)
    expect(ext.h).toBeCloseTo(100)
    const b = placeLayer(pos({ anchor: 'top-left' }), { w: 100, h: 20 }, 90, { w: 1000, h: 1000 })
    expect(b.cx).toBeCloseTo(10)
    expect(b.cy).toBeCloseTo(50)
  })

  it('uses percentages for custom positions and round-trips them', () => {
    const frame = { w: 1920, h: 1080 }
    const b = placeLayer(pos({ anchor: 'custom', x: 25, y: 75 }), { w: 10, h: 10 }, 0, frame)
    expect(b.cx).toBe(480)
    expect(b.cy).toBe(810)
    expect(centerToPercent(b.cx, b.cy, frame)).toEqual({ x: 25, y: 75 })
  })

  it('keeps custom-positioned layers inside narrower frames', () => {
    // Text placed at x=10% would hang off the left edge of a portrait frame.
    const p = pos({ anchor: 'custom', x: 10, y: 20 })
    const b = placeLayer(p, { w: 400, h: 60 }, 0, { w: 1080, h: 1920 })
    expect(b.cx - b.w / 2).toBeGreaterThanOrEqual(0)
    expect(b.cx).toBe(200)
    expect(b.cy).toBe(384)
    // Larger than the frame: centred rather than pushed to one side.
    expect(placeLayer(p, { w: 2000, h: 60 }, 0, { w: 1080, h: 1920 }).cx).toBe(540)
  })

  it('hit-tests rotated boxes', () => {
    const box = { cx: 100, cy: 100, w: 100, h: 10, rotation: 90 }
    expect(hitTest(box, 100, 140)).toBe(true) // along the rotated long axis
    expect(hitTest(box, 140, 100)).toBe(false)
    expect(boxCorners(box)).toHaveLength(4)
  })

  it('clamps to the safe area', () => {
    const c = clampToSafeArea({ cx: 0, cy: 0, w: 100, h: 100, rotation: 0 }, pos({ marginX: 10, marginY: 10 }), { w: 1000, h: 1000 })
    expect(c).toEqual({ cx: 150, cy: 150 })
  })
})
