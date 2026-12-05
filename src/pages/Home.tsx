import { useMemo } from 'react'
import { ContextCard, QuickTile, Shelf } from '../components/Card'
import { LIKED_CONTEXT, useResolveContext, type ResolvedContext } from '../components/contexts'
import { albums, artists, genres } from '../data/catalog'
import { greeting } from '../lib/format'
import { useLibrary } from '../store/library'
import { useHeaderColor } from '../store/ui'
import type { PlayContext } from '../types'

export default function Home() {
  const resolve = useResolveContext()
  const recent = useLibrary((s) => s.recent)
  const playlists = useLibrary((s) => s.playlists)
  useHeaderColor('#1d4a3f')

  const resolveAll = (list: PlayContext[]) => list.map(resolve).filter((x): x is ResolvedContext => !!x)

  const quick = useMemo(() => {
    const seen = new Set<string>()
    const all: PlayContext[] = [
      LIKED_CONTEXT,
      ...recent,
      ...playlists.map((p) => ({ type: 'playlist' as const, id: p.id, name: p.name })),
      ...albums.slice(0, 6).map((a) => ({ type: 'album' as const, id: a.id, name: a.title })),
    ]
    return all.filter((c) => {
      const key = `${c.type}:${c.id}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recent, playlists]).slice(0, 8)

  const newReleases = [...albums].sort((a, b) => b.year - a.year)
  const topArtists = [...artists].sort((a, b) => b.monthlyListeners - a.monthlyListeners)

  return (
    <div className="pb-10" style={{ background: 'linear-gradient(to bottom, #1d4a3f 0, #121212 320px)' }}>
      <div className="px-4 pt-16 md:px-6 md:pt-20">
        <h1 className="mb-4 text-2xl font-bold tracking-tight md:mb-6 md:text-3xl">{greeting()}</h1>
        <div className="mb-8 grid grid-cols-2 gap-2 md:mb-10 md:gap-3 2xl:grid-cols-4">
          {resolveAll(quick).map((item) => (
            <QuickTile key={`${item.ctx.type}:${item.ctx.id}`} item={item} />
          ))}
        </div>
      </div>

      <div className="px-1 md:px-3">
        {recent.length > 0 && (
          <Shelf title="Nghe gần đây">
            {resolveAll(recent.slice(0, 6)).map((item) => (
              <ContextCard key={`${item.ctx.type}:${item.ctx.id}`} item={item} />
            ))}
          </Shelf>
        )}

        <Shelf title="Album và đĩa đơn mới">
          {resolveAll(newReleases.map((a) => ({ type: 'album', id: a.id, name: a.title }))).map((item) => (
            <ContextCard key={item.ctx.id} item={item} />
          ))}
        </Shelf>

        <Shelf title="Nghệ sĩ nổi bật">
          {resolveAll(topArtists.map((a) => ({ type: 'artist', id: a.id, name: a.name }))).map((item) => (
            <ContextCard key={item.ctx.id} item={item} />
          ))}
        </Shelf>

        <Shelf title="Dành cho bạn">
          {resolveAll(genres.map((g) => ({ type: 'genre', id: g.id, name: `Mix ${g.name}` }))).map((item) => (
            <ContextCard key={item.ctx.id} item={item} />
          ))}
        </Shelf>
      </div>
    </div>
  )
}
