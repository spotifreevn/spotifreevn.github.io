import { useMemo } from 'react'
import { useParams } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { ActionBar } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { albums, genreById, tracksByGenre } from '../data/catalog'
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
  const albumItems = albums
    .filter((a) => a.genre === id)
    .map((a) => resolve({ type: 'album', id: a.id, name: a.title }))
    .filter((x): x is ResolvedContext => !!x)

  return (
    <div className="pb-10">
      <header className="px-6 pt-28 pb-8" style={{ background: `linear-gradient(${genre.color}, ${genre.color}99)` }}>
        <h1 className="text-6xl font-black tracking-tighter xl:text-8xl">{genre.name}</h1>
      </header>
      <ActionBar color={genre.color}>
        <PlayButton
          size="lg"
          playing={playing}
          onClick={() => usePlayer.getState().playContextOrToggle(tracks.map((t) => t.id), context)}
        />
      </ActionBar>
      <div className="px-3">
        <Shelf title="Album">
          {albumItems.map((i) => (
            <ContextCard key={i.ctx.id} item={i} />
          ))}
        </Shelf>
      </div>
      <h2 className="mb-2 px-6 text-2xl font-bold">Bài hát</h2>
      <TrackList rows={rows} context={context} />
    </div>
  )
}
