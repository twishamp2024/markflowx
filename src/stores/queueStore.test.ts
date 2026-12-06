import { describe, expect, it } from 'vitest'
import type { Job } from '@/types/queue'
import { overallProgress, useQueueStore } from './queueStore'

const job = (id: string, status: Job['status'], progress = 0) => ({ id, status, progress }) as Job

describe('overallProgress', () => {
  it('combines finished and running jobs', () => {
    const o = overallProgress(
      [job('a', 'completed'), job('b', 'running', 0.5), job('c', 'queued'), job('d', 'cancelled')],
      { b: { jobId: 'b', progress: 0.5, outTimeSec: 1, fps: null, speed: null, etaSec: null } },
    )
    expect(o.total).toBe(3)
    expect(o.done).toBe(1)
    expect(o.value).toBeCloseTo(0.5)
  })

  it('is zero for an empty queue', () => {
    expect(overallProgress([], {}).value).toBe(0)
  })
})

describe('queue store upsert', () => {
  it('does not let a late enqueue response overwrite newer event state', () => {
    const stamp = (j: Job) => ({ ...j, createdAt: '2026-01-01' })
    useQueueStore.setState({ jobs: [], progress: {} })
    // The "running" event arrives before the enqueue command returns.
    useQueueStore.getState().upsert([stamp(job('a', 'running', 0.8))])
    useQueueStore.getState().upsert([stamp(job('a', 'queued')), stamp(job('b', 'queued'))], true)
    const byId = Object.fromEntries(useQueueStore.getState().jobs.map((j) => [j.id, j.status]))
    expect(byId).toEqual({ a: 'running', b: 'queued' })
  })
})
