import { open } from '@tauri-apps/plugin-dialog'
import { FolderOpen, Save, X } from 'lucide-react'
import { useState } from 'react'
import { Field, NumberInput, SliderField, SwitchRow } from '@/components/common/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useAppStore } from '@/stores/appStore'
import { useProfileStore } from '@/stores/profileStore'
import {
  CODEC_LABELS,
  CODECS_BY_CONTAINER,
  type AudioMode,
  type Container,
  type EncoderSpeed,
  type ExportSettings,
  type RateControl,
  type VideoCodec,
} from '@/types/export'

type ResKey = 'source' | '2160' | '1440' | '1080' | '720' | '480' | 'custom'

const resKey = (s: ExportSettings): ResKey =>
  s.resolution.mode === 'source'
    ? 'source'
    : s.resolution.mode === 'custom'
      ? 'custom'
      : ((['2160', '1440', '1080', '720', '480'] as const).find((k) => s.resolution.mode === 'shortEdge' && String(s.resolution.size) === k) ??
        'custom')

export function ExportSettingsForm({ value, onChange }: { value: ExportSettings; onChange: (s: ExportSettings) => void }) {
  const presets = useProfileStore((s) => s.presets)
  const savePreset = useProfileStore((s) => s.savePreset)
  const hardware = useAppStore((s) => s.system?.encoders.hardware ?? [])
  const [presetName, setPresetName] = useState<string | null>(null)
  const set = (patch: Partial<ExportSettings>) => onChange({ ...value, ...patch })

  const setContainer = (container: Container) => {
    const allowed = CODECS_BY_CONTAINER[container]
    set({ container, videoCodec: allowed.includes(value.videoCodec) ? value.videoCodec : allowed[0] })
  }

  const setRes = (k: ResKey) => {
    if (k === 'source') set({ resolution: { mode: 'source' } })
    else if (k === 'custom') set({ resolution: { mode: 'custom', width: 1920, height: 1080 } })
    else set({ resolution: { mode: 'shortEdge', size: Number(k) } })
  }

  const codecHasHw = (c: VideoCodec) =>
    (c === 'h264' && hardware.some((h) => h.startsWith('h264_'))) || (c === 'h265' && hardware.some((h) => h.startsWith('hevc_')))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end gap-2">
        <Field label="Preset" className="flex-1">
          <Select
            value={undefined}
            placeholder="Apply a preset…"
            onChange={(id) => {
              const p = presets.find((x) => x.id === id)
              if (p) onChange({ ...p.settings, outputDir: value.outputDir, namingTemplate: value.namingTemplate })
            }}
            options={presets.map((p) => ({ value: p.id, label: p.builtin ? p.name : `★ ${p.name}` }))}
          />
        </Field>
        {presetName === null ? (
          <Button variant="secondary" size="sm" className="h-8" onClick={() => setPresetName('My preset')}>
            <Save /> Save as preset
          </Button>
        ) : (
          <div className="flex items-center gap-1">
            <Input className="w-36" value={presetName} onChange={(e) => setPresetName(e.target.value)} autoFocus aria-label="Preset name" />
            <Button
              size="sm"
              className="h-8"
              onClick={async () => {
                if (await savePreset(null, presetName, value)) setPresetName(null)
              }}
            >
              Save
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setPresetName(null)} aria-label="Cancel">
              <X />
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Format">
          <Select
            value={value.container}
            onChange={setContainer}
            options={[
              { value: 'mp4', label: 'MP4' },
              { value: 'mov', label: 'MOV (QuickTime)' },
              { value: 'webm', label: 'WebM' },
            ]}
          />
        </Field>
        <Field label="Video codec">
          <Select
            value={value.videoCodec}
            onChange={(videoCodec: VideoCodec) => set({ videoCodec })}
            options={CODECS_BY_CONTAINER[value.container].map((c) => ({
              value: c,
              label: `${CODEC_LABELS[c]}${codecHasHw(c) ? ' · GPU' : ''}`,
            }))}
          />
        </Field>
        <Field label="Resolution">
          <Select
            value={resKey(value)}
            onChange={setRes}
            options={[
              { value: 'source', label: 'Same as source' },
              { value: '2160', label: '2160p (4K)' },
              { value: '1440', label: '1440p' },
              { value: '1080', label: '1080p' },
              { value: '720', label: '720p' },
              { value: '480', label: '480p' },
              { value: 'custom', label: 'Custom (fit & pad)…' },
            ]}
          />
        </Field>
        <Field label="Frame rate">
          <Select
            value={value.frameRate === null ? 'source' : String(value.frameRate)}
            onChange={(v) => set({ frameRate: v === 'source' ? null : Number(v) })}
            options={[
              { value: 'source', label: 'Same as source' },
              { value: '23.976', label: '23.976' },
              { value: '24', label: '24' },
              { value: '25', label: '25' },
              { value: '29.97', label: '29.97' },
              { value: '30', label: '30' },
              { value: '50', label: '50' },
              { value: '60', label: '60' },
            ]}
          />
        </Field>
      </div>

      {value.resolution.mode === 'custom' ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Width">
            <NumberInput
              value={value.resolution.width}
              min={64}
              max={8192}
              precision={0}
              suffix="px"
              onChange={(w) => value.resolution.mode === 'custom' && set({ resolution: { ...value.resolution, width: Math.round(w) } })}
            />
          </Field>
          <Field label="Height">
            <NumberInput
              value={value.resolution.height}
              min={64}
              max={8192}
              precision={0}
              suffix="px"
              onChange={(h) => value.resolution.mode === 'custom' && set({ resolution: { ...value.resolution, height: Math.round(h) } })}
            />
          </Field>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Rate control">
          <Select
            value={value.rateControl}
            onChange={(rateControl: RateControl) => set({ rateControl })}
            disabled={value.videoCodec === 'prores'}
            options={[
              { value: 'quality', label: 'Constant quality' },
              { value: 'bitrate', label: 'Target bitrate' },
            ]}
          />
        </Field>
        <Field label="Encoder speed">
          <Select
            value={value.speed}
            onChange={(speed: EncoderSpeed) => set({ speed })}
            options={[
              { value: 'fast', label: 'Fast' },
              { value: 'balanced', label: 'Balanced' },
              { value: 'quality', label: 'Best quality (slower)' },
            ]}
          />
        </Field>
      </div>

      {value.rateControl === 'quality' || value.videoCodec === 'prores' ? (
        <SliderField label="Quality" value={value.quality} min={0} max={100} step={1} precision={0} onChange={(q) => set({ quality: Math.round(q) })} />
      ) : (
        <Field label="Video bitrate">
          <NumberInput value={value.videoBitrateKbps} min={100} max={200000} precision={0} step={500} suffix="kbps" onChange={(b) => set({ videoBitrateKbps: Math.round(b) })} />
        </Field>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Audio">
          <Select
            value={value.audio}
            onChange={(audio: AudioMode) => set({ audio })}
            options={[
              { value: 'auto', label: 'Keep original (recommended)' },
              { value: 'reencode', label: value.container === 'webm' ? 'Re-encode (Opus)' : 'Re-encode (AAC)' },
              { value: 'remove', label: 'Remove audio' },
            ]}
          />
        </Field>
        <Field label="Audio bitrate">
          <NumberInput
            value={value.audioBitrateKbps}
            min={32}
            max={1024}
            precision={0}
            step={32}
            suffix="kbps"
            onChange={(b) => set({ audioBitrateKbps: Math.round(b) })}
          />
        </Field>
      </div>

      <SwitchRow
        label="Hardware acceleration"
        hint={hardware.length ? `Available: ${hardware.join(', ')}` : 'No compatible GPU encoder detected — software encoding will be used.'}
        checked={value.hardwareAcceleration}
        onChange={(hardwareAcceleration) => set({ hardwareAcceleration })}
      />

      <Field label="Output folder" hint="Leave empty to save next to each source video. Source files are never overwritten.">
        <div className="flex gap-2">
          <Input value={value.outputDir ?? ''} placeholder="Next to source video" readOnly className="text-xs" />
          {value.outputDir ? (
            <Button variant="ghost" size="icon" onClick={() => set({ outputDir: null })} aria-label="Clear output folder">
              <X />
            </Button>
          ) : null}
          <Button
            variant="secondary"
            onClick={async () => {
              const dir = await open({ directory: true, title: 'Choose output folder' })
              if (dir && !Array.isArray(dir)) set({ outputDir: dir })
            }}
          >
            <FolderOpen /> Browse
          </Button>
        </div>
      </Field>

      <Field
        label="File name"
        hint={
          <>
            Tokens: <code>{'{name}'}</code> <code>{'{profile}'}</code> <code>{'{index}'}</code> <code>{'{date}'}</code>{' '}
            <code>{'{time}'}</code> <code>{'{resolution}'}</code> — extension .{value.container} is added automatically.
          </>
        }
      >
        <Input value={value.namingTemplate} onChange={(e) => set({ namingTemplate: e.target.value })} className="font-mono text-xs" />
      </Field>
      <SwitchRow
        label="Overwrite existing outputs"
        hint="Off: a number is appended instead, e.g. clip_branded (1).mp4"
        checked={value.overwrite}
        onChange={(overwrite) => set({ overwrite })}
      />
    </div>
  )
}
