// Forward-compatible loading of persisted layers: fills missing fields with
// defaults and migrates older config versions to LAYER_CONFIG_VERSION.
import { LAYER_CONFIG_VERSION, type WatermarkLayer } from '@/types/watermark'
import { DEFAULT_IMAGE_CONFIG, DEFAULT_POSITION, DEFAULT_SHADOW, DEFAULT_TEXT_CONFIG } from './defaults'

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** Deep-merges `value` over `defaults`, keeping only keys that exist in defaults with matching types. */
function mergeDefaults<T>(defaults: T, value: unknown): T {
  if (!isObj(defaults) || !isObj(value)) {
    if (value === undefined || value === null) return defaults
    return typeof value === typeof defaults ? (value as T) : defaults
  }
  const out: Obj = { ...defaults }
  for (const key of Object.keys(defaults)) {
    out[key] = mergeDefaults((defaults as Obj)[key], value[key])
  }
  return out as T
}

export function normalizeLayer(raw: unknown): WatermarkLayer | null {
  if (!isObj(raw)) return null
  const kind = raw.kind
  const base = {
    id: typeof raw.id === 'string' ? raw.id : crypto.randomUUID(),
    name: typeof raw.name === 'string' ? raw.name : kind === 'image' ? 'Logo' : 'Text',
    visible: raw.visible !== false,
  }
  if (kind === 'text') {
    const config = mergeDefaults(
      { ...DEFAULT_TEXT_CONFIG, position: DEFAULT_POSITION, shadow: DEFAULT_SHADOW },
      raw.config,
    )
    config.v = LAYER_CONFIG_VERSION
    return { ...base, kind: 'text', assetId: null, config }
  }
  if (kind === 'image' && typeof raw.assetId === 'string') {
    const config = mergeDefaults(DEFAULT_IMAGE_CONFIG, raw.config)
    config.v = LAYER_CONFIG_VERSION
    return { ...base, kind: 'image', assetId: raw.assetId, config }
  }
  return null
}

export function normalizeLayers(raw: unknown): WatermarkLayer[] {
  if (!Array.isArray(raw)) return []
  return raw.map(normalizeLayer).filter((l): l is WatermarkLayer => l !== null)
}
