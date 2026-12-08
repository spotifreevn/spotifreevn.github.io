import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { formatTime } from '../lib/format'
import { t } from '../lib/i18n'

/** The part of the wave already played, with a soft edge at the playhead. */
const PLAYED_MASK = 'linear-gradient(90deg, #000 calc(var(--wave-p) - 8px), transparent calc(var(--wave-p) + 1px))'
/** About one bar per 6.5 px (2 px gaps included), between 24 and 84 bars. */
const barsFor = (width: number) => Math.max(24, Math.min(84, Math.round(width / 6.5)))

/**
 * A natural-looking, song-specific wave (0..1 per bar): quieter intro and outro, louder sections in
 * between, a little texture on top. Seeded by the song id, so it never changes between renders.
 */
function wavePattern(seed: string, BARS: number) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  const rand = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
  // Loudness of the song's sections: one control point every 8 bars, eased in between.
  const step = 8
  const n = Math.ceil(BARS / step) + 1
  const controls = Array.from({ length: n }, (_, k) =>
    k === 0 || k === n - 1 ? 0.3 : k === 1 || k === n - 2 ? 0.45 + 0.25 * rand() : 0.5 + 0.5 * rand(),
  )
  const raw = Array.from({ length: BARS }, (_, i) => {
    const k = Math.floor(i / step)
    const f = (1 - Math.cos(((i % step) / step) * Math.PI)) / 2
    const section = controls[k] * (1 - f) + controls[k + 1] * f
    return section * (0.6 + 0.4 * rand())
  })
  return raw.map((v, i) => {
    const s = (raw[i - 1] ?? v) * 0.2 + v * 0.6 + (raw[i + 1] ?? v) * 0.2
    return Math.max(0.14, Math.min(1, s * 1.15))
  })
}

/**
 * Song progress as a refined sound wave: rounded bars, the part already heard in an amber → sunset
 * gradient with a soft edge (and a slow sheen while playing), a small glowing seek handle, a light
 * that follows the pointer, and a time tooltip above it. Click or drag to seek; arrow keys skip 5 s,
 * Home/End jump to the start/end.
 */
export function WaveProgress({
  seed,
  currentTime,
  duration,
  onSeek,
  playing = false,
  times = true,
  className = '',
}: {
  seed: string
  currentTime: number
  duration: number
  onSeek: (tk: number) => void
  playing?: boolean
  /** Elapsed time on the left, length on the right. */
  times?: boolean
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  // As many bars as fit nicely: the wave stays crisp from phones to wide screens.
  const [count, setCount] = useState(64)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setCount(barsFor(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const bars = useMemo(() => wavePattern(seed || 'spotifree', count), [seed, count])
  const [hover, setHover] = useState<number | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  // Right after a seek the player still reports the old time for a moment: hold the new spot meanwhile.
  const [pending, setPending] = useState<number | null>(null)

  useEffect(() => {
    if (pending === null) return
    if (Math.abs(currentTime - pending) < 1.5) return setPending(null)
    const tk = setTimeout(() => setPending(null), 1500)
    return () => clearTimeout(tk)
  }, [currentTime, pending])
  useEffect(() => setPending(null), [seed])

  const seekTo = (tk: number) => {
    const to = Math.min(duration, Math.max(0, tk))
    setPending(to)
    onSeek(to)
  }
  const at = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
  }

  const time = drag !== null ? drag * duration : (pending ?? currentTime)
  const played = duration ? Math.min(1, time / duration) : 0
  const preview = drag ?? hover
  const loading = !!seed && !duration

  const onKey = (e: KeyboardEvent) => {
    if (!duration) return
    const keys: Record<string, number> = {
      ArrowRight: time + 5,
      ArrowUp: time + 5,
      ArrowLeft: time - 5,
      ArrowDown: time - 5,
      Home: 0,
      End: duration - 1,
    }
    if (!(e.key in keys)) return
    e.preventDefault()
    e.stopPropagation()
    seekTo(keys[e.key])
  }

  /**
   * The playhead and the pointer, given to each part that uses them (not to the whole wave: the bars inside
   * would then be restyled on every frame the playhead moves, which made the app slow to respond). No
   * gliding between updates either: it would keep the browser redrawing all the time, for a step of about
   * one pixel.
   */
  const vars = {
    '--wave-p': `${played * 100}%`,
    '--wave-h': `${(preview ?? 0) * 100}%`,
  } as CSSProperties
  // The bars' outline, for cutting the sheen to their shape (as wide as each bar plus its gap: close enough).
  const sheenMask = `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${bars.length} 100' preserveAspectRatio='none'>${bars
      .map((v, i) => `<rect x='${i}' y='${50 - v * 50}' width='1' height='${v * 100}'/>`)
      .join('')}</svg>`,
  )}")`
  // One gradient across the whole wave; each bar shows its own slice of it.
  const slice = (i: number) => `${(i / (count - 1)) * 100}% 0 / ${count * 100}% 100%`
  /** One layer of the wave; every layer has the same bars, only colour and mask differ. */
  const layer = (name: string, barClass: string, extra = '', style?: CSSProperties, barStyle?: (i: number) => CSSProperties) => (
    <div
      key={`${name}-${seed}`}
      aria-hidden
      className={`pointer-events-none absolute inset-0 flex items-center gap-[2px] ${extra}`}
      style={style}
    >
      {bars.map((v, i) => (
        <span
          key={i}
          className={`wave-bar min-w-px flex-1 rounded-full ${barClass}`}
          style={{ height: `${v * 100}%`, animationDelay: `${i * 6}ms`, ...barStyle?.(i) }}
        />
      ))}
    </div>
  )

  const slider = (
    <div
      role="slider"
      tabIndex={duration ? 0 : -1}
      aria-label={t('Tiến trình')}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(time)}
      aria-valuetext={`${formatTime(time)} / ${formatTime(duration || undefined)}`}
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
        seekTo(at(e) * duration)
        setDrag(null)
      }}
      onPointerCancel={() => setDrag(null)}
      className="group relative h-9 min-w-0 flex-1 cursor-pointer touch-none rounded-lg outline-none select-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      <div ref={ref} className="relative h-full">
        {/* Not played yet: soft charcoal, a touch brighter under the pointer; pulses while loading. */}
        {layer(
          'rest',
          'bg-[rgb(255_240_225/0.16)] transition-colors duration-200 group-hover:bg-[rgb(255_240_225/0.22)]',
          loading ? 'animate-pulse' : '',
        )}

        {/* From the playhead to the pointer: where a click would take the song. */}
        {preview !== null &&
          preview > played &&
          layer('preview', 'bg-[rgb(255_240_225/0.4)]', '', {
            ...vars,
            maskImage:
              'linear-gradient(90deg, transparent var(--wave-p), #000 var(--wave-p), #000 var(--wave-h), transparent var(--wave-h))',
          })}

        {/* Played: amber → sunset with a soft edge. */}
        {layer('played', '', '', { ...vars, maskImage: PLAYED_MASK }, (i) => ({
          background: `linear-gradient(90deg, #ffc35a, var(--color-accent) 45%, var(--color-accent-2)) ${slice(i)}`,
        }))}

        {/* …and a slow sheen sweeping across it while the song plays, cut to the bars' shape. */}
        {playing && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={{
              ...vars,
              maskImage: `${sheenMask}, ${PLAYED_MASK}`,
              maskSize: '100% 100%',
              maskRepeat: 'no-repeat',
              maskComposite: 'intersect',
              WebkitMaskComposite: 'source-in',
            }}
          >
            <div className="wave-sheen" />
          </div>
        )}

        {/* A light that follows the pointer. */}
        {hover !== null &&
          layer('spot', 'bg-white/40', '', { ...vars, maskImage: 'radial-gradient(44px 140% at var(--wave-h) 50%, #000, transparent)' })}

        {/* Seek handle: small and quiet at rest, larger under the pointer, brightest while dragging. */}
        {duration > 0 && (
          <span
            aria-hidden
            data-drag={drag !== null || undefined}
            style={{ ...vars, transition: 'scale 0.2s, box-shadow 0.2s' }}
            className={`wave-knob pointer-events-none absolute top-1/2 left-[var(--wave-p)] h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ${
              drag !== null
                ? 'scale-125 shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-accent)_35%,transparent),0_0_16px_3px_color-mix(in_srgb,var(--color-accent)_60%,transparent)]'
                : 'scale-75 shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-accent)_25%,transparent),0_0_10px_1px_color-mix(in_srgb,var(--color-accent)_40%,transparent)] group-hover:scale-110 group-focus-visible:scale-110'
            }`}
          />
        )}

        {/* Time under the pointer: a glass chip floating on the wave beside the pointer (it flips to the
            left near the end), so it never covers the controls above. */}
        {preview !== null && duration > 0 && (
          <span
            aria-hidden
            style={vars}
            className={`tooltip-in pointer-events-none absolute top-1/2 z-10 -translate-y-1/2 rounded-lg bg-popover/85 px-2 py-1 text-xs font-semibold text-white tabular-nums shadow-[0_8px_24px_-8px_rgba(0,0,0,0.9)] ring-1 ring-white/15 backdrop-blur-md ${
              preview > 0.82 ? 'right-[calc(100%-var(--wave-h)+12px)]' : 'left-[calc(var(--wave-h)+12px)]'
            }`}
          >
            {formatTime(preview * duration)}
          </span>
        )}
      </div>
    </div>
  )

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      {/* Fixed widths and tabular digits: the wave never shifts as the time ticks. */}
      {times && <span className="w-11 shrink-0 text-right text-[13px] font-semibold text-white/90 tabular-nums">{formatTime(time)}</span>}
      {slider}
      {times && <span className="w-11 shrink-0 text-[13px] text-white/45 tabular-nums">{formatTime(duration || undefined)}</span>}
    </div>
  )
}
