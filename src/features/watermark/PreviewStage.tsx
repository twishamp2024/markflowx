// Live preview: source video + overlay canvas rendered by the shared engine,
// with direct manipulation (drag to move, corner handle to resize, top handle to rotate).
import { convertFileSrc } from '@tauri-apps/api/core'
import { ImageOff, Loader2 } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { reportLayerCenters } from './studioBus'
import { api } from '@/services/api'
import { useStudioStore } from '@/stores/studioStore'
import type { MediaItem } from '@/types/media'
import type { WatermarkLayer } from '@/types/watermark'
import { overlayOpacityAt } from './engine/animation'
import { loadLayerImages } from './engine/assets'
import { ensureFontsLoaded } from './engine/fonts'
import { boxCorners, centerToPercent, hitTest, type LayerBox } from './engine/layout'
import { browserCanvasFactory, renderOverlay, type ImageSourceMap, type RenderedLayer } from './engine/render'
import { registerVideo, usePlayerStore } from './player'

const PLACEHOLDER = { w: 1920, h: 1080 }

type Drag =
  | { kind: 'move'; id: string; dx: number; dy: number }
  | { kind: 'resize'; id: string; startDist: number; startSize: number }
  | { kind: 'rotate'; id: string; startAngle: number; startRotation: number }

function layerSize(l: WatermarkLayer) {
  return l.kind === 'text' ? l.config.fontSize : l.config.size
}

export function PreviewStage({ media, showSafeArea }: { media: MediaItem | null; showSafeArea: boolean }) {
  const { layers, selectedLayerId, selectLayer, updateTextConfig, updateImageConfig, beginGesture, endGesture, animation } =
    useStudioStore()
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [images, setImages] = useState<ImageSourceMap>(new Map())
  const [fontsTick, setFontsTick] = useState(0)
  const [placed, setPlaced] = useState<RenderedLayer[]>([])
  const [drag, setDrag] = useState<Drag | null>(null)
  const [guides, setGuides] = useState<{ v: boolean; h: boolean }>({ v: false, h: false })
  const [frameUrl, setFrameUrl] = useState<string | null>(null)
  const [frameLoading, setFrameLoading] = useState(false)
  const { fallback, currentTime, duration, set: setPlayer } = usePlayerStore()

  const frame = media ? { w: media.width, h: media.height } : PLACEHOLDER

  // Fit the frame into the available area.
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      const s = Math.min(width / frame.w, height / frame.h)
      setBox({ w: Math.max(1, Math.floor(frame.w * s)), h: Math.max(1, Math.floor(frame.h * s)) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [frame.w, frame.h])

  // Canvas backing resolution: as sharp as the display needs, never above the source frame.
  const scale = useMemo(() => {
    const dpr = window.devicePixelRatio || 1
    return Math.min(1, (box.w * dpr) / frame.w) || 1
  }, [box.w, frame.w])
  const cw = Math.max(1, Math.round(frame.w * scale))
  const ch = Math.max(1, Math.round(frame.h * scale))

  // Load logo images used by layers.
  const assetKey = layers.map((l) => (l.kind === 'image' ? l.assetId : '')).join(',')
  useEffect(() => {
    let alive = true
    void loadLayerImages(layers).then(({ images }) => alive && setImages(images))
    return () => {
      alive = false
    }
  }, [assetKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Make sure fonts are ready, then re-render.
  const fontKey = layers.map((l) => (l.kind === 'text' ? `${l.config.fontFamily}|${l.config.fontWeight}|${l.config.italic}` : '')).join(',')
  useEffect(() => {
    let alive = true
    void ensureFontsLoaded(layers.flatMap((l) => (l.kind === 'text' ? [l.config] : []))).then(() => alive && setFontsTick((t) => t + 1))
    return () => {
      alive = false
    }
  }, [fontKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Render the overlay with the same engine used for export.
  useEffect(() => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.clearRect(0, 0, c.width, c.height)
    const result = renderOverlay(ctx, { w: cw, h: ch }, layers, images, browserCanvasFactory)
    setPlaced(result)
    reportLayerCenters(result.map((r) => ({ id: r.id, ...centerToPercent(r.box.cx, r.box.cy, { w: cw, h: ch }) })))
  }, [layers, images, cw, ch, fontsTick])

  // Video element registration and events.
  useEffect(() => {
    registerVideo(videoRef.current)
    return () => registerVideo(null)
  }, [media?.id])

  useEffect(() => {
    setPlayer({ currentTime: 0, duration: media?.durationSec ?? 0, playing: false, fallback: false })
    setFrameUrl(null)
  }, [media?.id, media?.durationSec, setPlayer])

  // rAF loop while playing for smooth time + fade preview.
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const v = videoRef.current
      if (v && !v.paused) {
        setPlayer({ currentTime: v.currentTime })
        raf = requestAnimationFrame(tick)
      }
    }
    const v = videoRef.current
    const onPlay = () => {
      setPlayer({ playing: true })
      raf = requestAnimationFrame(tick)
    }
    const onPause = () => {
      setPlayer({ playing: false, currentTime: v?.currentTime ?? 0 })
      cancelAnimationFrame(raf)
    }
    const onSeeked = () => setPlayer({ currentTime: v?.currentTime ?? 0 })
    v?.addEventListener('play', onPlay)
    v?.addEventListener('pause', onPause)
    v?.addEventListener('ended', onPause)
    v?.addEventListener('seeked', onSeeked)
    return () => {
      cancelAnimationFrame(raf)
      v?.removeEventListener('play', onPlay)
      v?.removeEventListener('pause', onPause)
      v?.removeEventListener('ended', onPause)
      v?.removeEventListener('seeked', onSeeked)
    }
  }, [media?.id, setPlayer])

  // FFmpeg-decoded frames for codecs the webview can't play.
  useEffect(() => {
    if (!media || !fallback) return
    let alive = true
    setFrameLoading(true)
    const t = setTimeout(() => {
      api
        .getPreviewFrame(media.id, currentTime, Math.min(1920, Math.round(box.w * (window.devicePixelRatio || 1))))
        .then((url) => alive && setFrameUrl(url))
        .catch(() => alive && setFrameUrl(null))
        .finally(() => alive && setFrameLoading(false))
    }, 120)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [media, fallback, currentTime, box.w])

  const overlayOpacity = media ? overlayOpacityAt(currentTime, animation, duration || media.durationSec) : 1

  // ---- Pointer interaction -------------------------------------------------
  const toCanvas = useCallback(
    (e: React.PointerEvent) => {
      const rect = canvasRef.current!.getBoundingClientRect()
      return { x: ((e.clientX - rect.left) / rect.width) * cw, y: ((e.clientY - rect.top) / rect.height) * ch }
    },
    [cw, ch],
  )

  const selectedBox: LayerBox | undefined = placed.find((p) => p.id === selectedLayerId)?.box
  const handleR = 7 * (cw / Math.max(1, box.w)) // handle radius in canvas px
  const rotateHandle = selectedBox
    ? (() => {
        const r = (selectedBox.rotation * Math.PI) / 180
        const d = selectedBox.h / 2 + handleR * 4
        return { x: selectedBox.cx + Math.sin(r) * d, y: selectedBox.cy - Math.cos(r) * d }
      })()
    : null
  const resizeCorner = selectedBox ? boxCorners(selectedBox)[2] : null
  const resizeHandle = resizeCorner ? { x: resizeCorner[0], y: resizeCorner[1] } : null

  const updateConfig = (l: WatermarkLayer, patch: Record<string, unknown>) =>
    l.kind === 'text' ? updateTextConfig(l.id, patch) : updateImageConfig(l.id, patch)

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const p = toCanvas(e)
    const sel = layers.find((l) => l.id === selectedLayerId)
    const near = (q: { x: number; y: number } | null) => q && Math.hypot(p.x - q.x, p.y - q.y) <= handleR * 1.8

    if (sel && selectedBox && near(rotateHandle)) {
      beginGesture()
      setDrag({
        kind: 'rotate',
        id: sel.id,
        startAngle: Math.atan2(p.y - selectedBox.cy, p.x - selectedBox.cx),
        startRotation: sel.config.rotation,
      })
    } else if (sel && selectedBox && near(resizeHandle)) {
      beginGesture()
      setDrag({ kind: 'resize', id: sel.id, startDist: Math.hypot(p.x - selectedBox.cx, p.y - selectedBox.cy), startSize: layerSize(sel) })
    } else {
      const hit = [...placed].reverse().find((pl) => hitTest(pl.box, p.x, p.y, handleR / 2))
      if (!hit) {
        selectLayer(null)
        return
      }
      selectLayer(hit.id)
      beginGesture()
      setDrag({ kind: 'move', id: hit.id, dx: p.x - hit.box.cx, dy: p.y - hit.box.cy })
    }
    ;(e.target as Element).setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return
    const p = toCanvas(e)
    const layer = layers.find((l) => l.id === drag.id)
    const b = placed.find((pl) => pl.id === drag.id)?.box
    if (!layer || !b) return
    if (drag.kind === 'move') {
      let cx = Math.min(cw, Math.max(0, p.x - drag.dx))
      let cy = Math.min(ch, Math.max(0, p.y - drag.dy))
      const snap = 0.008
      const v = !e.altKey && Math.abs(cx / cw - 0.5) < snap
      const h = !e.altKey && Math.abs(cy / ch - 0.5) < snap
      if (v) cx = cw / 2
      if (h) cy = ch / 2
      setGuides({ v, h })
      const { x, y } = centerToPercent(cx, cy, { w: cw, h: ch })
      updateConfig(layer, { position: { ...layer.config.position, anchor: 'custom', x, y } })
    } else if (drag.kind === 'resize') {
      const dist = Math.hypot(p.x - b.cx, p.y - b.cy)
      const factor = dist / Math.max(1, drag.startDist)
      const next = Math.min(100, Math.max(0.3, drag.startSize * factor))
      updateConfig(layer, layer.kind === 'text' ? { fontSize: Number(next.toFixed(2)) } : { size: Number(next.toFixed(2)) })
    } else {
      const a = Math.atan2(p.y - b.cy, p.x - b.cx)
      let deg = drag.startRotation + ((a - drag.startAngle) * 180) / Math.PI
      deg = ((((deg + 180) % 360) + 360) % 360) - 180
      if (e.shiftKey) deg = Math.round(deg / 15) * 15
      updateConfig(layer, { rotation: Math.round(deg * 10) / 10 })
    }
  }

  const onPointerUp = () => {
    if (drag) endGesture()
    setDrag(null)
    setGuides({ v: false, h: false })
  }

  const selected = layers.find((l) => l.id === selectedLayerId)
  const margin = selected?.config.position ?? layers[0]?.config.position

  return (
    <div ref={containerRef} className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <div className="checkerboard relative shadow-2xl" style={{ width: box.w, height: box.h }}>
        {media && !fallback ? (
          <video
            key={media.id}
            ref={videoRef}
            src={convertFileSrc(media.path)}
            className="absolute inset-0 h-full w-full bg-black object-fill"
            muted={usePlayerStore.getState().muted}
            preload="auto"
            playsInline
            onLoadedMetadata={(e) => setPlayer({ duration: e.currentTarget.duration || media.durationSec })}
            onError={() => setPlayer({ fallback: true, playing: false })}
          />
        ) : null}
        {media && fallback ? (
          frameUrl ? (
            <img src={frameUrl} alt="" className="absolute inset-0 h-full w-full bg-black object-fill" draggable={false} />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-black text-subtle">
              {frameLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImageOff className="h-6 w-6" />}
            </div>
          )
        ) : null}
        {!media ? (
          <div className="absolute inset-0 flex items-end justify-start p-3 text-[11px] text-subtle">
            1920×1080 preview canvas — choose a video to preview on real footage
          </div>
        ) : null}

        <canvas
          ref={canvasRef}
          width={cw}
          height={ch}
          className="absolute inset-0 h-full w-full"
          style={{ opacity: overlayOpacity, cursor: drag ? 'grabbing' : 'default', touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          aria-label="Watermark preview. Drag layers to position them."
          role="img"
        />

        <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${cw} ${ch}`} preserveAspectRatio="none">
          {showSafeArea && margin ? (
            <rect
              x={(margin.marginX / 100) * cw}
              y={(margin.marginY / 100) * ch}
              width={cw * (1 - (2 * margin.marginX) / 100)}
              height={ch * (1 - (2 * margin.marginY) / 100)}
              fill="none"
              stroke="#A78BFA"
              strokeOpacity={0.45}
              strokeDasharray={`${handleR * 1.2} ${handleR}`}
              strokeWidth={handleR / 5}
            />
          ) : null}
          {guides.v ? <line x1={cw / 2} x2={cw / 2} y1={0} y2={ch} stroke="#F472B6" strokeWidth={handleR / 5} /> : null}
          {guides.h ? <line y1={ch / 2} y2={ch / 2} x1={0} x2={cw} stroke="#F472B6" strokeWidth={handleR / 5} /> : null}
          {selectedBox && rotateHandle && resizeHandle ? (
            <g>
              <polygon
                points={boxCorners(selectedBox)
                  .map(([x, y]) => `${x},${y}`)
                  .join(' ')}
                fill="none"
                stroke="#A78BFA"
                strokeWidth={handleR / 3.5}
              />
              <line
                x1={(boxCorners(selectedBox)[0][0] + boxCorners(selectedBox)[1][0]) / 2}
                y1={(boxCorners(selectedBox)[0][1] + boxCorners(selectedBox)[1][1]) / 2}
                x2={rotateHandle.x}
                y2={rotateHandle.y}
                stroke="#A78BFA"
                strokeWidth={handleR / 4}
              />
              <circle cx={rotateHandle.x} cy={rotateHandle.y} r={handleR} fill="#111827" stroke="#A78BFA" strokeWidth={handleR / 3.5} />
              <rect
                x={resizeHandle.x - handleR}
                y={resizeHandle.y - handleR}
                width={handleR * 2}
                height={handleR * 2}
                fill="#7C3AED"
                stroke="#F9FAFB"
                strokeWidth={handleR / 4}
              />
            </g>
          ) : null}
        </svg>
      </div>
    </div>
  )
}
