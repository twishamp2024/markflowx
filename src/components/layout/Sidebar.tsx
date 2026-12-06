import { Film, Layers, ListVideo, Palette, Settings } from 'lucide-react'
import type { ReactNode } from 'react'
import { Tooltip } from '@/components/ui/tooltip'
import { cn, modKey } from '@/lib/utils'
import { useAppStore, type View } from '@/stores/appStore'
import { useQueueStore } from '@/stores/queueStore'

const NAV: { view: View; label: string; icon: ReactNode; key: string }[] = [
  { view: 'library', label: 'Library', icon: <Film />, key: '1' },
  { view: 'studio', label: 'Studio', icon: <Layers />, key: '2' },
  { view: 'profiles', label: 'Profiles', icon: <Palette />, key: '3' },
  { view: 'queue', label: 'Queue', icon: <ListVideo />, key: '4' },
  { view: 'settings', label: 'Settings', icon: <Settings />, key: '5' },
]

export function Sidebar() {
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const system = useAppStore((s) => s.system)
  const active = useQueueStore((s) => s.jobs.filter((j) => j.status === 'running' || j.status === 'queued').length)

  return (
    <nav className="flex w-[76px] shrink-0 flex-col items-center border-r border-border bg-surface/60 py-3" aria-label="Main">
      <div className="mb-4 flex flex-col items-center gap-1">
        <img src="/favicon.svg" alt="" className="h-9 w-9" />
        <span className="text-[10px] font-semibold tracking-wide text-muted">MarkFlowX</span>
      </div>
      <div className="flex flex-1 flex-col gap-1">
        {NAV.map((n) => (
          <Tooltip key={n.view} side="right" content={`${n.label} (${modKey}+${n.key})`}>
            <button
              type="button"
              onClick={() => setView(n.view)}
              aria-current={view === n.view ? 'page' : undefined}
              className={cn(
                'relative flex w-[60px] flex-col items-center gap-1 rounded-lg py-2 text-[10.5px] font-medium transition-colors [&_svg]:size-[18px]',
                view === n.view ? 'bg-primary/20 text-foreground [&_svg]:text-accent' : 'text-muted hover:bg-surface-2 hover:text-foreground',
              )}
            >
              {n.icon}
              {n.label}
              {n.view === 'queue' && active > 0 ? (
                <span className="absolute right-1.5 top-1 min-w-4 rounded-full bg-primary px-1 text-center text-[9px] font-bold leading-4 text-white">
                  {active}
                </span>
              ) : null}
            </button>
          </Tooltip>
        ))}
      </div>
      <Tooltip
        side="right"
        content={system?.ffmpeg ? `FFmpeg ready (${system.ffmpeg.source})` : system?.ffmpegError ?? 'Checking FFmpeg…'}
      >
        <div className="flex flex-col items-center gap-1 text-[10px] text-subtle">
          <span
            className={cn('h-2 w-2 rounded-full', system?.ffmpeg ? 'bg-success' : system ? 'bg-danger' : 'bg-warning')}
            aria-label={system?.ffmpeg ? 'FFmpeg ready' : 'FFmpeg unavailable'}
          />
          v{system?.appVersion ?? '…'}
        </div>
      </Tooltip>
    </nav>
  )
}
