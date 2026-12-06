import { Pause, Play, SkipBack, Volume2, VolumeX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { Tooltip } from '@/components/ui/tooltip'
import { formatDuration } from '@/lib/utils'
import { useStudioStore } from '@/stores/studioStore'
import { player, usePlayerStore } from './player'

export function Timeline({ disabled }: { disabled: boolean }) {
  const { currentTime, duration, playing, muted, fallback } = usePlayerStore()
  const animation = useStudioStore((s) => s.animation)
  const d = duration || 0
  const start = animation.startSec
  const end = animation.endSec ?? d
  const windowed = d > 0 && (animation.startSec > 0 || animation.endSec !== null)

  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-t border-border bg-surface/60 px-4">
      <Tooltip content="Back to start (Home)">
        <Button variant="ghost" size="icon-sm" onClick={() => player.seek(0)} disabled={disabled} aria-label="Back to start">
          <SkipBack />
        </Button>
      </Tooltip>
      <Tooltip content={fallback ? 'Playback unavailable for this codec — scrub to preview frames' : 'Play / pause (Space)'}>
        <span>
          <Button variant="secondary" size="icon-sm" onClick={() => player.toggle()} disabled={disabled || fallback} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause /> : <Play />}
          </Button>
        </span>
      </Tooltip>
      <span className="w-24 shrink-0 font-mono text-[11px] tabular-nums text-muted">
        {formatDuration(currentTime)} / {formatDuration(d)}
      </span>
      <div className="relative flex-1">
        {windowed ? (
          <div
            className="pointer-events-none absolute top-1/2 h-2.5 -translate-y-1/2 rounded-sm bg-accent/25"
            style={{ left: `${(start / d) * 100}%`, width: `${(Math.max(0, Math.min(end, d) - start) / d) * 100}%` }}
            title="Watermark visible"
          />
        ) : null}
        <Slider
          value={[Math.min(currentTime, d)]}
          min={0}
          max={d || 1}
          step={0.01}
          disabled={disabled}
          onValueChange={([v]) => player.seek(v)}
          aria-label="Seek"
        />
      </div>
      <Tooltip content={muted ? 'Unmute (M)' : 'Mute (M)'}>
        <Button variant="ghost" size="icon-sm" onClick={() => player.setMuted(!muted)} disabled={disabled || fallback} aria-label={muted ? 'Unmute' : 'Mute'}>
          {muted ? <VolumeX /> : <Volume2 />}
        </Button>
      </Tooltip>
    </div>
  )
}
