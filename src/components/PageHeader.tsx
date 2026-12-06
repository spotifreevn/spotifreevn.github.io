import type { ReactNode } from 'react'
import { useHeaderColor } from '../store/ui'

/** Big header for album, playlist, liked songs and local files pages: blurred artwork + color wash. */
export function PageHeader({
  color,
  cover,
  kind,
  title,
  meta,
  backdrop,
  onTitleClick,
  titleNode,
}: {
  color: string
  cover: ReactNode
  kind: string
  title: string
  meta: ReactNode
  /** Image blurred behind the header. */
  backdrop?: string
  onTitleClick?: () => void
  /** Replaces the title, e.g. with a box to rename it. */
  titleNode?: ReactNode
}) {
  useHeaderColor(color)
  const size =
    title.length > 28
      ? 'text-3xl md:text-4xl xl:text-5xl'
      : title.length > 14
        ? 'text-4xl md:text-5xl xl:text-6xl'
        : 'text-5xl md:text-6xl xl:text-[88px]'
  return (
    <header
      className="grain relative isolate overflow-hidden transition-colors duration-700 md:rounded-t-[var(--radius-panel)]"
      style={{
        background: `linear-gradient(180deg, color-mix(in srgb, ${color} 85%, var(--color-canvas)), color-mix(in srgb, ${color} 30%, transparent))`,
      }}
    >
      {backdrop && (
        <img
          src={backdrop}
          alt=""
          aria-hidden
          className="absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-40 blur-3xl"
        />
      )}
      <div className="flex flex-col gap-5 px-4 pt-20 pb-6 md:flex-row md:items-end md:gap-8 md:px-7 md:pt-24 md:pb-8">
        <div className="fade-up h-56 w-56 shrink-0 self-center overflow-hidden rounded-2xl shadow-[0_24px_60px_-12px_rgba(0,0,0,0.7)] ring-1 ring-white/10 md:h-48 md:w-48 md:self-auto xl:h-[236px] xl:w-[236px]">
          {cover}
        </div>
        <div className="fade-up min-w-0 pb-1" style={{ animationDelay: '60ms' }}>
          <span className="inline-block rounded-full bg-black/25 px-3 py-1 text-[11px] font-bold tracking-[0.16em] uppercase backdrop-blur">
            {kind}
          </span>
          {titleNode ?? (
            <h1
              onClick={onTitleClick}
              className={`my-3 line-clamp-2 leading-[1.12] font-black tracking-[-0.02em] title-shadow ${size} ${onTitleClick ? 'cursor-pointer' : ''}`}
            >
              {title}
            </h1>
          )}
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-white/85">{meta}</div>
        </div>
      </div>
    </header>
  )
}

/** Row under the header holding the big play button and other actions. */
export function ActionBar({ color, children }: { color: string; children: ReactNode }) {
  return (
    <div style={{ background: `linear-gradient(to bottom, color-mix(in srgb, ${color} 22%, transparent), transparent 220px)` }}>
      <div className="flex items-center gap-4 px-4 py-5 md:gap-5 md:px-7 md:py-6">{children}</div>
    </div>
  )
}

export function Dot() {
  return <span className="text-white/40">•</span>
}
