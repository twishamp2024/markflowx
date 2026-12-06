// Watermark layer model. Layer `config` objects are owned by the shared
// render engine (src/features/watermark/engine) and persisted as JSON by the
// backend (src-tauri/src/database/profiles.rs).
import type { AnimationSettings, ExportSettings } from './export'

/** Increment when the layer config shape changes; see engine/normalize.ts. */
export const LAYER_CONFIG_VERSION = 1

export type Anchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
  | 'custom'

/**
 * Resolution-independent placement.
 * Preset anchors place the layer's rotated bounding box against the safe-area
 * margins. `custom` places the layer's centre at (x%, y%) of the frame.
 */
export interface LayerPosition {
  anchor: Anchor
  /** Centre X in % of frame width (used when anchor = custom). */
  x: number
  /** Centre Y in % of frame height (used when anchor = custom). */
  y: number
  /** Horizontal safe-area margin in % of frame width. */
  marginX: number
  /** Vertical safe-area margin in % of frame height. */
  marginY: number
}

export interface ShadowStyle {
  enabled: boolean
  color: string
  /** Opacity 0–1 applied to the shadow colour. */
  opacity: number
  /** Blur radius in % of the frame's shorter edge. */
  blur: number
  /** Offsets in % of the frame's shorter edge. */
  offsetX: number
  offsetY: number
}

interface BaseLayerConfig {
  v: number
  position: LayerPosition
  /** Degrees, clockwise. */
  rotation: number
  /** 0–1 */
  opacity: number
  shadow: ShadowStyle
}

export interface TextLayerConfig extends BaseLayerConfig {
  text: string
  fontFamily: string
  fontWeight: number
  italic: boolean
  /** Font size in % of the frame's shorter edge. */
  fontSize: number
  color: string
  /** Extra spacing between characters in em. */
  letterSpacing: number
  /** Line height multiplier. */
  lineHeight: number
  align: 'left' | 'center' | 'right'
  uppercase: boolean
  outline: { enabled: boolean; color: string; /** in em */ width: number }
  background: {
    enabled: boolean
    color: string
    opacity: number
    /** Padding in em. */
    paddingX: number
    paddingY: number
    /** Corner radius in em. */
    radius: number
  }
}

export interface ImageLayerConfig extends BaseLayerConfig {
  /** Layer width in % of the frame's shorter edge. Height follows the aspect ratio. */
  size: number
}

export type TextLayer = {
  id: string
  kind: 'text'
  name: string
  visible: boolean
  assetId: null
  config: TextLayerConfig
}

export type ImageLayer = {
  id: string
  kind: 'image'
  name: string
  visible: boolean
  assetId: string
  config: ImageLayerConfig
}

export type WatermarkLayer = TextLayer | ImageLayer

export interface BrandProfile {
  id: string
  name: string
  description: string
  schemaVersion: number
  layers: WatermarkLayer[]
  animation: AnimationSettings
  exportSettings: ExportSettings | null
  createdAt: string
  updatedAt: string
}

export interface ProfileInput {
  id: string | null
  name: string
  description: string
  layers: WatermarkLayer[]
  animation: AnimationSettings
  exportSettings: ExportSettings | null
}

/** Everything needed to render and export a watermark. */
export interface WatermarkDesign {
  layers: WatermarkLayer[]
  animation: AnimationSettings
}
