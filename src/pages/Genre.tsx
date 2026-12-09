import { useMemo } from 'react'
import { useParams } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { Chip, ContextCard, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { Cover } from '../components/Cover'
import { ActionBar } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { albumsByGenre, artistsByGenre, wellKnownOnly, ccGenres, genreById, tracksByGenre, vnGenres } from '../data/catalog'
import { useContextState, usePlayer } from '../store/player'
import { useHeaderColor } from '../store/ui'
import NotFound from './NotFound'
import { t } from '../lib/i18n'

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
  const albumItems = genreAlbums.map((a) => resolve({ type: 'album', id: a.id, name: a.title })).filter((x): x is ResolvedContext => !!x)
  // The genre's known (verified) artists, not everyone credited on one of its songs; everyone when none is verified.
  const genreArtists = wellKnownOnly(artistsByGenre(id))
  const artistItems = genreArtists
    .map((a) => resolve({ type: 'artist', id: a.id, name: a.name }))
    .filter((x): x is ResolvedContext => !!x)
    // Here they're listed for this genre, even when most of their songs are in another one.
    .map((x) => ({ ...x, subtitle: t('Nghệ sĩ • {0}', genre.name) }))

  return (
    <div className="pb-10">
      <header
        className="lg-wash grain relative isolate min-h-[300px] overflow-hidden px-4 pt-24 pb-8 md:min-h-[360px] md:rounded-t-[var(--radius-panel)] md:px-7 md:pt-32"
        style={{
          background: `linear-gradient(150deg, ${genre.color}, color-mix(in srgb, ${genre.color} 30%, transparent) 80%)`,
          ['--wash' as string]: genre.color,
        }}
      >
        {/* Fan of album covers on the right, like a playlist cover collage. */}
        <div className="pointer-events-none absolute top-10 -right-10 hidden md:block">
          {genreAlbums.slice(0, 3).map((a, i) => (
            <div key={a.id} className="absolute" style={{ right: 40 + i * 110, top: i * 18, transform: `rotate(${(i - 1) * 8}deg)` }}>
              <Cover
                spec={a.cover}
                eager
                className="h-48 w-48 rounded-2xl shadow-[0_20px_50px_-10px_rgba(0,0,0,0.6)] ring-1 ring-white/10"
              />
            </div>
          ))}
        </div>
        <span className="relative inline-block rounded-full bg-black/25 px-3 py-1 text-[11px] font-bold tracking-[0.16em] uppercase backdrop-blur">
          {t('Thể loại')}
        </span>
        <h1 className="fade-up relative mt-3 max-w-[60%] text-5xl leading-[1.25] font-black tracking-[-0.01em] title-shadow md:text-7xl xl:text-[96px]">
          {genre.name}
        </h1>
        <div className="relative mt-3 text-sm text-white/85">
          {t('{0} nghệ sĩ • {1} bản phát hành • {2} bài hát', genreArtists.length, genreAlbums.length, tracks.length)}
        </div>
      </header>
      <ActionBar color={genre.color}>
        <PlayButton
          size="lg"
          playing={playing}
          onClick={() =>
            usePlayer.getState().playContextOrToggle(
              tracks.map((tk) => tk.id),
              context,
            )
          }
        />
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {/* Other genres with music in them. */}
          {(genre.group === 'vn' ? vnGenres : ccGenres)
            .filter((g) => g.id !== id)
            .map((g) => (
              <Chip key={g.id} to={`/genre/${g.id}`}>
                {g.name}
              </Chip>
            ))}
        </div>
      </ActionBar>
      <Shelf title={t('Nghệ sĩ')}>
        {artistItems.map((i) => (
          <ContextCard key={i.ctx.id} item={i} />
        ))}
      </Shelf>
      <Shelf title={t('Album & đĩa đơn')}>
        {albumItems.map((i) => (
          <ContextCard key={i.ctx.id} item={i} />
        ))}
      </Shelf>
      <h2 className="mb-2 px-4 text-2xl font-bold md:px-6">{t('Tất cả bài hát')}</h2>
      <TrackList rows={rows} context={context} />
    </div>
  )
}
