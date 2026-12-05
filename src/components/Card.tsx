import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useCoverColor } from '../lib/color'
import { useContextState, usePlayer } from '../store/player'
import type { CoverSpec } from '../types'
import { PlayButton } from './Buttons'
import { SpotifyIcon } from './ListenLinks'
import type { ResolvedContext } from './contexts'

/** Titled horizontal row of cards with scroll arrows (desktop) and swipe (touch). */
export function Shelf({
  title,
  subtitle,
  children,
  to,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  to?: string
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
    <section className="group/shelf mb-8 md:mb-10">
      <div className="mb-3 flex items-end justify-between gap-4 px-4 md:px-6">
        <div className="min-w-0">
          {subtitle && <div className="text-sm text-subdued">{subtitle}</div>}
          <h2 className="truncate text-xl font-bold tracking-tight md:text-2xl">
            {to ? (
              <Link to={to} className="hover:underline">
                {title}
              </Link>
            ) : (
              title
            )}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {to && (
            <Link to={to} className="text-sm font-semibold text-subdued hover:text-white hover:underline">
              Hiện tất cả
            </Link>
          )}
          <div className="hidden gap-1 md:flex">
            <ArrowButton label="Cuộn trái" disabled={edges.start} onClick={() => scrollBy(-1)}>
              <ChevronLeft size={18} />
            </ArrowButton>
            <ArrowButton label="Cuộn phải" disabled={edges.end} onClick={() => scrollBy(1)}>
              <ChevronRight size={18} />
            </ArrowButton>
          </div>
        </div>
      </div>
      <div
        ref={rowRef}
        onScroll={update}
        className="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-1 overflow-x-auto px-2 md:scroll-px-6 md:px-3"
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
      className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 transition hover:bg-white/20 disabled:opacity-30 disabled:hover:bg-white/10"
    >
      {children}
    </button>
  )
}

/** Album / artist / playlist card with a hover play button. */
export function ContextCard({ item, subtitle }: { item: ResolvedContext; subtitle?: string }) {
  const { playing } = useContextState(item.ctx.type, item.ctx.id)
  const playContextOrToggle = usePlayer((s) => s.playContextOrToggle)
  return (
    <Link
      to={item.to}
      className="group w-[42vw] max-w-[200px] shrink-0 snap-start rounded-xl p-2.5 transition-colors duration-300 hover:bg-white/[0.07] md:w-[188px] md:p-3"
    >
      <div className="relative mb-3">
        {item.cover(
          `aspect-square w-full shadow-card transition-transform duration-300 group-hover:scale-[1.02] ${
            item.round ? '' : 'rounded-lg'
          }`,
        )}
        <div
          className={`absolute right-2 bottom-2 transition-all duration-300 ${
            playing
              ? 'translate-y-0 opacity-100'
              : 'translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100'
          }`}
        >
          {item.ids.length > 0 && (
            <PlayButton
              playing={playing}
              external={item.external}
              onClick={() => playContextOrToggle(item.ids, item.ctx)}
              className="shadow-xl shadow-black/50"
            />
          )}
        </div>
      </div>
      <div className={`truncate font-semibold ${item.round ? 'text-center' : ''}`}>{item.title}</div>
      <div className={`mt-1 line-clamp-2 text-sm text-subdued ${item.round ? 'text-center' : ''}`}>
        {subtitle ?? item.subtitle}
      </div>
    </Link>
  )
}

/** Compact horizontal tile used in the greeting grid on the home page. */
export function QuickTile({ item }: { item: ResolvedContext }) {
  const { playing } = useContextState(item.ctx.type, item.ctx.id)
  const playContextOrToggle = usePlayer((s) => s.playContextOrToggle)
  return (
    <Link
      to={item.to}
      className="group flex h-14 items-center gap-3 overflow-hidden rounded-lg bg-white/[0.08] pr-2 backdrop-blur-sm transition-colors duration-300 hover:bg-white/[0.16] md:h-16 md:pr-3"
    >
      {item.cover('h-14 w-14 rounded-none shadow-lg md:h-16 md:w-16')}
      <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-snug font-bold md:text-[15px]">
        {item.title}
      </span>
      {item.ids.length > 0 && (
        <span className="hidden md:block">
          <PlayButton
            size="sm"
            external={item.external}
            playing={playing}
            onClick={() => playContextOrToggle(item.ids, item.ctx)}
            className={`shadow-lg transition-all duration-300 ${playing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
          />
        </span>
      )}
    </Link>
  )
}

/** Large featured banner: blurred artwork backdrop, cover, title and a play button. */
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
      className="grain relative isolate overflow-hidden rounded-2xl"
      style={{ background: `linear-gradient(120deg, ${color}, color-mix(in srgb, ${color} 30%, #0a0a0a))` }}
    >
      {cover.image && (
        <img
          src={cover.image}
          alt=""
          aria-hidden
          className="absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-40 blur-3xl"
        />
      )}
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center md:gap-8 md:p-8">
        <Link to={item.to} className="shrink-0 self-start">
          {item.cover('h-36 w-36 rounded-xl shadow-[0_12px_40px_rgba(0,0,0,0.55)] md:h-48 md:w-48')}
        </Link>
        <div className="min-w-0">
          <div className="text-xs font-bold tracking-[0.18em] text-white/70 uppercase">{eyebrow}</div>
          <Link to={item.to}>
            <h2 className="mt-2 line-clamp-2 text-3xl leading-tight font-extrabold tracking-tight hover:underline md:text-5xl">
              {item.title}
            </h2>
          </Link>
          <p className="mt-2 line-clamp-2 text-sm text-white/75 md:text-base">{description}</p>
          <div className="mt-5 flex items-center gap-3">
            {item.external ? (
              <button
                onClick={() => playContextOrToggle(item.ids, item.ctx)}
                className="flex items-center gap-2 rounded-full bg-[#1ed760] py-3 pr-6 pl-4 text-sm font-bold text-black transition hover:scale-105 active:scale-95"
              >
                <SpotifyIcon size={20} className="[&>circle]:fill-black [&>path]:stroke-[#1ed760]" />
                Nghe trên Spotify
              </button>
            ) : (
              <button
                onClick={() => playContextOrToggle(item.ids, item.ctx)}
                className="rounded-full bg-accent px-7 py-3 text-sm font-bold text-black transition hover:scale-105 hover:bg-accent-hover active:scale-95"
              >
                {playing ? 'Tạm dừng' : 'Phát ngay'}
              </button>
            )}
            <Link
              to={item.to}
              className="rounded-full border border-white/30 px-6 py-3 text-sm font-bold transition hover:scale-105 hover:border-white"
            >
              {moreLabel}
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Small rounded pill (genre filters, quick links). */
export function Chip({ to, active, children }: { to: string; active?: boolean; children: ReactNode }) {
  return (
    <Link
      to={to}
      className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-medium whitespace-nowrap transition-colors ${
        active ? 'bg-white text-black' : 'bg-white/[0.09] hover:bg-white/[0.16]'
      }`}
    >
      {children}
    </Link>
  )
}
