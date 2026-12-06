import { ask } from '@tauri-apps/plugin-dialog'
import {
  AlertTriangle,
  CheckCircle2,
  CircleSlash,
  Clock,
  ExternalLink,
  FolderOpen,
  History,
  ListPlus,
  ListVideo,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { EmptyState } from '@/components/common/fields'
import { ViewHeader } from '@/components/layout/ViewHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip } from '@/components/ui/tooltip'
import { cn, fileNameOf, formatBytes, formatDate, formatDuration } from '@/lib/utils'
import { api } from '@/services/api'
import { notifyError } from '@/stores/appStore'
import { overallProgress, useQueueStore } from '@/stores/queueStore'
import type { Job, JobProgress } from '@/types/queue'
import { AddToQueueDialog } from './AddToQueueDialog'

const STATUS: Record<Job['status'], { label: string; variant: 'muted' | 'default' | 'success' | 'danger' | 'warning'; icon: React.ReactNode }> = {
  queued: { label: 'Queued', variant: 'muted', icon: <Clock className="h-3 w-3" /> },
  running: { label: 'Encoding', variant: 'default', icon: <Loader2 className="h-3 w-3 animate-spin" /> },
  completed: { label: 'Done', variant: 'success', icon: <CheckCircle2 className="h-3 w-3" /> },
  failed: { label: 'Failed', variant: 'danger', icon: <AlertTriangle className="h-3 w-3" /> },
  cancelled: { label: 'Cancelled', variant: 'warning', icon: <CircleSlash className="h-3 w-3" /> },
}

async function reveal(path: string) {
  try {
    await api.revealInFolder(path)
  } catch (e) {
    notifyError(e, 'Could not open folder')
  }
}

function JobRow({ job, progress }: { job: Job; progress?: JobProgress }) {
  const { cancel, retry, removeFinished } = useQueueStore()
  const st = STATUS[job.status]
  const pct = job.status === 'completed' ? 100 : (progress?.progress ?? job.progress) * 100
  const finished = job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled'
  return (
    <div className="flex items-center gap-4 border-b border-border px-5 py-3 last:border-0">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-[13px] font-medium" title={job.inputPath}>
            {fileNameOf(job.inputPath)}
          </p>
          <Badge variant={st.variant}>
            {st.icon}
            {st.label}
          </Badge>
          {job.attempts > 1 ? <Badge variant="muted">attempt {job.attempts}</Badge> : null}
        </div>
        <p className="mt-0.5 truncate text-[11.5px] text-subtle" title={job.outputPath}>
          → {fileNameOf(job.outputPath)} · {job.outWidth}×{job.outHeight} · {job.settings.container.toUpperCase()} · {job.profileName}
          {job.encoder ? ` · ${job.encoder}` : ''}
        </p>
        {job.status === 'running' || job.status === 'queued' ? (
          <div className="mt-2 flex items-center gap-3">
            <Progress value={pct} className="h-1" />
            <span className="w-40 shrink-0 text-right font-mono text-[11px] text-muted">
              {job.status === 'running'
                ? `${pct.toFixed(0)}%${progress?.speed ? ` · ${progress.speed.toFixed(2)}×` : ''}${
                    progress?.etaSec != null ? ` · ${formatDuration(progress.etaSec)} left` : ''
                  }`
                : 'Waiting'}
            </span>
          </div>
        ) : null}
        {job.status === 'failed' && job.error ? (
          <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap rounded bg-danger/10 px-2 py-1 font-mono text-[11px] text-danger select-text">
            {job.error}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {job.status === 'completed' ? (
          <>
            <Tooltip content="Open video">
              <Button variant="ghost" size="icon-sm" onClick={() => api.openFile(job.outputPath).catch((e) => notifyError(e))} aria-label="Open video">
                <ExternalLink />
              </Button>
            </Tooltip>
            <Tooltip content="Show in folder">
              <Button variant="ghost" size="icon-sm" onClick={() => reveal(job.outputPath)} aria-label="Show in folder">
                <FolderOpen />
              </Button>
            </Tooltip>
          </>
        ) : null}
        {job.status === 'failed' || job.status === 'cancelled' ? (
          <Tooltip content="Retry">
            <Button variant="ghost" size="icon-sm" onClick={() => retry(job.id)} aria-label="Retry">
              <RotateCcw />
            </Button>
          </Tooltip>
        ) : null}
        {!finished ? (
          <Tooltip content="Cancel">
            <Button variant="ghost" size="icon-sm" onClick={() => cancel(job.id)} aria-label="Cancel job">
              <X />
            </Button>
          </Tooltip>
        ) : (
          <Tooltip content="Remove from list">
            <Button variant="ghost" size="icon-sm" onClick={() => removeFinished(job.id)} aria-label="Remove from list">
              <Trash2 />
            </Button>
          </Tooltip>
        )}
      </div>
    </div>
  )
}

function HistoryTab() {
  const { history, loadHistory } = useQueueStore()
  useEffect(() => {
    void loadHistory()
  }, [loadHistory])
  if (!history.length) {
    return <EmptyState icon={<History />} title="No exports yet" description="Completed exports are recorded here." />
  }
  return (
    <table className="w-full text-left text-[12.5px]">
      <thead className="sticky top-0 bg-surface text-[11px] uppercase tracking-wider text-subtle">
        <tr>
          <th className="px-5 py-2 font-medium">Output</th>
          <th className="px-3 py-2 font-medium">Profile</th>
          <th className="px-3 py-2 font-medium">Size</th>
          <th className="px-3 py-2 font-medium">Encoder</th>
          <th className="px-3 py-2 font-medium">Time</th>
          <th className="px-3 py-2 font-medium">Finished</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {history.map((h) => (
          <tr key={h.id} className="border-t border-border hover:bg-surface-2/50">
            <td className="max-w-80 truncate px-5 py-2" title={h.outputPath}>
              {fileNameOf(h.outputPath)}
              <span className="ml-2 text-subtle">
                {h.outWidth}×{h.outHeight}
              </span>
            </td>
            <td className="px-3 py-2 text-muted">{h.profileName}</td>
            <td className="px-3 py-2 text-muted">{formatBytes(h.outputSize)}</td>
            <td className="px-3 py-2 font-mono text-[11px] text-muted">{h.encoder}</td>
            <td className="px-3 py-2 text-muted">{formatDuration(h.elapsedMs / 1000)}</td>
            <td className="px-3 py-2 text-muted">{formatDate(h.finishedAt)}</td>
            <td className="px-3 py-2 text-right">
              <Button variant="ghost" size="icon-sm" onClick={() => reveal(h.outputPath)} aria-label="Show in folder">
                <FolderOpen />
              </Button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function QueueView() {
  const { jobs, progress, paused, setPaused, cancelAll, removeFinished } = useQueueStore()
  const [addOpen, setAddOpen] = useState(false)
  const [tab, setTab] = useState('queue')
  const o = overallProgress(jobs, progress)
  const active = o.running + o.queued
  const finishedCount = jobs.filter((j) => j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled').length

  return (
    <div className="flex h-full flex-col">
      <ViewHeader title="Processing Queue" subtitle={active ? `${o.running} encoding · ${o.queued} waiting` : 'Idle'}>
        <Button variant="secondary" size="sm" onClick={() => setPaused(!paused)}>
          {paused ? <Play /> : <Pause />} {paused ? 'Resume queue' : 'Pause queue'}
        </Button>
        {active ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              if (await ask(`Cancel ${active} job(s)?`, { title: 'Cancel all', kind: 'warning' })) await cancelAll()
            }}
          >
            <Square /> Cancel all
          </Button>
        ) : null}
        <Button size="sm" onClick={() => setAddOpen(true)}>
          <ListPlus /> Add videos
        </Button>
      </ViewHeader>

      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-4 border-b border-border px-5 py-2.5">
          <TabsList>
            <TabsTrigger value="queue">
              <ListVideo /> Queue
            </TabsTrigger>
            <TabsTrigger value="history">
              <History /> History
            </TabsTrigger>
          </TabsList>
          {tab === 'queue' && o.total > 0 ? (
            <div className="flex flex-1 items-center gap-3">
              <Progress value={o.value * 100} className="h-2" indicatorClassName={cn(o.failed && 'bg-warning')} />
              <span className="shrink-0 text-xs text-muted">
                {o.done}/{o.total} done{o.failed ? ` · ${o.failed} failed` : ''} · {(o.value * 100).toFixed(0)}%
              </span>
            </div>
          ) : (
            <div className="flex-1" />
          )}
          {tab === 'queue' && finishedCount ? (
            <Button variant="ghost" size="sm" onClick={() => removeFinished(null)}>
              Clear finished
            </Button>
          ) : null}
          {tab === 'history' ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                if (await ask('Clear the export history? Exported files are not deleted.', { title: 'Clear history' })) {
                  await api.clearHistory()
                  await useQueueStore.getState().loadHistory()
                }
              }}
            >
              Clear history
            </Button>
          ) : null}
        </div>
        {paused && tab === 'queue' ? (
          <div className="flex items-center gap-2 border-b border-warning/30 bg-warning/10 px-5 py-2 text-xs text-warning">
            <Pause className="h-3.5 w-3.5" /> The queue is paused. Running jobs finish; new jobs wait until you resume.
          </div>
        ) : null}
        <TabsContent value="queue" className="min-h-0 flex-1 overflow-y-auto">
          {jobs.length === 0 ? (
            <EmptyState
              icon={<ListVideo />}
              title="The queue is empty"
              description="Add videos with a brand profile to process them in the background. The queue is saved and resumes after a restart."
            >
              <Button onClick={() => setAddOpen(true)}>
                <ListPlus /> Add videos
              </Button>
            </EmptyState>
          ) : (
            jobs.map((j) => <JobRow key={j.id} job={j} progress={progress[j.id]} />)
          )}
        </TabsContent>
        <TabsContent value="history" className="min-h-0 flex-1 overflow-y-auto">
          <HistoryTab />
        </TabsContent>
      </Tabs>
      <AddToQueueDialog open={addOpen} onOpenChange={setAddOpen} />
    </div>
  )
}
