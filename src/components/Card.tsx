import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useCoverColor } from '../lib/color'
import { useContextState, usePlayer } from '../store/player'
import type { CoverSpec } from '../types'
import { PlayButton } from './Buttons'
import type { ResolvedContext } from './contexts'
import { t } from '../lib/i18n'

/** Titled horizontal row of cards with scroll arrows (desktop) and swipe (touch). */
export function Shelf({
  title,
  subtitle,
  children,
  to,
  chips,
  action,
  wrap = false,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  to?: string
  /** Filter chips under the title (e.g. Album / Đĩa đơn và EP). */
  chips?: ReactNode
  /** Button on the right instead of the "Xem tất cả" link. */
  action?: ReactNode
  /** Show every card in rows instead of one scrolling row. */
  wrap?: boolean
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: false })

  const update = () => {
    const el = rowRef.current
    if (!el) return
    setEdges({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8 })
  }

  useEffect(() => {
    update()
    const el = rowRef.current
    if (!el) return
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const scrollBy = (dir: 1 | -1) => {
    const el = rowRef.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' })
  }

  return (
    <section className="mb-9 md:mb-11">
      <div className="mb-3 flex items-end justify-between gap-4 px-4 md:px-7">
        <div className="min-w-0">
          {subtitle && <div className="mb-1 truncate text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">{subtitle}</div>}
          <h2 className="line-clamp-2 text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em] text-balance md:text-[26px]">
            {to ? (
              <Link to={to} className="transition hover:text-accent">
                {title}
              </Link>
            ) : (
              title
            )}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {action}
          {to && (
            <Link
              to={to}
              className="flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] font-semibold text-subdued transition hover:bg-white/[0.06] hover:text-white"
            >
              {t('Xem tất cả')} <ArrowRight size={14} />
            </Link>
          )}
          <div className={`hidden gap-1.5 ${wrap ? '' : 'md:flex'}`}>
            <ArrowButton label={t('Cuộn trái')} disabled={edges.start} onClick={() => scrollBy(-1)}>
              <ChevronLeft size={18} />
            </ArrowButton>
            <ArrowButton label={t('Cuộn phải')} disabled={edges.end} onClick={() => scrollBy(1)}>
              <ChevronRight size={18} />
            </ArrowButton>
          </div>
        </div>
      </div>
      {chips && <div className="no-scrollbar -mt-0.5 mb-2 flex gap-2 overflow-x-auto px-4 md:px-7">{chips}</div>}
      <div
        ref={rowRef}
        onScroll={update}
        className={
          wrap
            ? 'grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1 px-2 pt-1 pb-2 md:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] md:gap-2 md:px-4 [&>a]:w-auto [&>a]:max-w-none'
            : 'no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-1 overflow-x-auto px-2 pt-1 pb-2 md:scroll-px-7 md:gap-2 md:px-4'
        }
      >
        {children}
      </div>
    </section>
  )
}

function ArrowButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="glass-soft flex h-8 w-8 items-center justify-center rounded-full transition enabled:hover:bg-white/15 disabled:opacity-30"
    >
      {children}
    </button>
  )
}

/** Album / artist / playlist card: artwork that lifts on hover, with a play button. */
export function ContextCard({ item, subtitle }: { item: ResolvedContext; subtitle?: string }) {
  const { playing } = useContextState(item.ctx.type, item.ctx.id)
  const playContextOrToggle = usePlayer((s) => s.playContextOrToggle)
  const shape = item.round ? 'rounded-full' : 'rounded-xl'
  return (
    <Link
      to={item.to}
      className="group lift w-[42vw] max-w-[196px] shrink-0 snap-start rounded-2xl p-2.5 hover:bg-white/[0.06] md:w-[180px] md:p-3"
    >
      <div className="relative mb-3">
        {item.cover(`aspect-square w-full shadow-card ${shape}`)}
        <div className={`pointer-events-none absolute inset-0 ring-1 ring-white/10 ring-inset ${shape}`} />
        <div
          className={`absolute right-2 bottom-2 transition-all duration-300 ${
            playing ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0 group-hover:translate-y-0 group-hover:opacity-100'
          }`}
        >
          {item.ids.length > 0 && <PlayButton playing={playing} onClick={() => playContextOrToggle(item.ids, item.ctx)} />}
        </div>
      </div>
      <div className={`truncate text-[15px] font-semibold ${item.round ? 'text-center' : ''}`}>{item.title}</div>
      <div className={`mt-0.5 line-clamp-2 text-[13px] leading-snug text-subdued ${item.round ? 'text-center' : ''}`}>
        {subtitle ?? item.subtitle}
      </div>
    </Link>
  )
}

/** Compact tile for the "jump back in" grid on the home page. */
export function QuickTile({ item }: { item: ResolvedContext }) {
  const { playing } = useContextState(item.ctx.type, item.ctx.id)
  const playContextOrToggle = usePlayer((s) => s.playContextOrToggle)
  return (
    <Link
      to={item.to}
      className="group glass-soft flex h-[60px] items-center gap-3 overflow-hidden rounded-xl pr-2 transition hover:bg-white/[0.1] md:h-[68px] md:pr-3"
    >
      {item.cover(`h-[60px] w-[60px] shadow-lg md:h-[68px] md:w-[68px] ${item.round ? 'rounded-none' : 'rounded-none'}`)}
      <span className="line-clamp-2 min-w-0 flex-1 text-[13px] leading-snug font-bold md:text-[15px]">{item.title}</span>
      {item.ids.length > 0 && (
        <span className="hidden md:block">
          <PlayButton
            size="sm"
            playing={playing}
            onClick={() => playContextOrToggle(item.ids, item.ctx)}
            className={`transition-all duration-300 ${playing ? 'opacity-100' : 'scale-90 opacity-0 group-hover:scale-100 group-hover:opacity-100'}`}
          />
        </span>
      )}
    </Link>
  )
}

/** Magazine-style spotlight: blurred artwork, the artwork itself fading in from the right, big title. */
export function HeroBanner({
  item,
  cover,
  eyebrow,
  description,
  moreLabel = 'Xem album',
}: {
  item: ResolvedContext
  cover: CoverSpec
  eyebrow: string
  description: string
  moreLabel?: string
}) {
  const color = useCoverColor(cover)
  const { playing } = useContextState(item.ctx.type, item.ctx.id)
  const playContextOrToggle = usePlayer((s) => s.playContextOrToggle)

  return (
    <div
      className="lg-wash-card grain relative isolate overflow-hidden rounded-[28px] ring-1 ring-white/[0.07]"
      style={{
        background: `linear-gradient(115deg, color-mix(in srgb, ${color} 75%, var(--color-canvas)), var(--color-canvas) 85%)`,
        ['--wash' as string]: color,
      }}
    >
      {cover.image && (
        <>
          <img
            src={cover.image}
            alt=""
            aria-hidden
            className="lg-art-blur absolute inset-0 -z-20 h-full w-full scale-125 object-cover opacity-30 blur-3xl"
          />
          {/* Phones: the artwork fills the banner behind the text. */}
          <img
            src={cover.image}
            alt=""
            aria-hidden
            className="absolute inset-0 -z-10 h-full w-full object-cover opacity-45 [mask-image:linear-gradient(to_bottom,black,transparent_85%)] sm:hidden"
          />
          {/* Larger screens: the artwork itself, fading into the banner on its left edge. */}
          <img
            src={cover.image}
            alt=""
            aria-hidden
            className="absolute inset-y-0 right-0 -z-10 hidden h-full w-[52%] object-cover [mask-image:linear-gradient(to_left,black_45%,transparent)] sm:block"
          />
        </>
      )}
      <div className="flex min-h-[260px] flex-col justify-end gap-4 p-6 sm:max-w-[60%] md:min-h-[320px] md:p-10">
        <div className="flex w-fit items-center gap-2 rounded-full bg-black/30 px-3 py-1 text-[11px] font-bold tracking-[0.16em] text-white/85 uppercase backdrop-blur">
          <span className="bg-brand h-1.5 w-1.5 rounded-full" />
          {eyebrow}
        </div>
        <Link to={item.to}>
          <h2 className="line-clamp-2 text-4xl leading-[1.3] font-black tracking-[-0.01em] title-shadow hover:underline md:text-6xl xl:text-7xl">
            {item.title}
          </h2>
        </Link>
        <p className="line-clamp-2 text-sm text-white/75 md:text-base">{description}</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <button
            onClick={() => playContextOrToggle(item.ids, item.ctx)}
            className="bg-brand flex items-center gap-2 rounded-full py-3 pr-6 pl-5 text-sm font-bold text-on-accent shadow-glow transition hover:scale-[1.04] hover:brightness-110 active:scale-95"
          >
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            {playing ? t('Tạm dừng') : t('Phát ngay')}
          </button>
          <Link
            to={item.to}
            className="rounded-full bg-white/10 px-6 py-3 text-sm font-bold ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20"
          >
            {moreLabel}
          </Link>
        </div>
      </div>
    </div>
  )
}

/** Rounded pill (genre filters, quick links). */
export function Chip({ to, active, children }: { to: string; active?: boolean; children: ReactNode }) {
  return (
    <Link
      to={to}
      className={`shrink-0 rounded-full px-4 py-2 text-[13px] font-semibold whitespace-nowrap transition ${
        active ? 'bg-brand text-on-accent' : 'glass-soft text-white/90 hover:bg-white/[0.1]'
      }`}
    >
      {children}
    </Link>
  )
}

/** Genre / mood tile: the genre's color as a gradient, with its top artwork tilted in the corner. */
export function GenreTile({
  to,
  name,
  color,
  cover,
  count,
  className = '',
}: {
  to: string
  name: string
  color: string
  cover?: CoverSpec
  count?: string
  className?: string
}) {
  return (
    <Link
      to={to}
      className={`group lift relative isolate block overflow-hidden rounded-2xl p-4 ring-1 ring-white/10 ring-inset ${className}`}
      style={{ background: `linear-gradient(140deg, ${color}, color-mix(in srgb, ${color} 35%, var(--color-canvas)))` }}
    >
      <div className="relative z-10 text-lg leading-tight font-extrabold tracking-[-0.01em] md:text-xl">{name}</div>
      {count && <div className="relative z-10 mt-1 text-xs font-medium text-white/70">{count}</div>}
      {cover?.image && (
        <img
          src={cover.image}
          alt=""
          loading="lazy"
          className="absolute -right-4 -bottom-3 h-[62%] w-auto rotate-[22deg] rounded-lg shadow-[0_8px_24px_rgba(0,0,0,0.5)] transition-transform duration-500 group-hover:rotate-[14deg] group-hover:scale-110"
        />
      )}
    </Link>
  )
}
