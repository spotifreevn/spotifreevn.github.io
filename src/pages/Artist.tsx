import { isExternal } from '../lib/external'
import { ExternalLink } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { OutlineButton, PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { Cover } from '../components/Cover'
import { ActionBar } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { albumsByArtist, artistById, artistsByGenre, genreById, tracksByArtist, catalogTrackById } from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { toast, useHeaderColor } from '../store/ui'
import NotFound from './NotFound'

export default function ArtistPage() {
  const { id = '' } = useParams()
  const artist = artistById[id]
  const following = useLibrary((s) => s.followedArtists.includes(id))
  const { playing } = useContextState('artist', id)
  const resolve = useResolveContext()
  const [expanded, setExpanded] = useState(false)
  const all = useMemo(() => tracksByArtist(id), [id])
  const rows = useMemo(() => all.slice(0, expanded ? 50 : 5).map((track) => ({ track })), [all, expanded])
  const color = useCoverColor(artist?.cover)
  useHeaderColor(color)

  if (!artist) return <NotFound />
  const context = { type: 'artist' as const, id, name: artist.name }
  const discography = albumsByArtist(id).flatMap((a) => {
    const item = resolve({ type: 'album', id: a.id, name: a.title })
    return item ? [{ item, subtitle: `${a.type} • ${a.trackIds.length} bài hát` }] : []
  })
  const related = artistsByGenre(artist.genre)
    .filter((a) => a.id !== id)
    .map((a) => resolve({ type: 'artist', id: a.id, name: a.name }))
    .filter((x): x is ResolvedContext => !!x)
  const genre = genreById[artist.genre]

  return (
    <div className="pb-10">
      <header
        className="grain relative isolate flex min-h-[300px] items-end overflow-hidden md:min-h-[360px]"
        style={{ background: `linear-gradient(to bottom, ${color}, color-mix(in srgb, ${color} 40%, #121212))` }}
      >
        {artist.cover.image && (
          <img
            src={artist.cover.image}
            alt=""
            aria-hidden
            className="absolute inset-0 -z-10 h-full w-full scale-110 object-cover opacity-40 blur-2xl"
          />
        )}
        <div className="flex w-full flex-col items-center gap-5 px-4 pt-20 pb-6 md:flex-row md:items-end md:gap-7 md:px-6">
          <Cover
            spec={artist.cover}
            round
            eager
            className="h-40 w-40 shadow-[0_12px_48px_rgba(0,0,0,0.6)] md:h-52 md:w-52"
          />
          <div className="min-w-0 text-center md:text-left">
            <div className="text-sm font-semibold">Nghệ sĩ{genre && ` • ${genre.name}`}</div>
            <h1 className="my-2 text-5xl leading-none font-extrabold tracking-tighter md:text-7xl xl:text-8xl">
              {artist.name}
            </h1>
            <div className="text-sm text-white/80">
              {all.length} bài hát • {discography.length} bản phát hành
            </div>
          </div>
        </div>
      </header>

      <ActionBar color={color}>
        <PlayButton
          size="lg"
          external={isExternal(catalogTrackById[all[0]?.id ?? ''])}
          playing={playing}
          onClick={() => usePlayer.getState().playContextOrToggle(all.map((t) => t.id), context)}
        />
        <OutlineButton
          onClick={() =>
            toast(useLibrary.getState().toggleFollow(id) ? `Đã theo dõi ${artist.name}` : `Đã bỏ theo dõi ${artist.name}`)
          }
        >
          {following ? 'Đang theo dõi' : 'Theo dõi'}
        </OutlineButton>
        {artist.sourceUrl && (
          <a
            href={artist.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 text-sm font-semibold text-subdued transition hover:text-white"
          >
            <ExternalLink size={16} /> {artist.sourceUrl.includes('apple.com') ? 'Apple Music' : 'Jamendo'}
          </a>
        )}
      </ActionBar>

      <h2 className="mb-2 px-4 text-2xl font-bold md:px-6">Bài hát</h2>
      <TrackList rows={rows} context={context} showHeader={false} showArtist={false} />
      {all.length > 5 && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="mt-2 ml-4 px-4 text-sm font-bold text-subdued hover:text-white md:ml-6"
        >
          {expanded ? 'Ẩn bớt' : `Xem tất cả ${all.length} bài`}
        </button>
      )}

      <div className="mt-10">
        <Shelf title="Danh sách đĩa nhạc">
          {discography.map(({ item, subtitle }) => (
            <ContextCard key={item.ctx.id} item={item} subtitle={subtitle} />
          ))}
        </Shelf>
        {related.length > 0 && (
          <Shelf title="Nghệ sĩ tương tự">
            {related.map((i) => (
              <ContextCard key={i.ctx.id} item={i} />
            ))}
          </Shelf>
        )}
      </div>
    </div>
  )
}
