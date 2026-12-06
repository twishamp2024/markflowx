// Small form building blocks used by inspectors and settings.
import { ChevronDown } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { clamp, cn } from '@/lib/utils'

export function Field({ label, children, className, hint }: { label: ReactNode; children: ReactNode; className?: string; hint?: ReactNode }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label>{label}</Label>
      {children}
      {hint ? <p className="text-[11px] text-subtle">{hint}</p> : null}
    </div>
  )
}

/** Numeric input that only commits valid, clamped numbers (on blur or Enter). */
export function NumberInput({
  value,
  onChange,
  min = -Infinity,
  max = Infinity,
  step = 1,
  precision = 2,
  className,
  suffix,
  'aria-label': ariaLabel,
}: {
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  step?: number
  precision?: number
  className?: string
  suffix?: string
  'aria-label'?: string
}) {
  const fmt = (v: number) => String(Number(v.toFixed(precision)))
  const [text, setText] = useState(fmt(value))
  useEffect(() => setText(fmt(value)), [value]) // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => {
    const n = parseFloat(text)
    if (Number.isFinite(n)) onChange(clamp(n, min, max))
    else setText(fmt(value))
  }
  return (
    <div className={cn('relative', className)}>
      <Input
        aria-label={ariaLabel}
        value={text}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)
            onChange(clamp(Number((value + d).toFixed(precision)), min, max))
          }
        }}
        className={cn('h-7 pr-6 text-right tabular-nums', suffix ? 'pr-6' : 'pr-2')}
      />
      {suffix ? <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-subtle">{suffix}</span> : null}
    </div>
  )
}

export function SliderField({
  label,
  value,
  onChange,
  min,
  max,
  step = 0.1,
  precision = 1,
  suffix,
  onCommitStart,
  onCommitEnd,
}: {
  label: ReactNode
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step?: number
  precision?: number
  suffix?: string
  onCommitStart?: () => void
  onCommitEnd?: () => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      <div className="flex items-center gap-2.5">
        <Slider
          value={[value]}
          min={min}
          max={max}
          step={step}
          onPointerDown={onCommitStart}
          onValueChange={([v]) => onChange(v)}
          onValueCommit={onCommitEnd}
          aria-label={typeof label === 'string' ? label : undefined}
        />
        <NumberInput
          className="w-[72px] shrink-0"
          value={value}
          onChange={onChange}
          min={min}
          max={max}
          step={step}
          precision={precision}
          suffix={suffix}
          aria-label={typeof label === 'string' ? `${label} value` : undefined}
        />
      </div>
    </div>
  )
}

const HEX = /^#([0-9a-f]{6})$/i

export function ColorField({ label, value, onChange }: { label: ReactNode; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <label
          className="relative h-7 w-9 shrink-0 overflow-hidden rounded-md border border-border-strong"
          style={{ background: HEX.test(value) ? value : '#000' }}
        >
          <input
            type="color"
            aria-label={typeof label === 'string' ? `${label} picker` : 'Color picker'}
            value={HEX.test(value) ? value : '#000000'}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
        <Input
          value={text}
          aria-label={typeof label === 'string' ? `${label} hex` : 'Hex color'}
          onChange={(e) => {
            setText(e.target.value)
            if (HEX.test(e.target.value)) onChange(e.target.value.toUpperCase())
          }}
          onBlur={() => setText(value)}
          className="h-7 font-mono text-xs uppercase"
        />
      </div>
    </div>
  )
}

export function SwitchRow({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-3 py-0.5">
      <span className="flex flex-col">
        <span className="text-xs font-medium text-foreground/90">{label}</span>
        {hint ? <span className="text-[11px] text-subtle">{hint}</span> : null}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  )
}

/** Collapsible inspector section. */
export function Section({
  title,
  children,
  defaultOpen = true,
  action,
}: {
  title: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  action?: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="border-b border-border">
      <div className="flex items-center justify-between px-4">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex flex-1 items-center gap-1.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted hover:text-foreground"
          aria-expanded={open}
        >
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', !open && '-rotate-90')} />
          {title}
        </button>
        {action}
      </div>
      {open ? <div className="flex flex-col gap-3 px-4 pb-4">{children}</div> : null}
    </section>
  )
}

export function EmptyState({ icon, title, description, children }: { icon: ReactNode; title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 text-accent [&_svg]:size-7">{icon}</div>
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description ? <p className="mx-auto mt-1 max-w-sm text-xs text-muted">{description}</p> : null}
      </div>
      {children ? <div className="mt-1 flex gap-2">{children}</div> : null}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-border-strong bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted">{children}</kbd>
  )
}
