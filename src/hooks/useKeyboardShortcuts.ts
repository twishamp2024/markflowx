import { useEffect } from 'react'
import { pickAndImportFiles, pickAndImportFolder } from '@/features/media/importActions'
import { pickImageAsset } from '@/features/watermark/LayerPanel'
import { player, usePlayerStore } from '@/features/watermark/player'
import { saveStudioProfile } from '@/features/watermark/studioActions'
import { layerCenterPercent, OPEN_EXPORT_EVENT } from '@/features/watermark/studioBus'
import { useAppStore, type View } from '@/stores/appStore'
import { useStudioStore } from '@/stores/studioStore'

const VIEWS: View[] = ['library', 'studio', 'profiles', 'queue', 'settings']

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable || el.getAttribute('role') === 'slider'
}

export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      const app = useAppStore.getState()
      const studio = useStudioStore.getState()
      const inStudio = app.view === 'studio'
      const key = e.key.toLowerCase()

      // Global shortcuts (work even while typing).
      if (mod && /^[1-5]$/.test(e.key)) {
        e.preventDefault()
        app.setView(VIEWS[Number(e.key) - 1])
        return
      }
      if (mod && key === 'o') {
        e.preventDefault()
        void (e.shiftKey ? pickAndImportFolder(true) : pickAndImportFiles())
        return
      }
      if (mod && key === 's' && inStudio) {
        e.preventDefault()
        if (studio.layers.length) void saveStudioProfile()
        return
      }
      if (mod && key === 'e') {
        e.preventDefault()
        if (!inStudio) app.setView('studio')
        setTimeout(() => window.dispatchEvent(new Event(OPEN_EXPORT_EVENT)), 0)
        return
      }
      if (isTyping(e.target) || !inStudio) return
      if (document.querySelector('[role="dialog"]')) return

      // Studio-only shortcuts.
      if (mod && key === 'z') {
        e.preventDefault()
        if (e.shiftKey) studio.redo()
        else studio.undo()
        return
      }
      if (mod && key === 'y') {
        e.preventDefault()
        studio.redo()
        return
      }
      const sel = studio.layers.find((l) => l.id === studio.selectedLayerId)
      if (mod && key === 'd' && sel) {
        e.preventDefault()
        studio.duplicateLayer(sel.id)
        return
      }
      if (mod || e.altKey) return

      switch (e.key) {
        case ' ':
          e.preventDefault()
          player.toggle()
          return
        case 'Home':
          player.seek(0)
          return
        case 'Escape':
          studio.selectLayer(null)
          return
        case 'Delete':
        case 'Backspace':
          if (sel) {
            e.preventDefault()
            studio.removeLayer(sel.id)
          }
          return
        case 't':
        case 'T':
          studio.addTextLayer()
          return
        case 'i':
        case 'I':
          void pickImageAsset().then((a) => a && useStudioStore.getState().addImageLayer(a.id, a.name))
          return
        case 'm':
        case 'M':
          player.setMuted(!usePlayerStore.getState().muted)
          return
      }

      const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
      const dir = arrows[e.key]
      if (!dir) return
      e.preventDefault()
      if (!sel) {
        if (dir[0]) player.step(dir[0] * (e.shiftKey ? 5 : 1))
        return
      }
      const step = e.shiftKey ? 2 : 0.5
      const pos = sel.config.position
      // Nudging converts a preset into a custom position at the same place.
      const base = pos.anchor === 'custom' ? pos : { ...pos, ...layerCenterPercent(sel.id) }
      const next = {
        ...base,
        anchor: 'custom' as const,
        x: Math.min(100, Math.max(0, base.x + dir[0] * step)),
        y: Math.min(100, Math.max(0, base.y + dir[1] * step)),
      }
      if (sel.kind === 'text') studio.updateTextConfig(sel.id, { position: next })
      else studio.updateImageConfig(sel.id, { position: next })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

