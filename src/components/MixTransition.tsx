import { AudioWaveform } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { camelotCode, keyName } from '../lib/analysis'
import { useCoverColor } from '../lib/color'
import { useMix, type Mix } from '../store/player'
import { useSettings } from '../store/settings'
import { useTrack } from '../store/tracks'
import type { Track } from '../types'
import { Cover } from './Cover'
import { t } from '../lib/i18n'

const reducedMotion = () => useSettings.getState().reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches

/** The crossfade going into `trackId`, if one is playing right now. */
export function useMixInto(trackId: string | undefined) {
  return useMix((s) => (s.mix && s.mix.to === trackId ? s.mix : null))
}

/**
 * The big artwork of a now-playing view. During a crossfade, the song that's
 * ending drifts back and fades while the new one comes forward, and a stream of
 * light flows along a sound wave from one to the other: the two songs blending.
 */
export function MixCover({ track, className = '' }: { track: Track; className?: string }) {
  const mix = useMixInto(track.id)
  if (!mix) return <Cover spec={track.cover} eager className={className} />
  return <MixScene key={mix.startedAt} mix={mix} track={track} className={className} />
}

function MixScene({ mix, track, className }: { mix: Mix; track: Track; className: string }) {
  const from = useTrack(mix.from)
  const fromColor = useCoverColor(from?.cover)
  const toColor = useCoverColor(track.cover)
  const canvas = useRef<HTMLCanvasElement>(null)
  // The animation follows the real crossfade: it may have started before this view opened.
  // Measured once: recomputing it on every render would push a running animation forward.
  const [elapsed] = useState(() => Math.max(0, (Date.now() - mix.startedAt) / 1000))
  const reduce = reducedMotion()

  useEffect(() => {
    const c = canvas.current
    if (!c || reduce) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    let raf = 0
    const dots = Array.from({ length: 56 }, (_, i) => ({
      off: i / 56,
      size: 1.2 + Math.random() * 2.4,
      jitter: Math.random() * Math.PI * 2,
    }))
    const draw = () => {
      const dpr = window.devicePixelRatio || 1
      const w = c.clientWidth
      const h = c.clientHeight
      if (c.width !== Math.round(w * dpr)) c.width = Math.round(w * dpr)
      if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const tk = (Date.now() - mix.startedAt) / 1000
      const p = Math.min(1, tk / mix.seconds)
      // Fade the stream in and out with the crossfade.
      const env = Math.min(1, p / 0.12, (1 - p) / 0.18)
      if (env <= 0) return
      // From the old cover (upper left, drifting away) to the new one (centre).
      const x0 = w * 0.18
      const y0 = h * 0.3
      const x1 = w * 0.62
      const y1 = h * 0.58
      const at = (u: number, wobble = 0) => {
        const x = x0 + (x1 - x0) * u
        const y = y0 + (y1 - y0) * u
        const amp = Math.sin(u * Math.PI) * h * 0.07
        return [x, y + Math.sin(u * Math.PI * 3 - tk * 2.4 + wobble) * amp] as const
      }
      // The wave itself: a faint ribbon.
      const grad = ctx.createLinearGradient(x0, y0, x1, y1)
      grad.addColorStop(0, fromColor)
      grad.addColorStop(0.5, '#ffb547')
      grad.addColorStop(1, toColor)
      ctx.globalAlpha = 0.35 * env
      ctx.strokeStyle = grad
      ctx.lineWidth = 1.5
      ctx.beginPath()
      for (let i = 0; i <= 60; i++) {
        const [x, y] = at(i / 60)
        if (i) ctx.lineTo(x, y)
        else ctx.moveTo(x, y)
      }
      ctx.stroke()
      // Light flowing along it, from the old song to the new.
      ctx.shadowBlur = 10
      for (const d of dots) {
        const u = (d.off + tk * 0.16) % 1
        const [x, y] = at(u, Math.sin(d.jitter + tk) * 0.6)
        ctx.globalAlpha = env * Math.sin(u * Math.PI) * 0.95
        ctx.fillStyle = u < 0.5 ? '#ffd59a' : '#ffb547'
        ctx.shadowColor = '#ff8a3d'
        ctx.beginPath()
        ctx.arc(x, y, d.size * (0.6 + 0.6 * Math.sin(u * Math.PI)), 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.shadowBlur = 0
      ctx.globalAlpha = 1
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [mix, fromColor, toColor, reduce])

  const timing = { animationDuration: `${mix.seconds}s`, animationDelay: `-${elapsed}s` }
  return (
    <div
      className={`relative isolate ${className}`}
      style={{ background: 'transparent', boxShadow: 'none' }}
      aria-label={t('Đang hòa trộn hai bài')}
    >
      {from && (
        <div className={`absolute inset-0 overflow-hidden rounded-[inherit] ${reduce ? 'mix-out-simple' : 'mix-out'}`} style={timing}>
          <Cover spec={from.cover} eager className="h-full w-full rounded-none" />
        </div>
      )}
      <canvas ref={canvas} aria-hidden className="pointer-events-none absolute -inset-[12%] z-30 h-[124%] w-[124%]" />
      <div
        className={`absolute inset-0 z-20 overflow-hidden rounded-[inherit] shadow-[0_24px_60px_rgba(0,0,0,0.55)] ${reduce ? 'mix-in-simple' : 'mix-in'}`}
        style={timing}
      >
        <Cover spec={track.cover} eager className="h-full w-full rounded-none" />
      </div>
    </div>
  )
}

/**
 * "Đang hòa trộn" while a crossfade plays, with what the analysis found: whether the
 * keys blend and the tempos (e.g. "Hợp tông · Am → C · 96 → 100 BPM").
 */
export function MixBadge({ trackId, className = '' }: { trackId: string; className?: string }) {
  const mix = useMixInto(trackId)
  if (!mix) return null
  const i = mix.info
  return (
    <div
      className={`mix-badge inline-flex max-w-full items-center gap-2 rounded-full bg-black/35 py-1.5 pr-3.5 pl-2 text-xs font-semibold text-white/90 ring-1 ring-white/15 backdrop-blur-md ${className}`}
    >
      <span className="bg-brand flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-on-accent">
        <AudioWaveform size={14} />
      </span>
      <span className="shrink-0 font-bold text-accent">{t('Đang hòa trộn')}</span>
      {i && (
        <span className="truncate text-white/75">
          {i.label} ·{' '}
          <span title={`${camelotCode(i.from.key)} → ${camelotCode(i.to.key)}`}>
            {keyName(i.from.key)} → {keyName(i.to.key)}
          </span>{' '}
          · <span className="tabular-nums">{i.from.bpm === i.to.bpm ? i.to.bpm : `${i.from.bpm} → ${i.to.bpm}`} BPM</span>
        </span>
      )}
    </div>
  )
}
