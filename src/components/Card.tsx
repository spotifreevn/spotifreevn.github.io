import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { usePlayer, useContextState } from '../store/player'
import { PlayButton } from './Buttons'
import type { ResolvedContext } from './contexts'

export function Shelf({ title, children, to }: { title: string; children: ReactNode; to?: string }) {
  return (
    <section className="mb-8">
      <div className="mb-2 flex items-end justify-between px-3">
        <h2 className="text-xl font-bold tracking-tight md:text-2xl">
          {to ? (
            <Link to={to} className="hover:underline">
              {title}
            </Link>
          ) : (
            title
          )}
        </h2>
      </div>
      <div className="scroll-area flex overflow-x-auto md:grid md:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] md:overflow-visible">
        {children}
      </div>
    </section>
  )
}

/** Album / artist / playlist card with a hover play button. */
export function ContextCard({ item, subtitle }: { item: ResolvedContext; subtitle?: string }) {
  const { playing } = useContextState(item.ctx.type, item.ctx.id)
  const playContextOrToggle = usePlayer((s) => s.playContextOrToggle)
  return (
    <Link
      to={item.to}
      className="group w-[150px] shrink-0 rounded-md p-3 transition-colors hover:bg-white/[0.07] md:w-auto"
    >
      <div className="relative mb-3">
        {item.cover(`aspect-square w-full shadow-lg shadow-black/40 ${item.round ? '' : 'rounded-md'}`)}
        <div
          className={`absolute right-2 bottom-2 transition-all duration-200 ${
            playing ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100'
          }`}
        >
          {item.ids.length > 0 && (
            <PlayButton
              playing={playing}
              onClick={() => playContextOrToggle(item.ids, item.ctx)}
              className="shadow-xl shadow-black/50"
            />
          )}
        </div>
      </div>
      <div className="truncate font-semibold">{item.title}</div>
      <div className="mt-1 line-clamp-2 text-sm text-subdued">{subtitle ?? item.subtitle}</div>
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
      className="group flex h-14 items-center gap-2 overflow-hidden rounded-md bg-white/10 pr-2 transition-colors hover:bg-white/20 md:h-16 md:gap-3 md:pr-3"
    >
      {item.cover('h-14 w-14 rounded-none shadow-lg md:h-16 md:w-16')}
      <span className="line-clamp-2 min-w-0 flex-1 text-sm font-bold md:line-clamp-1 md:text-base">{item.title}</span>
      {item.ids.length > 0 && (
        <span className="hidden md:block">
          <PlayButton
            size="sm"
            playing={playing}
            onClick={() => playContextOrToggle(item.ids, item.ctx)}
            className={`shadow-lg transition-opacity ${playing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
          />
        </span>
      )}
    </Link>
  )
}
