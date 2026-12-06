import { ExternalLink } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { OutlineButton, PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { Cover } from '../components/Cover'
import { ActionBar } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { albumsByArtist, artistById, artistsByGenre, genreById, tracksByArtist } from '../data/catalog'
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
  // Most played first, like Spotify's "Phổ biến".
  const all = useMemo(
    () => tracksByArtist(id).sort((a, b) => (b.plays ?? 0) - (a.plays ?? 0)),
    [id],
  )
  const hasPlays = all.some((t) => t.plays !== undefined)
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
      <header className="grain relative isolate flex min-h-[340px] items-end overflow-hidden md:min-h-[420px] md:rounded-t-[var(--radius-panel)]">
        <div className="absolute inset-0 -z-20" style={{ background: color }} />
        {artist.cover.image && (
          <img
            src={artist.cover.image}
            alt=""
            aria-hidden
            className="absolute inset-0 -z-10 h-full w-full object-cover object-[center_25%] opacity-60 [mask-image:linear-gradient(to_bottom,black_30%,transparent)]"
          />
        )}
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-[#0e0e14] via-transparent to-black/30" />
        <div className="flex w-full flex-col items-center gap-5 px-4 pt-24 pb-7 md:flex-row md:items-end md:gap-7 md:px-7">
          <div className="bg-brand fade-up shrink-0 rounded-full p-[3px] shadow-[0_20px_60px_-10px_rgba(0,0,0,0.7)]">
            <Cover spec={artist.cover} round eager className="h-36 w-36 ring-4 ring-[#0e0e14] md:h-48 md:w-48" />
          </div>
          <div className="fade-up min-w-0 text-center md:text-left" style={{ animationDelay: '60ms' }}>
            <span className="inline-block rounded-full bg-black/30 px-3 py-1 text-[11px] font-bold tracking-[0.16em] uppercase backdrop-blur">
              Nghệ sĩ{genre && ` • ${genre.name}`}
            </span>
            <h1
              className={`my-3 leading-[0.95] font-black tracking-[-0.045em] [overflow-wrap:anywhere] drop-shadow-lg ${
                artist.name.length > 12
                  ? 'text-4xl md:text-5xl xl:text-6xl'
                  : artist.name.length > 7
                    ? 'text-5xl md:text-6xl xl:text-7xl'
                    : 'text-5xl md:text-7xl xl:text-[96px]'
              }`}
            >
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
            <ExternalLink size={16} /> {artist.sourceUrl.includes('youtube.com') ? 'YouTube' : 'Jamendo'}
          </a>
        )}
      </ActionBar>

      <h2 className="mt-3 mb-3 px-4 md:mt-5 md:mb-4 text-[22px] font-extrabold tracking-[-0.02em] md:px-7 md:text-[26px]">Phổ biến</h2>
      <TrackList rows={rows} context={context} showAlbum={!hasPlays} showPlays={hasPlays} />
      {all.length > 5 && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="glass-soft mt-3 ml-4 rounded-full px-4 py-2 text-[13px] font-bold text-white/85 transition hover:bg-white/10 md:ml-7"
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
