import { uid } from '@/lib/utils'
import {
  LAYER_CONFIG_VERSION,
  type ImageLayer,
  type ImageLayerConfig,
  type LayerPosition,
  type ShadowStyle,
  type TextLayer,
  type TextLayerConfig,
} from '@/types/watermark'

export const DEFAULT_POSITION: LayerPosition = {
  anchor: 'bottom-right',
  x: 50,
  y: 50,
  marginX: 3,
  marginY: 4,
}

export const DEFAULT_SHADOW: ShadowStyle = {
  enabled: false,
  color: '#000000',
  opacity: 0.6,
  blur: 0.6,
  offsetX: 0.15,
  offsetY: 0.2,
}

export const DEFAULT_TEXT_CONFIG: TextLayerConfig = {
  v: LAYER_CONFIG_VERSION,
  position: DEFAULT_POSITION,
  rotation: 0,
  opacity: 0.9,
  shadow: { ...DEFAULT_SHADOW, enabled: true },
  text: '© Your Brand',
  fontFamily: 'Inter',
  fontWeight: 600,
  italic: false,
  fontSize: 4,
  color: '#FFFFFF',
  letterSpacing: 0,
  lineHeight: 1.2,
  align: 'center',
  uppercase: false,
  outline: { enabled: false, color: '#000000', width: 0.06 },
  background: { enabled: false, color: '#111827', opacity: 0.6, paddingX: 0.5, paddingY: 0.25, radius: 0.25 },
}

export const DEFAULT_IMAGE_CONFIG: ImageLayerConfig = {
  v: LAYER_CONFIG_VERSION,
  position: { ...DEFAULT_POSITION, anchor: 'top-right' },
  rotation: 0,
  opacity: 0.85,
  shadow: DEFAULT_SHADOW,
  size: 16,
}

export function createTextLayer(patch: Partial<TextLayerConfig> = {}, name = 'Text'): TextLayer {
  return {
    id: uid(),
    kind: 'text',
    name,
    visible: true,
    assetId: null,
    config: structuredClone({ ...DEFAULT_TEXT_CONFIG, ...patch }),
  }
}

export function createImageLayer(assetId: string, name = 'Logo', patch: Partial<ImageLayerConfig> = {}): ImageLayer {
  return {
    id: uid(),
    kind: 'image',
    name,
    visible: true,
    assetId,
    config: structuredClone({ ...DEFAULT_IMAGE_CONFIG, ...patch }),
  }
}
