// Typed backend event subscriptions (names match src-tauri/src/lib.rs).
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import type { Job, JobProgress } from '@/types/queue'

export const onJobUpdated = (cb: (job: Job) => void): Promise<UnlistenFn> =>
  listen<Job>('queue:job-updated', (e) => cb(e.payload))

export const onJobProgress = (cb: (p: JobProgress) => void): Promise<UnlistenFn> =>
  listen<JobProgress>('queue:progress', (e) => cb(e.payload))

export const onJobRemoved = (cb: (id: string) => void): Promise<UnlistenFn> =>
  listen<string>('queue:job-removed', (e) => cb(e.payload))

/** Files dragged from the OS onto the window. */
export const onFileDrop = (cb: (paths: string[]) => void, onHover?: (hovering: boolean) => void): Promise<UnlistenFn> =>
  getCurrentWebview().onDragDropEvent((event) => {
    const p = event.payload
    if (p.type === 'enter' || p.type === 'over') onHover?.(true)
    else if (p.type === 'leave') onHover?.(false)
    else if (p.type === 'drop') {
      onHover?.(false)
      cb(p.paths)
    }
  })
