import { useMemo } from 'react'
import { Chip, ContextCard, HeroBanner, QuickTile, Shelf } from '../components/Card'
import { LIKED_CONTEXT, useResolveContext, type ResolvedContext } from '../components/contexts'
import { albumsByGenre, artistById, artists, featuredAlbums, genres } from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { greeting } from '../lib/format'
import { useLibrary } from '../store/library'
import { useHeaderColor } from '../store/ui'
import type { PlayContext } from '../types'

/** Changes once a day, so the home page feels fresh without reshuffling on every visit. */
const dayIndex = Math.floor(Date.now() / 86_400_000)

export default function Home() {
  const resolve = useResolveContext()
  const recent = useLibrary((s) => s.recent)
  const playlists = useLibrary((s) => s.playlists)

  const hero = featuredAlbums[dayIndex % featuredAlbums.length]
  const heroColor = useCoverColor(hero?.cover)
  useHeaderColor(heroColor)

  const resolveAll = (list: PlayContext[]) => list.map(resolve).filter((x): x is ResolvedContext => !!x)
  const albumCtx = (id: string, name: string): PlayContext => ({ type: 'album', id, name })

  const quick = useMemo(() => {
    const seen = new Set<string>()
    const all: PlayContext[] = [
      LIKED_CONTEXT,
      ...recent,
      ...playlists.map((p) => ({ type: 'playlist' as const, id: p.id, name: p.name })),
      ...featuredAlbums.slice(1, 9).map((a) => albumCtx(a.id, a.title)),
    ]
    return all
      .filter((c) => {
        const key = `${c.type}:${c.id}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .slice(0, 8)
  }, [recent, playlists])

  // Rotate artists daily too.
  const artistRow = useMemo(() => {
    const start = dayIndex % artists.length
    return [...artists.slice(start), ...artists.slice(0, start)].slice(0, 12)
  }, [])

  const heroItem = hero ? resolve(albumCtx(hero.id, hero.title)) : null

  return (
    <div className="relative pb-6">
      {/* Color wash behind the top of the page, taken from the featured album. */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] transition-colors duration-700"
        style={{ background: `linear-gradient(to bottom, ${heroColor}, transparent)` }}
      />

      <div className="relative px-4 pt-16 md:px-6 md:pt-20">
        <div className="mb-5 flex items-center justify-between gap-4">
          <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">{greeting()}</h1>
        </div>

        <div className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
          <Chip to="/" active>
            Tất cả
          </Chip>
          {genres.map((g) => (
            <Chip key={g.id} to={`/genre/${g.id}`}>
              {g.name}
            </Chip>
          ))}
        </div>

        {heroItem && hero && (
          <div className="mb-8">
            <HeroBanner
              item={heroItem}
              cover={hero.cover}
              eyebrow="Nổi bật hôm nay"
              description={`${hero.type} của ${artistById[hero.artistId].name} • ${hero.trackIds.length} bài hát`}
            />
          </div>
        )}

        <div className="mb-10 grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-3 2xl:grid-cols-4">
          {resolveAll(quick).map((item) => (
            <QuickTile key={`${item.ctx.type}:${item.ctx.id}`} item={item} />
          ))}
        </div>
      </div>

      <div className="relative">
        {recent.length > 0 && (
          <Shelf title="Nghe gần đây">
            {resolveAll(recent.slice(0, 12)).map((item) => (
              <ContextCard key={`${item.ctx.type}:${item.ctx.id}`} item={item} />
            ))}
          </Shelf>
        )}

        <Shelf title="Dành cho bạn" subtitle="Mix theo thể loại">
          {resolveAll(genres.map((g) => ({ type: 'genre', id: g.id, name: `Mix ${g.name}` }))).map((item) => (
            <ContextCard key={item.ctx.id} item={item} />
          ))}
        </Shelf>

        <Shelf title="Album nổi bật">
          {resolveAll(featuredAlbums.map((a) => albumCtx(a.id, a.title))).map((item) => (
            <ContextCard key={item.ctx.id} item={item} />
          ))}
        </Shelf>

        <Shelf title="Nghệ sĩ bạn có thể thích">
          {resolveAll(artistRow.map((a) => ({ type: 'artist', id: a.id, name: a.name }))).map((item) => (
            <ContextCard key={item.ctx.id} item={item} />
          ))}
        </Shelf>

        {genres.map((g) => {
          const items = resolveAll(albumsByGenre(g.id).slice(0, 12).map((a) => albumCtx(a.id, a.title)))
          if (items.length < 3) return null
          return (
            <Shelf key={g.id} title={g.name} to={`/genre/${g.id}`}>
              {items.map((item) => (
                <ContextCard key={item.ctx.id} item={item} />
              ))}
            </Shelf>
          )
        })}

        <Credits />
      </div>
    </div>
  )
}

export function Credits() {
  return (
    <footer className="mx-4 mt-4 border-t border-white/10 pt-6 text-xs leading-relaxed text-subdued md:mx-6">
      Toàn bộ nhạc trên Spotifree là nhạc thật của các nghệ sĩ độc lập trên{' '}
      <a href="https://www.jamendo.com" target="_blank" rel="noreferrer" className="underline hover:text-white">
        Jamendo
      </a>
      , phát hành theo giấy phép{' '}
      <a href="https://creativecommons.org/licenses/" target="_blank" rel="noreferrer" className="underline hover:text-white">
        Creative Commons
      </a>{' '}
      và được tìm qua{' '}
      <a href="https://openverse.org" target="_blank" rel="noreferrer" className="underline hover:text-white">
        Openverse
      </a>
      . Giấy phép và nguồn của từng bài có trong khung "Đang phát".
    </footer>
  )
}
