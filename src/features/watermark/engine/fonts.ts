// Fonts available to text layers. Bundled fonts (Fontsource, OFL) render
// identically on every platform; system fonts depend on the OS.
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/500.css'
import '@fontsource/roboto/700.css'
import '@fontsource/montserrat/400.css'
import '@fontsource/montserrat/600.css'
import '@fontsource/montserrat/800.css'
import '@fontsource/playfair-display/400.css'
import '@fontsource/playfair-display/700.css'
import '@fontsource/playfair-display/400-italic.css'
import '@fontsource/bebas-neue/400.css'
import '@fontsource/oswald/400.css'
import '@fontsource/oswald/600.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/700.css'
import type { TextLayerConfig } from '@/types/watermark'
import { fontString } from './render'

export interface FontOption {
  family: string
  weights: number[]
  bundled: boolean
}

export const FONT_OPTIONS: FontOption[] = [
  { family: 'Inter', weights: [400, 500, 600, 700, 800], bundled: true },
  { family: 'Roboto', weights: [400, 500, 700], bundled: true },
  { family: 'Montserrat', weights: [400, 600, 800], bundled: true },
  { family: 'Playfair Display', weights: [400, 700], bundled: true },
  { family: 'Bebas Neue', weights: [400], bundled: true },
  { family: 'Oswald', weights: [400, 600], bundled: true },
  { family: 'JetBrains Mono', weights: [400, 700], bundled: true },
  { family: 'Arial', weights: [400, 700], bundled: false },
  { family: 'Georgia', weights: [400, 700], bundled: false },
  { family: 'Times New Roman', weights: [400, 700], bundled: false },
  { family: 'Courier New', weights: [400, 700], bundled: false },
  { family: 'Impact', weights: [400], bundled: false },
]

export const WEIGHT_LABELS: Record<number, string> = {
  400: 'Regular',
  500: 'Medium',
  600: 'Semibold',
  700: 'Bold',
  800: 'Extra bold',
}

/** Waits until every font used by the given text configs is ready for canvas drawing. */
export async function ensureFontsLoaded(configs: TextLayerConfig[]): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return
  const specs = new Set(configs.map((c) => fontString(c, 32)))
  await Promise.all(
    [...specs].map((s) =>
      document.fonts.load(s).catch(() => {
        /* missing system font: canvas falls back to sans-serif */
      }),
    ),
  )
}
