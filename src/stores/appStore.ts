import { create } from 'zustand'
import { api } from '@/services/api'
import { AppError, type AppSettings, type SystemInfo } from '@/types/system'

export type View = 'library' | 'studio' | 'profiles' | 'queue' | 'settings'

export interface Toast {
  id: number
  kind: 'success' | 'error' | 'info'
  title: string
  description?: string
}

interface AppState {
  view: View
  setView: (v: View) => void
  toasts: Toast[]
  toast: (t: Omit<Toast, 'id'>) => void
  dismissToast: (id: number) => void
  system: SystemInfo | null
  settings: AppSettings | null
  loadSystem: () => Promise<void>
  redetect: () => Promise<void>
  saveSettings: (s: AppSettings) => Promise<boolean>
}

let toastSeq = 1

export const useAppStore = create<AppState>((set, get) => ({
  view: 'library',
  setView: (view) => set({ view }),
  toasts: [],
  toast: (t) => {
    const id = toastSeq++
    set((s) => ({ toasts: [...s.toasts.slice(-4), { ...t, id }] }))
    setTimeout(() => get().dismissToast(id), t.kind === 'error' ? 8000 : 4000)
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  system: null,
  settings: null,
  loadSystem: async () => {
    const [system, settings] = await Promise.all([api.getSystemInfo(), api.getSettings()])
    set({ system, settings })
  },
  redetect: async () => {
    const system = await api.redetectFfmpeg()
    set({ system })
  },
  saveSettings: async (s) => {
    try {
      const settings = await api.saveSettings(s)
      set({ settings })
      const system = await api.getSystemInfo()
      set({ system })
      get().toast({ kind: 'success', title: 'Settings saved' })
      return true
    } catch (e) {
      notifyError(e, 'Could not save settings')
      return false
    }
  },
}))

/** Shows a structured backend error as a toast. */
export function notifyError(e: unknown, title = 'Something went wrong') {
  const err = AppError.from(e)
  useAppStore.getState().toast({ kind: 'error', title, description: err.message })
}

export const toast = (t: Omit<Toast, 'id'>) => useAppStore.getState().toast(t)
