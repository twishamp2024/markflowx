import { create } from 'zustand'
import { api } from '@/services/api'
import { onJobProgress, onJobRemoved, onJobUpdated } from '@/services/events'
import type { HistoryEntry, Job, JobProgress } from '@/types/queue'
import { notifyError, toast } from './appStore'

interface QueueState {
  jobs: Job[]
  progress: Record<string, JobProgress>
  history: HistoryEntry[]
  paused: boolean
  loaded: boolean
  load: () => Promise<void>
  loadHistory: () => Promise<void>
  subscribe: () => Promise<() => void>
  /** Merges jobs. With `onlyNew`, jobs already known (e.g. updated by an event that
   *  arrived before the command response) are left untouched. */
  upsert: (jobs: Job[], onlyNew?: boolean) => void
  cancel: (id: string) => Promise<void>
  cancelAll: () => Promise<void>
  retry: (id: string) => Promise<void>
  removeFinished: (id: string | null) => Promise<void>
  setPaused: (paused: boolean) => Promise<void>
}

export const useQueueStore = create<QueueState>((set, get) => ({
  jobs: [],
  progress: {},
  history: [],
  paused: false,
  loaded: false,
  load: async () => {
    try {
      const [jobs, settings] = await Promise.all([api.listJobs(), api.getSettings()])
      set({ jobs, paused: settings.queuePaused, loaded: true })
    } catch (e) {
      notifyError(e, 'Could not load the queue')
    }
  },
  loadHistory: async () => {
    try {
      set({ history: await api.listHistory(500) })
    } catch (e) {
      notifyError(e, 'Could not load export history')
    }
  },
  subscribe: async () => {
    const offs = await Promise.all([
      onJobUpdated((job) => {
        const prev = get().jobs.find((j) => j.id === job.id)
        get().upsert([job])
        if (prev && prev.status !== job.status) {
          const name = job.inputPath.split(/[\\/]/).pop()
          if (job.status === 'completed') {
            toast({ kind: 'success', title: 'Export finished', description: name })
            void get().loadHistory()
          } else if (job.status === 'failed') {
            toast({ kind: 'error', title: `Export failed: ${name}`, description: job.error ?? undefined })
          }
        }
      }),
      onJobProgress((p) => set((s) => ({ progress: { ...s.progress, [p.jobId]: p } }))),
      onJobRemoved((id) => set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) }))),
    ])
    return () => offs.forEach((off) => off())
  },
  upsert: (all, onlyNew = false) =>
    set((s) => {
      const map = new Map(s.jobs.map((j) => [j.id, j]))
      const incoming = onlyNew ? all.filter((j) => !map.has(j.id)) : all
      for (const j of incoming) map.set(j.id, j)
      const progress = { ...s.progress }
      for (const j of incoming) if (j.status !== 'running') delete progress[j.id]
      return { jobs: [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), progress }
    }),
  cancel: async (id) => {
    try {
      await api.cancelJob(id)
    } catch (e) {
      notifyError(e, 'Could not cancel job')
    }
  },
  cancelAll: async () => {
    try {
      await api.cancelAllJobs()
    } catch (e) {
      notifyError(e, 'Could not cancel jobs')
    }
  },
  retry: async (id) => {
    try {
      await api.retryJob(id)
    } catch (e) {
      notifyError(e, 'Could not retry job')
    }
  },
  removeFinished: async (id) => {
    try {
      await api.removeJobs(id)
      set((s) => ({ jobs: s.jobs.filter((j) => (id ? j.id !== id : !['completed', 'failed', 'cancelled'].includes(j.status))) }))
    } catch (e) {
      notifyError(e, 'Could not remove jobs')
    }
  },
  setPaused: async (paused) => {
    try {
      set({ paused: await api.setQueuePaused(paused) })
    } catch (e) {
      notifyError(e, 'Could not change queue state')
    }
  },
}))

/** Overall progress across the active batch (queued + running + finished-since-last-clear). */
export function overallProgress(jobs: Job[], progress: Record<string, JobProgress>) {
  const relevant = jobs.filter((j) => j.status !== 'cancelled')
  if (!relevant.length) return { value: 0, done: 0, total: 0, running: 0, failed: 0, queued: 0 }
  let sum = 0
  let done = 0
  let running = 0
  let failed = 0
  let queued = 0
  for (const j of relevant) {
    if (j.status === 'completed') {
      sum += 1
      done++
    } else if (j.status === 'running') {
      sum += progress[j.id]?.progress ?? j.progress
      running++
    } else if (j.status === 'failed') {
      sum += 1
      failed++
    } else queued++
  }
  return { value: sum / relevant.length, done, total: relevant.length, running, failed, queued }
}
