import { describe, expect, it } from 'vitest'
import { LAYER_CONFIG_VERSION } from '@/types/watermark'
import { DEFAULT_TEXT_CONFIG } from './defaults'
import { normalizeLayer, normalizeLayers } from './normalize'

describe('normalizeLayer', () => {
  it('fills missing fields from defaults (forward compatibility)', () => {
    const l = normalizeLayer({ id: 'a', kind: 'text', name: 'T', visible: true, config: { text: 'Hello', fontSize: 7 } })
    expect(l?.kind).toBe('text')
    if (l?.kind !== 'text') return
    expect(l.config.text).toBe('Hello')
    expect(l.config.fontSize).toBe(7)
    expect(l.config.outline).toEqual(DEFAULT_TEXT_CONFIG.outline)
    expect(l.config.position.anchor).toBeDefined()
    expect(l.config.v).toBe(LAYER_CONFIG_VERSION)
  })

  it('rejects wrongly typed values and unknown layers', () => {
    const l = normalizeLayer({ kind: 'text', config: { fontSize: 'huge', opacity: null } })
    expect(l?.kind === 'text' && l.config.fontSize).toBe(DEFAULT_TEXT_CONFIG.fontSize)
    expect(normalizeLayer({ kind: 'video' })).toBeNull()
    expect(normalizeLayer({ kind: 'image' })).toBeNull() // image without asset
    expect(normalizeLayers('nope')).toEqual([])
  })
})
