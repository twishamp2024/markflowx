// Shown when no layer is selected: profile details and watermark timing/animation.
import { Field, NumberInput, Section, SwitchRow } from '@/components/common/fields'
import { Input, Textarea } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useStudioStore } from '@/stores/studioStore'

export function DesignInspector() {
  const { profileName, description, setProfileMeta, animation, setAnimation, layers } = useStudioStore()
  return (
    <>
      <Section title="Brand profile">
        <Field label="Name">
          <Input value={profileName} onChange={(e) => setProfileMeta(e.target.value)} aria-label="Profile name" />
        </Field>
        <Field label="Description">
          <Textarea rows={2} value={description} onChange={(e) => setProfileMeta(profileName, e.target.value)} placeholder="Optional notes" />
        </Field>
        <p className="text-[11px] text-subtle">
          {layers.length} layer{layers.length === 1 ? '' : 's'}. Select a layer on the preview or in the list to edit it.
        </p>
      </Section>
      <Section title="Animation & timing">
        <Field label="Animation">
          <Select
            value={animation.kind}
            onChange={(kind) => setAnimation({ kind })}
            options={[
              { value: 'none', label: 'None (always visible)' },
              { value: 'fade', label: 'Fade in / fade out' },
            ]}
          />
        </Field>
        {animation.kind === 'fade' ? (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Fade in">
              <NumberInput value={animation.fadeInSec} min={0} max={30} step={0.1} suffix="s" onChange={(fadeInSec) => setAnimation({ fadeInSec })} />
            </Field>
            <Field label="Fade out">
              <NumberInput value={animation.fadeOutSec} min={0} max={30} step={0.1} suffix="s" onChange={(fadeOutSec) => setAnimation({ fadeOutSec })} />
            </Field>
          </div>
        ) : null}
        <Field label="Appear at">
          <NumberInput value={animation.startSec} min={0} max={86400} step={0.5} suffix="s" onChange={(startSec) => setAnimation({ startSec })} />
        </Field>
        <SwitchRow
          label="Hide before the end"
          checked={animation.endSec !== null}
          onChange={(on) => setAnimation({ endSec: on ? Math.max(animation.startSec + 5, 10) : null })}
        />
        {animation.endSec !== null ? (
          <Field label="Disappear at">
            <NumberInput
              value={animation.endSec}
              min={animation.startSec + 0.1}
              max={86400}
              step={0.5}
              suffix="s"
              onChange={(endSec) => setAnimation({ endSec })}
            />
          </Field>
        ) : null}
        <p className="text-[11px] text-subtle">Press play to preview timing — the export uses exactly the same fade curve.</p>
      </Section>
    </>
  )
}
