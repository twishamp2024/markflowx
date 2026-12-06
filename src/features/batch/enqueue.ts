// Turns (media × design × export settings) into queued jobs:
// plan output sizes on the backend → render overlays with the shared engine → enqueue.
import { prepareDesign, renderOverlayPng } from '@/features/watermark/engine/overlay'
import { api } from '@/services/api'
import { useQueueStore } from '@/stores/queueStore'
import type { AnimationSettings, ExportSettings } from '@/types/export'
import type { EnqueueRequest, Job } from '@/types/queue'
import type { WatermarkLayer } from '@/types/watermark'

export interface DesignSource {
  profileId: string | null
  profileName: string
  layers: WatermarkLayer[]
  animation: AnimationSettings
}

export async function enqueueExports(
  mediaIds: string[],
  design: DesignSource,
  settings: ExportSettings,
  onProgress?: (done: number, total: number) => void,
): Promise<Job[]> {
  if (!mediaIds.length) throw new Error('Select at least one video')
  if (!design.layers.some((l) => l.visible)) throw new Error('The watermark has no visible layers')

  const plans = await api.planExports(mediaIds, settings, design.profileName)
  const prepared = await prepareDesign(design.layers)

  // Videos sharing an output size share one overlay render.
  const overlays = new Map<string, string>()
  const requests: EnqueueRequest[] = []
  for (const [i, plan] of plans.entries()) {
    const key = `${plan.outWidth}x${plan.outHeight}`
    let png = overlays.get(key)
    if (!png) {
      png = await renderOverlayPng(prepared, plan.outWidth, plan.outHeight)
      overlays.set(key, png)
    }
    requests.push({
      mediaId: plan.mediaId,
      profileId: design.profileId,
      profileName: design.profileName,
      settings,
      animation: design.animation,
      overlayPng: png,
    })
    onProgress?.(i + 1, plans.length)
  }
  const jobs = await api.enqueueJobs(requests)
  useQueueStore.getState().upsert(jobs, true)
  return jobs
}
