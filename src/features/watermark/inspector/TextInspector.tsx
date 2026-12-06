import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react'
import { ColorField, Field, Section, SliderField, SwitchRow } from '@/components/common/fields'
import { Textarea } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { useStudioStore } from '@/stores/studioStore'
import type { TextLayer, TextLayerConfig } from '@/types/watermark'
import { FONT_OPTIONS, WEIGHT_LABELS } from '../engine/fonts'
import { PositionSection, ShadowSection, TransformFields, useGestureProps } from './common'

export function TextInspector({ layer }: { layer: TextLayer }) {
  const update = useStudioStore((s) => s.updateTextConfig)
  const c = layer.config
  const set = (patch: Partial<TextLayerConfig>) => update(layer.id, patch)
  const g = useGestureProps()
  const font = FONT_OPTIONS.find((f) => f.family === c.fontFamily) ?? FONT_OPTIONS[0]

  return (
    <>
      <Section title="Text">
        <Textarea
          rows={2}
          value={c.text}
          onChange={(e) => set({ text: e.target.value })}
          aria-label="Watermark text"
          placeholder="© Your Brand"
        />
        <div className="grid grid-cols-[1fr_110px] gap-2">
          <Field label="Font">
            <Select
              value={c.fontFamily}
              onChange={(fontFamily) => {
                const opt = FONT_OPTIONS.find((f) => f.family === fontFamily)
                const fontWeight = opt && !opt.weights.includes(c.fontWeight) ? opt.weights[opt.weights.length > 1 ? 1 : 0] : c.fontWeight
                set({ fontFamily, fontWeight })
              }}
              options={FONT_OPTIONS.map((f) => ({
                value: f.family,
                label: <span style={{ fontFamily: `"${f.family}"` }}>{f.family}{f.bundled ? '' : ' (system)'}</span>,
              }))}
            />
          </Field>
          <Field label="Weight">
            <Select
              value={String(c.fontWeight)}
              onChange={(w) => set({ fontWeight: Number(w) })}
              options={font.weights.map((w) => ({ value: String(w), label: WEIGHT_LABELS[w] ?? String(w) }))}
            />
          </Field>
        </div>
        <SliderField label="Size" value={c.fontSize} min={0.5} max={30} step={0.1} precision={2} suffix="%" onChange={(fontSize) => set({ fontSize })} {...g} />
        <ColorField label="Color" value={c.color} onChange={(color) => set({ color })} />
        <div className="flex items-end gap-3">
          <Field label="Align" className="shrink-0">
            <div className="flex rounded-md border border-border p-0.5" role="radiogroup" aria-label="Text alignment">
              {(['left', 'center', 'right'] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  role="radio"
                  aria-checked={c.align === a}
                  aria-label={`Align ${a}`}
                  onClick={() => set({ align: a })}
                  className={cn('rounded p-1 [&_svg]:size-3.5', c.align === a ? 'bg-surface-2 text-accent' : 'text-muted')}
                >
                  {a === 'left' ? <AlignLeft /> : a === 'center' ? <AlignCenter /> : <AlignRight />}
                </button>
              ))}
            </div>
          </Field>
          <div className="flex flex-1 flex-col gap-1">
            <SwitchRow label="Italic" checked={c.italic} onChange={(italic) => set({ italic })} />
            <SwitchRow label="Uppercase" checked={c.uppercase} onChange={(uppercase) => set({ uppercase })} />
          </div>
        </div>
        <SliderField label="Letter spacing" value={c.letterSpacing} min={-0.1} max={1} step={0.01} precision={2} suffix="em" onChange={(letterSpacing) => set({ letterSpacing })} {...g} />
        <SliderField label="Line height" value={c.lineHeight} min={0.8} max={2.5} step={0.05} precision={2} suffix="×" onChange={(lineHeight) => set({ lineHeight })} {...g} />
        <TransformFields opacity={c.opacity} rotation={c.rotation} onChange={set} />
      </Section>

      <Section title="Outline" defaultOpen={c.outline.enabled}>
        <SwitchRow label="Text outline" checked={c.outline.enabled} onChange={(enabled) => set({ outline: { ...c.outline, enabled } })} />
        {c.outline.enabled ? (
          <>
            <ColorField label="Color" value={c.outline.color} onChange={(color) => set({ outline: { ...c.outline, color } })} />
            <SliderField label="Width" value={c.outline.width} min={0.01} max={0.3} step={0.01} precision={2} suffix="em" onChange={(width) => set({ outline: { ...c.outline, width } })} {...g} />
          </>
        ) : null}
      </Section>

      <Section title="Background" defaultOpen={c.background.enabled}>
        <SwitchRow label="Background box" checked={c.background.enabled} onChange={(enabled) => set({ background: { ...c.background, enabled } })} />
        {c.background.enabled ? (
          <>
            <ColorField label="Color" value={c.background.color} onChange={(color) => set({ background: { ...c.background, color } })} />
            <SliderField label="Opacity" value={Math.round(c.background.opacity * 100)} min={0} max={100} step={1} precision={0} suffix="%" onChange={(v) => set({ background: { ...c.background, opacity: v / 100 } })} {...g} />
            <SliderField label="Padding X" value={c.background.paddingX} min={0} max={3} step={0.05} precision={2} suffix="em" onChange={(paddingX) => set({ background: { ...c.background, paddingX } })} {...g} />
            <SliderField label="Padding Y" value={c.background.paddingY} min={0} max={3} step={0.05} precision={2} suffix="em" onChange={(paddingY) => set({ background: { ...c.background, paddingY } })} {...g} />
            <SliderField label="Corner radius" value={c.background.radius} min={0} max={2} step={0.05} precision={2} suffix="em" onChange={(radius) => set({ background: { ...c.background, radius } })} {...g} />
          </>
        ) : null}
      </Section>

      <ShadowSection value={c.shadow} onChange={(shadow) => set({ shadow })} />
      <PositionSection value={c.position} onChange={(position) => set({ position })} />
    </>
  )
}
