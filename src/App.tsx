import { Upload } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Toaster } from '@/components/common/Toaster'
import { Sidebar } from '@/components/layout/Sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { QueueView } from '@/features/batch/QueueView'
import { ProfilesView } from '@/features/branding/ProfilesView'
import { importDroppedPaths } from '@/features/media/importActions'
import { LibraryView } from '@/features/media/LibraryView'
import { autosaveSession, restoreSession } from '@/features/project/session'
import { SettingsView } from '@/features/settings/SettingsView'
import { StudioView } from '@/features/watermark/StudioView'
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts'
import { isTauri } from '@/services/api'
import { onFileDrop } from '@/services/events'
import { notifyError, useAppStore } from '@/stores/appStore'
import { useMediaStore } from '@/stores/mediaStore'
import { useProfileStore } from '@/stores/profileStore'
import { useQueueStore } from '@/stores/queueStore'
import { useStudioStore } from '@/stores/studioStore'

function useBootstrap() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!isTauri()) {
      setReady(true)
      return
    }
    let stopAutosave: (() => void) | undefined
    let stopQueue: (() => void) | undefined
    let stopDrop: (() => void) | undefined
    let disposed = false
    void (async () => {
      try {
        stopQueue = await useQueueStore.getState().subscribe()
        await Promise.all([
          useAppStore.getState().loadSystem(),
          useMediaStore.getState().load(),
          useProfileStore.getState().load(),
          useQueueStore.getState().load(),
        ])
        const mediaIds = new Set(useMediaStore.getState().items.map((m) => m.id))
        const restored = await restoreSession(mediaIds)
        if (!restored) useStudioStore.getState().newDesign()
        if (!useStudioStore.getState().mediaId && mediaIds.size) {
          useStudioStore.getState().setMedia(useMediaStore.getState().items[0].id)
        }
        stopAutosave = autosaveSession()
        stopDrop = await onFileDrop(
          (paths) => {
            useAppStore.getState().setView('library')
            void importDroppedPaths(paths)
          },
          (h) => window.dispatchEvent(new CustomEvent('markflowx:drag', { detail: h })),
        )
      } catch (e) {
        notifyError(e, 'MarkFlowX failed to start')
      } finally {
        if (!disposed) setReady(true)
      }
      // Encoder detection finishes in the background; refresh status shortly after start.
      setTimeout(() => void useAppStore.getState().loadSystem().catch(() => undefined), 6000)
    })()
    return () => {
      disposed = true
      stopAutosave?.()
      stopQueue?.()
      stopDrop?.()
    }
  }, [])
  return ready
}

function DropOverlay() {
  const [hover, setHover] = useState(false)
  useEffect(() => {
    const h = (e: Event) => setHover(Boolean((e as CustomEvent<boolean>).detail))
    window.addEventListener('markflowx:drag', h)
    return () => window.removeEventListener('markflowx:drag', h)
  }, [])
  if (!hover) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center bg-background/80">
      <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-accent px-16 py-12">
        <Upload className="h-10 w-10 text-accent" />
        <p className="text-sm font-medium">Drop videos or folders to import</p>
      </div>
    </div>
  )
}

export default function App() {
  const ready = useBootstrap()
  const view = useAppStore((s) => s.view)
  useKeyboardShortcuts()

  if (!isTauri()) {
    return (
      <div className="flex h-full items-center justify-center p-10 text-center text-sm text-muted">
        MarkFlowX is a desktop application. Run it with <code className="mx-1 text-accent">npm run app:dev</code>.
      </div>
    )
  }

  return (
    <TooltipProvider>
      <div className="flex h-full">
        <Sidebar />
        <main className="min-w-0 flex-1">
          {!ready ? (
            <div className="flex h-full items-center justify-center text-xs text-muted">Loading MarkFlowX…</div>
          ) : view === 'library' ? (
            <LibraryView />
          ) : view === 'studio' ? (
            <StudioView />
          ) : view === 'profiles' ? (
            <ProfilesView />
          ) : view === 'queue' ? (
            <QueueView />
          ) : (
            <SettingsView />
          )}
        </main>
      </div>
      <DropOverlay />
      <Toaster />
    </TooltipProvider>
  )
}
