import { describe, expect, it } from 'vitest'
import { migrateSession } from './session'

describe('project session migration', () => {
  it('accepts v1 sessions and fills defaults', () => {
    const s = migrateSession({ schemaVersion: 1, mediaId: 'm', layers: [{ kind: 'text', config: { text: 'A' } }], exportSettings: { quality: 50 } })
    expect(s?.mediaId).toBe('m')
    expect(s?.layers).toHaveLength(1)
    expect(s?.exportSettings.quality).toBe(50)
    expect(s?.exportSettings.container).toBe('mp4')
    expect(s?.profileName).toBe('Untitled profile')
  })

  it('ignores empty, malformed and future sessions', () => {
    expect(migrateSession({})).toBeNull()
    expect(migrateSession(null)).toBeNull()
    expect(migrateSession({ schemaVersion: 99 })).toBeNull()
  })
})
