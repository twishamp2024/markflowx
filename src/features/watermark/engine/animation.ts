// Watermark visibility over time. Mirrors the FFmpeg filters built in
// src-tauri/src/watermark/compose.rs (alpha fades + enable window).
import type { AnimationSettings } from '@/types/export'

export function overlayOpacityAt(t: number, a: AnimationSettings, duration: number): number {
  const start = Math.max(0, a.startSec)
  const end = Math.min(a.endSec ?? duration, Math.max(duration, start))
  const windowed = a.startSec > 0 || a.endSec !== null
  if (windowed && (t < start || t > end)) return 0
  if (a.kind !== 'fade') return 1
  let v = 1
  if (a.fadeInSec > 0) v = Math.min(v, Math.max(0, (t - start) / a.fadeInSec))
  if (a.fadeOutSec > 0) {
    const outStart = Math.max(start, end - a.fadeOutSec)
    if (t > outStart) v = Math.min(v, Math.max(0, 1 - (t - outStart) / a.fadeOutSec))
  }
  return Math.min(1, Math.max(0, v))
}
