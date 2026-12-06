import {
  AlignCenter,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  ArrowDown,
  Crosshair,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { ColorField, Field, NumberInput, Section, SliderField, SwitchRow } from '@/components/common/fields'
import { Tooltip } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useStudioStore } from '@/stores/studioStore'
import type { Anchor, LayerPosition, ShadowStyle } from '@/types/watermark'
import { PRESET_ANCHORS } from '../engine/layout'

/** Slider props that group a whole drag into one undo step. */
export function useGestureProps() {
  const begin = useStudioStore((s) => s.beginGesture)
  const end = useStudioStore((s) => s.endGesture)
  return { onCommitStart: begin, onCommitEnd: end }
}

const ANCHOR_ICON: Record<Exclude<Anchor, 'custom'>, ReactNode> = {
  'top-left': <ArrowUpLeft />,
  'top-center': <ArrowUp />,
  'top-right': <ArrowUpRight />,
  'middle-left': <ArrowLeft />,
  center: <AlignCenter />,
  'middle-right': <ArrowRight />,
  'bottom-left': <ArrowDownLeft />,
  'bottom-center': <ArrowDown />,
  'bottom-right': <ArrowDownRight />,
}

export function PositionSection({ value, onChange }: { value: LayerPosition; onChange: (p: LayerPosition) => void }) {
  const g = useGestureProps()
  return (
    <Section title="Position">
      <div className="flex gap-3">
        <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Preset position">
          {PRESET_ANCHORS.map((a) => (
            <Tooltip key={a} content={a.replace('-', ' ')}>
              <button
                type="button"
                role="radio"
                aria-checked={value.anchor === a}
                aria-label={a}
                onClick={() => onChange({ ...value, anchor: a })}
                className={cn(
                  'flex h-7 w-7 items-center justify-center rounded border [&_svg]:size-3.5',
                  value.anchor === a ? 'border-primary bg-primary/25 text-accent' : 'border-border text-muted hover:bg-surface-2',
                )}
              >
                {ANCHOR_ICON[a]}
              </button>
            </Tooltip>
          ))}
        </div>
        <div className="flex flex-1 flex-col justify-between">
          <button
            type="button"
            onClick={() => onChange({ ...value, anchor: 'custom' })}
            className={cn(
              'flex h-7 items-center justify-center gap-1.5 rounded border text-xs [&_svg]:size-3.5',
              value.anchor === 'custom' ? 'border-primary bg-primary/25 text-accent' : 'border-border text-muted hover:bg-surface-2',
            )}
            aria-pressed={value.anchor === 'custom'}
          >
            <Crosshair /> Custom
          </button>
          <div className="grid grid-cols-2 gap-1.5">
            <NumberInput aria-label="X position" value={value.x} min={0} max={100} step={0.5} suffix="X%" onChange={(x) => onChange({ ...value, anchor: 'custom', x })} />
            <NumberInput aria-label="Y position" value={value.y} min={0} max={100} step={0.5} suffix="Y%" onChange={(y) => onChange({ ...value, anchor: 'custom', y })} />
          </div>
        </div>
      </div>
      <p className="text-[11px] text-subtle">Drag on the preview to place freely. Positions are stored as percentages, so they stay consistent at every resolution.</p>
      <SliderField label="Horizontal margin (safe area)" value={value.marginX} min={0} max={25} step={0.25} precision={2} suffix="%" onChange={(marginX) => onChange({ ...value, marginX })} {...g} />
      <SliderField label="Vertical margin (safe area)" value={value.marginY} min={0} max={25} step={0.25} precision={2} suffix="%" onChange={(marginY) => onChange({ ...value, marginY })} {...g} />
    </Section>
  )
}

export function ShadowSection({ value, onChange }: { value: ShadowStyle; onChange: (s: ShadowStyle) => void }) {
  const g = useGestureProps()
  return (
    <Section title="Shadow" defaultOpen={value.enabled}>
      <SwitchRow label="Drop shadow" checked={value.enabled} onChange={(enabled) => onChange({ ...value, enabled })} />
      {value.enabled ? (
        <>
          <ColorField label="Color" value={value.color} onChange={(color) => onChange({ ...value, color })} />
          <SliderField label="Opacity" value={Math.round(value.opacity * 100)} min={0} max={100} step={1} precision={0} suffix="%" onChange={(v) => onChange({ ...value, opacity: v / 100 })} {...g} />
          <SliderField label="Blur" value={value.blur} min={0} max={5} step={0.05} precision={2} suffix="%" onChange={(blur) => onChange({ ...value, blur })} {...g} />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Offset X">
              <NumberInput value={value.offsetX} min={-5} max={5} step={0.05} suffix="%" onChange={(offsetX) => onChange({ ...value, offsetX })} />
            </Field>
            <Field label="Offset Y">
              <NumberInput value={value.offsetY} min={-5} max={5} step={0.05} suffix="%" onChange={(offsetY) => onChange({ ...value, offsetY })} />
            </Field>
          </div>
        </>
      ) : null}
    </Section>
  )
}

export function TransformFields({
  opacity,
  rotation,
  onChange,
}: {
  opacity: number
  rotation: number
  onChange: (p: { opacity?: number; rotation?: number }) => void
}) {
  const g = useGestureProps()
  return (
    <>
      <SliderField label="Opacity" value={Math.round(opacity * 100)} min={0} max={100} step={1} precision={0} suffix="%" onChange={(v) => onChange({ opacity: v / 100 })} {...g} />
      <SliderField label="Rotation" value={rotation} min={-180} max={180} step={1} precision={1} suffix="°" onChange={(r) => onChange({ rotation: r })} {...g} />
    </>
  )
}
