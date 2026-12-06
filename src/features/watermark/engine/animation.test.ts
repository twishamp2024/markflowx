import { describe, expect, it } from 'vitest'
import { DEFAULT_ANIMATION } from '@/types/export'
import { overlayOpacityAt } from './animation'

describe('overlayOpacityAt', () => {
  it('is always visible without animation', () => {
    expect(overlayOpacityAt(0, DEFAULT_ANIMATION, 10)).toBe(1)
    expect(overlayOpacityAt(9.9, DEFAULT_ANIMATION, 10)).toBe(1)
  })

  it('fades in and out like the FFmpeg fade filters', () => {
    const a = { ...DEFAULT_ANIMATION, kind: 'fade' as const, fadeInSec: 1, fadeOutSec: 2 }
    expect(overlayOpacityAt(0, a, 10)).toBe(0)
    expect(overlayOpacityAt(0.5, a, 10)).toBeCloseTo(0.5)
    expect(overlayOpacityAt(5, a, 10)).toBe(1)
    expect(overlayOpacityAt(9, a, 10)).toBeCloseTo(0.5)
    expect(overlayOpacityAt(10, a, 10)).toBe(0)
  })

  it('respects the visibility window', () => {
    const a = { ...DEFAULT_ANIMATION, startSec: 2, endSec: 5 }
    expect(overlayOpacityAt(1, a, 10)).toBe(0)
    expect(overlayOpacityAt(3, a, 10)).toBe(1)
    expect(overlayOpacityAt(6, a, 10)).toBe(0)
  })
})
