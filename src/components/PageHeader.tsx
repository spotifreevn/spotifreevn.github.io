import type { ReactNode } from 'react'
import { useHeaderColor } from '../store/ui'

/** Big gradient header used by album, playlist, liked songs and local files pages. */
export function PageHeader({
  color,
  cover,
  kind,
  title,
  meta,
  onTitleClick,
}: {
  color: string
  cover: ReactNode
  kind: string
  title: string
  meta: ReactNode
  onTitleClick?: () => void
}) {
  useHeaderColor(color)
  const size =
    title.length > 28
      ? 'text-2xl md:text-4xl xl:text-5xl'
      : title.length > 14
        ? 'text-3xl md:text-5xl xl:text-6xl'
        : 'text-4xl md:text-6xl xl:text-8xl'
  return (
    <>
      <header
        className="flex flex-col gap-4 px-4 pt-16 pb-4 md:flex-row md:items-end md:gap-6 md:px-6 md:pt-24 md:pb-6"
        style={{ background: `linear-gradient(to bottom, ${color}, color-mix(in srgb, ${color} 55%, #121212))` }}
      >
        <div className="h-52 w-52 shrink-0 self-center shadow-[0_8px_40px_rgba(0,0,0,0.5)] md:h-40 md:w-40 md:self-auto xl:h-[232px] xl:w-[232px]">
          {cover}
        </div>
        <div className="min-w-0 pb-1">
          <div className="text-sm font-medium">{kind}</div>
          <h1
            onClick={onTitleClick}
            className={`my-2 line-clamp-2 leading-[1.05] font-black tracking-tighter ${size} ${onTitleClick ? 'cursor-pointer' : ''}`}
          >
            {title}
          </h1>
          <div className="flex flex-wrap items-center gap-1 text-sm text-white/80">{meta}</div>
        </div>
      </header>
    </>
  )
}

/** Row under the header holding the big play button and other actions. */
export function ActionBar({ color, children }: { color: string; children: ReactNode }) {
  return (
    <div style={{ background: `linear-gradient(to bottom, color-mix(in srgb, ${color} 35%, #121212), #121212 232px)` }}>
      <div className="flex items-center gap-6 px-4 py-4 md:px-6 md:py-6">{children}</div>
    </div>
  )
}

export function Dot() {
  return <span className="mx-0.5">•</span>
}
