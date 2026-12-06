import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { formatTime } from '../lib/format'

const BARS = 64

/** A smooth, song-specific bar pattern (the same song always gets the same "wave"). */
function wavePattern(seed: string) {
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
  const raw = Array.from({ length: BARS }, (_, i) => {
    const t = i / BARS
    // A gentle intro and outro, a fuller middle, plus a little texture.
    const envelope = Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.85)) * 0.55 + 0.45
    const swell = 0.5 + 0.3 * Math.sin(t * Math.PI * 2 * a + phase) + 0.2 * Math.sin(t * Math.PI * 2 * b)
    return envelope * (0.55 * swell + 0.45 * rand())
  })
  // Smooth neighbours so it reads as a wave, not noise.
  return raw.map((v, i) => {
    const s = (raw[i - 1] ?? v) * 0.25 + v * 0.5 + (raw[i + 1] ?? v) * 0.25
    return Math.max(0.16, Math.min(1, s * 1.25))
  })
}

/**
 * Song progress drawn as a sound wave: played bars in the brand gradient, a glowing playhead, a preview
 * of where a click would land (its time is shown by the parent via onPreview), drag to seek, arrow keys to skip 5 seconds.
 */
export function WaveProgress({
  seed,
  currentTime,
  duration,
  onSeek,
  onPreview,
}: {
  seed: string
  currentTime: number
  duration: number
  onSeek: (t: number) => void
  /** The time under the pointer while hovering or dragging, null otherwise. */
  onPreview?: (t: number | null) => void
}) {
  const bars = useMemo(() => wavePattern(seed || 'spotifree'), [seed])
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

  return (
    <div
      ref={ref}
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
      className="group relative flex h-8 flex-1 cursor-pointer touch-none items-center gap-[3px] rounded-md outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      {bars.map((v, i) => {
        const mid = (i + 0.5) / BARS
        const state = mid <= played ? 'played' : preview !== null && mid <= preview ? 'preview' : 'rest'
        return (
          <span
            key={i}
            className={`flex-1 rounded-full transition-[background-color,height] duration-200 ${
              state === 'played' ? '' : state === 'preview' ? 'bg-white/45' : 'bg-white/[0.16] group-hover:bg-white/[0.22]'
            }`}
            style={{
              height: `${Math.round(v * 100)}%`,
              // One gradient across the whole wave, so each played bar shows its own slice of it.
              background:
                state === 'played'
                  ? `linear-gradient(90deg, var(--color-accent), var(--color-accent-2)) ${(i / (BARS - 1)) * 100}% 0 / ${BARS * 100}% 100%`
                  : undefined,
            }}
          />
        )
      })}

      {/* Playhead: a bright line with a soft glow. */}
      {duration > 0 && (
        <span
          aria-hidden
          className="pointer-events-none absolute -top-0.5 -bottom-0.5 w-[3px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_12px_2px_color-mix(in_srgb,var(--color-accent)_70%,transparent)]"
          style={{ left: `${played * 100}%` }}
        />
      )}
    </div>
  )
}
