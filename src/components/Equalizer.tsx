import { RotateCcw } from 'lucide-react'
import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { EQ_BANDS, EQ_MAX_DB, EQ_PRESETS, eqCurve, eqSupported } from '../lib/eq'
import { t } from '../lib/i18n'
import { useSettings } from '../store/settings'
import { Toggle } from './DisplaySettings'

const W = 320
const H = 150
const PAD_X = 18
const PAD_Y = 14
const F_MIN = 30
const F_MAX = 20000
const xOf = (hz: number) => PAD_X + ((Math.log10(hz) - Math.log10(F_MIN)) / (Math.log10(F_MAX) - Math.log10(F_MIN))) * (W - 2 * PAD_X)
const yOf = (db: number) => H / 2 - (db / EQ_MAX_DB) * (H / 2 - PAD_Y)
const dbAt = (y: number) => Math.max(-EQ_MAX_DB, Math.min(EQ_MAX_DB, Math.round(((H / 2 - y) / (H / 2 - PAD_Y)) * EQ_MAX_DB * 2) / 2))
const label = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : `${hz}`)

const FREQS = (() => {
  const n = 96
  const f = new Float32Array(n)
  for (let i = 0; i < n; i++) f[i] = F_MIN * Math.pow(F_MAX / F_MIN, i / (n - 1))
  return f
})()

/**
 * "Bộ chỉnh âm": six bands as dots on the sound's curve; drag a dot up or down (or use the arrow keys),
 * or pick a ready-made sound. Applies to Spotifree's songs and files from this computer.
 */
export function EqualizerSettings() {
  const { eqOn, eqGains, eqPreset, set } = useSettings()
  const svg = useRef<SVGSVGElement>(null)
  const dragging = useRef<number | null>(null)

  const path = useMemo(() => {
    const db = eqCurve(eqGains, FREQS)
    return Array.from(
      FREQS,
      (hz, i) => `${i ? 'L' : 'M'}${xOf(hz).toFixed(1)},${yOf(Math.max(-EQ_MAX_DB, Math.min(EQ_MAX_DB, db[i]))).toFixed(1)}`,
    ).join(' ')
  }, [eqGains])

  if (!eqSupported) return null

  const setBand = (i: number, db: number) => {
    if (eqGains[i] === db) return
    const next = [...eqGains]
    next[i] = db
    set({ eqGains: next, eqPreset: 'custom', eqOn: true })
  }
  const yFromEvent = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect()
    return ((e.clientY - r.top) / r.height) * H
  }
  const onDown = (i: number) => (e: PointerEvent<SVGGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragging.current = i
    setBand(i, dbAt(yFromEvent(e)))
  }
  const onMove = (e: PointerEvent<SVGGElement>) => {
    if (dragging.current !== null) setBand(dragging.current, dbAt(yFromEvent(e)))
  }
  const onKey = (i: number) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 3 : 0.5
    const v = eqGains[i]
    const next =
      e.key === 'ArrowUp' || e.key === 'ArrowRight'
        ? v + step
        : e.key === 'ArrowDown' || e.key === 'ArrowLeft'
          ? v - step
          : e.key === 'Home'
            ? 0
            : null
    if (next === null) return
    e.preventDefault()
    setBand(i, Math.max(-EQ_MAX_DB, Math.min(EQ_MAX_DB, next)))
  }

  return (
    <div className="mt-4 border-t border-white/[0.06] pt-3">
      <Toggle
        label={t('Bộ chỉnh âm')}
        hint={t('Chỉnh trầm, trung, bổng theo ý bạn. Áp dụng cho nhạc Spotifree và nhạc từ máy bạn.')}
        checked={eqOn}
        onChange={(v) => set({ eqOn: v })}
      />
      <div className={`transition-opacity ${eqOn ? '' : 'opacity-45'}`}>
        <div className="mt-1 flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('Kiểu âm thanh')}>
          {EQ_PRESETS.map((p) => (
            <button
              key={p.id}
              role="radio"
              aria-checked={eqOn && eqPreset === p.id}
              onClick={() => set({ eqGains: [...p.gains], eqPreset: p.id, eqOn: true })}
              className={`rounded-full px-3 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                eqOn && eqPreset === p.id
                  ? 'bg-accent text-on-accent'
                  : 'bg-white/[0.07] text-white/80 hover:bg-white/[0.13] hover:text-white'
              }`}
            >
              {t(p.name)}
            </button>
          ))}
        </div>

        <svg
          ref={svg}
          viewBox={`0 0 ${W} ${H + 16}`}
          className="mt-3 w-full touch-none overflow-visible select-none"
          role="group"
          aria-label={t('Bộ chỉnh âm')}
        >
          <defs>
            <linearGradient id="eq-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.35" />
              <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[-EQ_MAX_DB, -6, 0, 6, EQ_MAX_DB].map((db) => (
            <line
              key={db}
              x1={PAD_X}
              x2={W - PAD_X}
              y1={yOf(db)}
              y2={yOf(db)}
              stroke="white"
              strokeOpacity={db === 0 ? 0.22 : 0.07}
              strokeDasharray={db === 0 ? undefined : '3 4'}
            />
          ))}
          <path d={`${path} L${xOf(F_MAX)},${H} L${xOf(F_MIN)},${H} Z`} fill="url(#eq-fill)" />
          <path d={path} fill="none" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          {EQ_BANDS.map((hz, i) => (
            <g
              key={hz}
              role="slider"
              tabIndex={0}
              aria-label={t('{0} Hz', label(hz))}
              aria-valuemin={-EQ_MAX_DB}
              aria-valuemax={EQ_MAX_DB}
              aria-valuenow={eqGains[i]}
              aria-valuetext={`${eqGains[i] > 0 ? '+' : ''}${eqGains[i]} dB`}
              onPointerDown={onDown(i)}
              onPointerMove={onMove}
              onPointerUp={() => (dragging.current = null)}
              onPointerCancel={() => (dragging.current = null)}
              onKeyDown={onKey(i)}
              className="eq-dot cursor-ns-resize outline-none"
            >
              {/* Tall invisible strip: easy to grab anywhere above or below the dot. */}
              <rect x={xOf(hz) - 14} y={0} width={28} height={H} fill="transparent" />
              <circle cx={xOf(hz)} cy={yOf(eqGains[i])} r={7.5} fill="white" stroke="var(--color-accent)" strokeWidth="3" />
              <text x={xOf(hz)} y={H + 13} textAnchor="middle" fontSize="10" fontWeight="700" fill="white" fillOpacity="0.55">
                {label(hz)}
              </text>
            </g>
          ))}
        </svg>
        <div className="mt-1 flex items-center justify-between text-xs text-subdued">
          <span>{t('Kéo các chấm lên xuống để chỉnh')}</span>
          <button
            type="button"
            disabled={eqGains.every((g) => g === 0)}
            onClick={() => set({ eqGains: [0, 0, 0, 0, 0, 0], eqPreset: 'flat' })}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 font-bold whitespace-nowrap text-white/80 ring-1 ring-white/15 transition enabled:hover:bg-white/[0.08] enabled:hover:text-white disabled:opacity-40"
          >
            <RotateCcw size={12} /> {t('Đặt lại')}
          </button>
        </div>
      </div>
    </div>
  )
}
