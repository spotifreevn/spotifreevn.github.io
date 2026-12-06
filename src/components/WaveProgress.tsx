import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { formatTime } from '../lib/format'
import { useSettings } from '../store/settings'

const POINTS = 72
const W = 1000
const H = 40
const MID = H / 2

/** Song-specific amplitudes in 0..1 (the same song always gets the same ribbon). */
function amplitudes(seed: string) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  const rand = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
  const a = 1 + rand() * 2
  const b = 3 + rand() * 4
  const phase = rand() * Math.PI * 2
  const raw = Array.from({ length: POINTS }, (_, i) => {
    const t = i / (POINTS - 1)
    const swell = 0.5 + 0.3 * Math.sin(t * Math.PI * 2 * a + phase) + 0.2 * Math.sin(t * Math.PI * 2 * b)
    return 0.6 * swell + 0.4 * rand()
  })
  return raw.map((v, i) => {
    const s = (raw[i - 1] ?? v) * 0.25 + v * 0.5 + (raw[i + 1] ?? v) * 0.25
    // Taper to a fine point at both ends, like a ribbon.
    const t = i / (POINTS - 1)
    const taper = Math.pow(Math.sin(Math.PI * t), 0.35)
    return Math.max(0.05, Math.min(0.9, (0.2 + s * 0.95) * taper))
  })
}

/** A closed, mirrored ribbon through the amplitudes (Catmull-Rom curves top and bottom). */
function ribbonPath(amps: number[]) {
  const pts = amps.map((a, i) => [(i / (amps.length - 1)) * W, MID - a * (MID - 2)] as const)
  const curve = (p: (readonly [number, number])[]) => {
    let d = ''
    for (let i = 0; i < p.length - 1; i++) {
      const p0 = p[i - 1] ?? p[i]
      const p1 = p[i]
      const p2 = p[i + 1]
      const p3 = p[i + 2] ?? p2
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
      d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(2)} ${c2[0].toFixed(1)},${c2[1].toFixed(2)} ${p2[0].toFixed(1)},${p2[1].toFixed(2)}`
    }
    return d
  }
  const top = pts
  const bottom = [...pts].reverse().map(([x, y]) => [x, H - y] as const)
  return `M${top[0][0]},${top[0][1]}${curve(top)} L${bottom[0][0]},${bottom[0][1]}${curve(bottom)} Z`
}

/**
 * Song progress as a silk ribbon: one smooth, mirrored wave that gently breathes while the song plays.
 * The part already heard glows in the brand gradient, a bright orb marks the playhead, a lighter fill
 * previews where a click would land (its time is shown by the parent via onPreview). Click or drag to
 * seek; arrow keys skip 5 seconds, Home/End go to the start/end.
 */
export function WaveProgress({
  seed,
  currentTime,
  duration,
  onSeek,
  onPreview,
  playing = false,
}: {
  seed: string
  currentTime: number
  duration: number
  onSeek: (t: number) => void
  /** The time under the pointer while hovering or dragging, null otherwise. */
  onPreview?: (t: number | null) => void
  /** While playing, the ribbon breathes. */
  playing?: boolean
}) {
  const gradId = useId().replace(/:/g, '')
  const reduceMotion = useSettings((s) => s.reduceMotion)
  const systemReduce = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, [])
  const { rest, breathe } = useMemo(() => {
    const amps = amplitudes(seed || 'spotifree')
    // The "breath": the same ribbon with a ripple running through it.
    const alt = amps.map((a, i) => Math.max(0.04, a * (0.72 + 0.4 * Math.sin(i * 0.45 + 1.3))))
    return { rest: ribbonPath(amps), breathe: ribbonPath(alt) }
  }, [seed])
  const animate = playing && !reduceMotion && !systemReduce

  const ref = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [drag, setDrag] = useState<number | null>(null)

  const at = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
  }
  const played = duration ? Math.min(1, (drag ?? currentTime / duration) || 0) : 0
  const preview = drag ?? hover
  useEffect(() => onPreview?.(preview !== null && duration ? preview * duration : null), [preview, duration, onPreview])

  const onKey = (e: KeyboardEvent) => {
    if (!duration) return
    const to =
      e.key === 'ArrowRight' || e.key === 'ArrowUp'
        ? currentTime + 5
        : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? currentTime - 5
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? duration - 1
              : null
    if (to === null) return
    e.preventDefault()
    e.stopPropagation()
    onSeek(Math.min(duration, Math.max(0, to)))
  }

  /** One layer of the ribbon, shown from the start up to `upTo` (0..1). */
  const layer = (fill: string, upTo: number, className = '') => (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden
      className={`pointer-events-none absolute inset-0 h-full w-full overflow-visible ${className}`}
      style={{ clipPath: `inset(-40% ${(1 - upTo) * 100}% -40% 0)` }}
    >
      <path d={rest} fill={fill}>
        {animate && (
          <animate
            attributeName="d"
            values={`${rest};${breathe};${rest}`}
            dur="2.6s"
            repeatCount="indefinite"
            calcMode="spline"
            keySplines="0.45 0 0.55 1;0.45 0 0.55 1"
          />
        )}
      </path>
    </svg>
  )

  return (
    <div
      role="slider"
      tabIndex={duration ? 0 : -1}
      aria-label="Tiến trình"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(currentTime)}
      aria-valuetext={`${formatTime(currentTime)} / ${formatTime(duration || undefined)}`}
      onKeyDown={onKey}
      onPointerMove={(e) => {
        const f = at(e)
        setHover(f)
        if (drag !== null) setDrag(f)
      }}
      onPointerLeave={() => setHover(null)}
      onPointerDown={(e) => {
        if (!duration) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setDrag(at(e))
      }}
      onPointerUp={(e) => {
        if (drag === null) return
        onSeek(at(e) * duration)
        setDrag(null)
      }}
      onPointerCancel={() => setDrag(null)}
      className="group relative h-10 flex-1 cursor-pointer touch-none rounded-full px-2 outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      <svg width="0" height="0" className="absolute" aria-hidden>
        <defs>
          <linearGradient id={gradId} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="var(--color-accent)" />
            <stop offset="1" stopColor="var(--color-accent-2)" />
          </linearGradient>
        </defs>
      </svg>

      <div ref={ref} className="relative h-full">
        {/* A hairline through the middle, so the length of the song is always visible. */}
        <span aria-hidden className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/10" />
        {layer('rgb(255 240 225 / 0.15)', 1)}
        {preview !== null && preview > played && layer('rgb(255 240 225 / 0.38)', preview)}
        {layer(`url(#${gradId})`, played, 'drop-shadow-[0_0_6px_color-mix(in_srgb,var(--color-accent)_55%,transparent)]')}

        {/* Where a click would land. */}
        {hover !== null && drag === null && (
          <span aria-hidden className="pointer-events-none absolute inset-y-1 w-px bg-white/50" style={{ left: `${hover * 100}%` }} />
        )}

        {/* Playhead: a beam of light and a glowing orb. */}
        {duration > 0 && (
          <>
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-[2px] -translate-x-1/2 bg-[linear-gradient(transparent,rgb(255_255_255/0.85),transparent)]"
              style={{ left: `${played * 100}%` }}
            />
            <span
              aria-hidden
              className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-accent)_30%,transparent),0_0_18px_4px_color-mix(in_srgb,var(--color-accent)_60%,transparent)] transition-transform duration-150 group-hover:scale-125 ${
                drag !== null ? 'scale-125' : ''
              }`}
              style={{ left: `${played * 100}%` }}
            />
          </>
        )}
      </div>
    </div>
  )
}
