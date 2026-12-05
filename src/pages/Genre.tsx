import { isExternal } from '../lib/external'
import { useMemo } from 'react'
import { useParams } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { Chip, ContextCard, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { Cover } from '../components/Cover'
import { ActionBar } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { albumsByGenre, artistsByGenre, genreById, genres, tracksByGenre, catalogTrackById } from '../data/catalog'
import { useContextState, usePlayer } from '../store/player'
import { useHeaderColor } from '../store/ui'
import NotFound from './NotFound'

export default function GenrePage() {
  const { id = '' } = useParams()
  const genre = genreById[id]
  const resolve = useResolveContext()
  const { playing } = useContextState('genre', id)
  const tracks = useMemo(() => (genre ? tracksByGenre(genre.id) : []), [genre])
  const rows = useMemo(() => tracks.map((track) => ({ track })), [tracks])
  useHeaderColor(genre?.color ?? null)

  if (!genre) return <NotFound />
  const context = { type: 'genre' as const, id, name: `Mix ${genre.name}` }
  const genreAlbums = albumsByGenre(id)
  const albumItems = genreAlbums
    .map((a) => resolve({ type: 'album', id: a.id, name: a.title }))
    .filter((x): x is ResolvedContext => !!x)
  const artistItems = artistsByGenre(id)
    .map((a) => resolve({ type: 'artist', id: a.id, name: a.name }))
    .filter((x): x is ResolvedContext => !!x)

  return (
    <div className="pb-10">
      <header
        className="grain relative isolate overflow-hidden px-4 pt-20 pb-8 md:px-6 md:pt-28"
        style={{ background: `linear-gradient(to bottom, ${genre.color}, color-mix(in srgb, ${genre.color} 40%, #121212))` }}
      >
        {/* Fan of album covers on the right, like a playlist cover collage. */}
        <div className="pointer-events-none absolute top-10 -right-10 hidden md:block">
          {genreAlbums.slice(0, 3).map((a, i) => (
            <div
              key={a.id}
              className="absolute"
              style={{ right: 40 + i * 110, top: i * 18, transform: `rotate(${(i - 1) * 8}deg)` }}
            >
              <Cover spec={a.cover} eager className="h-44 w-44 shadow-[0_12px_40px_rgba(0,0,0,0.5)]" />
            </div>
          ))}
        </div>
        <div className="relative text-sm font-semibold">Thể loại</div>
        <h1 className="relative mt-2 text-5xl font-extrabold tracking-tighter md:text-7xl xl:text-8xl">{genre.name}</h1>
        <div className="relative mt-3 text-sm text-white/85">
          {artistItems.length} nghệ sĩ • {genreAlbums.length} bản phát hành • {tracks.length} bài hát
        </div>
      </header>
      <ActionBar color={genre.color}>
        <PlayButton
          size="lg"
          external={isExternal(catalogTrackById[tracks[0]?.id ?? ''])}
          playing={playing}
          onClick={() => usePlayer.getState().playContextOrToggle(tracks.map((t) => t.id), context)}
        />
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {genres
            .filter((g) => g.id !== id && g.group === genre.group)
            .map((g) => (
              <Chip key={g.id} to={`/genre/${g.id}`}>
                {g.name}
              </Chip>
            ))}
        </div>
      </ActionBar>
      <Shelf title="Nghệ sĩ">
        {artistItems.map((i) => (
          <ContextCard key={i.ctx.id} item={i} />
        ))}
      </Shelf>
      <Shelf title="Album & đĩa đơn">
        {albumItems.map((i) => (
          <ContextCard key={i.ctx.id} item={i} />
        ))}
      </Shelf>
      <h2 className="mb-2 px-4 text-2xl font-bold md:px-6">Tất cả bài hát</h2>
      <TrackList rows={rows} context={context} />
    </div>
  )
}
