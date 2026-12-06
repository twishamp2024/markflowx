// Preview playback state shared by the stage and the timeline.
import { create } from 'zustand'

interface PlayerState {
  currentTime: number
  duration: number
  playing: boolean
  muted: boolean
  /** The webview cannot decode this video; frames come from FFmpeg instead. */
  fallback: boolean
  set: (p: Partial<Omit<PlayerState, 'set'>>) => void
}

export const usePlayerStore = create<PlayerState>((set) => ({
  currentTime: 0,
  duration: 0,
  playing: false,
  muted: true,
  fallback: false,
  set: (p) => set(p),
}))

let video: HTMLVideoElement | null = null

export function registerVideo(el: HTMLVideoElement | null) {
  video = el
}

export const player = {
  play() {
    if (video && !usePlayerStore.getState().fallback) void video.play().catch(() => undefined)
  },
  pause() {
    video?.pause()
  },
  toggle() {
    if (!video || usePlayerStore.getState().fallback) return
    if (video.paused) player.play()
    else player.pause()
  },
  seek(t: number) {
    const { duration } = usePlayerStore.getState()
    const time = Math.max(0, Math.min(duration || 0, t))
    if (video && !usePlayerStore.getState().fallback) video.currentTime = time
    usePlayerStore.getState().set({ currentTime: time })
  },
  step(delta: number) {
    player.seek(usePlayerStore.getState().currentTime + delta)
  },
  setMuted(muted: boolean) {
    if (video) video.muted = muted
    usePlayerStore.getState().set({ muted })
  },
}
