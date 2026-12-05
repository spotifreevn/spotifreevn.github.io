import { isExternal } from '../lib/external'
import { ExternalLink, Heart } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { Cover } from '../components/Cover'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { albumById, albumsByArtist, albumsByGenre, artistById, genreById, catalogTrackById } from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { formatTotal } from '../lib/format'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { useTracks } from '../store/tracks'
import { toast } from '../store/ui'
import NotFound from './NotFound'

export default function AlbumPage() {
  const { id = '' } = useParams()
  const album = albumById[id]
  const tracks = useTracks(album?.trackIds ?? [])
  const saved = useLibrary((s) => s.savedAlbums.includes(id))
  const { playing } = useContextState('album', id)
  const resolve = useResolveContext()
  const rows = useMemo(() => tracks.map((track) => ({ track })), [tracks])
  const color = useCoverColor(album?.cover)

  if (!album) return <NotFound />
  const artist = artistById[album.artistId]
  const total = tracks.reduce((sum, t) => sum + (t.duration ?? 0), 0)
  const context = { type: 'album' as const, id, name: album.title }
  const licenses = [...new Set(tracks.map((t) => t.license).filter(Boolean))]

  const toItems = (list: typeof album[]) =>
    list
      .map((a) => resolve({ type: 'album', id: a.id, name: a.title }))
      .filter((x): x is ResolvedContext => !!x)
  const moreByArtist = toItems(albumsByArtist(artist.id).filter((a) => a.id !== id))
  const similar = toItems(albumsByGenre(album.genre).filter((a) => a.id !== id && a.artistId !== artist.id).slice(0, 12))

  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        backdrop={album.cover.image}
        kind={album.type}
        title={album.title}
        cover={<Cover spec={album.cover} eager className="h-full w-full rounded-lg" />}
        meta={
          <>
            <Cover spec={artist.cover} round className="h-6 w-6" />
            <Link to={`/artist/${artist.id}`} className="font-bold text-white hover:underline">
              {artist.name}
            </Link>
            <Dot />
            <Link to={`/genre/${album.genre}`} className="hover:underline">
              {genreById[album.genre]?.name}
            </Link>
            <Dot />
            <span>
              {tracks.length} bài hát{total > 0 && `, ${formatTotal(total)}`}
            </span>
          </>
        }
      />
      <ActionBar color={color}>
        <PlayButton
          size="lg"
          external={isExternal(catalogTrackById[album.trackIds[0]])}
          playing={playing}
          onClick={() => usePlayer.getState().playContextOrToggle(album.trackIds, context)}
        />
        <button
          aria-label={saved ? 'Xóa khỏi Thư viện' : 'Lưu vào Thư viện'}
          title={saved ? 'Xóa khỏi Thư viện' : 'Lưu vào Thư viện'}
          onClick={() => toast(useLibrary.getState().toggleSaveAlbum(id) ? 'Đã lưu vào Thư viện' : 'Đã xóa khỏi Thư viện')}
          className={`transition hover:scale-105 ${saved ? 'text-accent' : 'text-subdued hover:text-white'}`}
        >
          <Heart size={32} fill={saved ? 'currentColor' : 'none'} />
        </button>
        {album.sourceUrl && (
          <a
            href={album.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 text-sm font-semibold text-subdued transition hover:text-white"
          >
            <ExternalLink size={16} /> {album.sourceUrl.includes('apple.com') ? 'Apple Music' : 'Jamendo'}
          </a>
        )}
      </ActionBar>

      <TrackList rows={rows} context={context} showAlbum={false} showCover={false} />

      <div className="px-4 pt-8 text-xs leading-relaxed text-subdued md:px-6">
        {licenses.length === 0 && (
          <div>
            {album.year && `${album.year} `}© {artist.name}. Nghe trọn bài trên Spotify.
          </div>
        )}
        <div className={licenses.length ? '' : 'hidden'}>
          © {artist.name}. Phát hành theo giấy phép{' '}
          {licenses.map((l, i) => {
            const url = tracks.find((t) => t.license === l)?.licenseUrl
            return (
              <span key={l}>
                {i > 0 && ', '}
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer" className="underline hover:text-white">
                    {l}
                  </a>
                ) : (
                  l
                )}
              </span>
            )
          })}
          .
        </div>
      </div>

      <div className="mt-10">
        {moreByArtist.length > 0 && (
          <Shelf title={`Thêm từ ${artist.name}`} to={`/artist/${artist.id}`}>
            {moreByArtist.map((i) => (
              <ContextCard key={i.ctx.id} item={i} />
            ))}
          </Shelf>
        )}
        {similar.length > 0 && (
          <Shelf title="Có thể bạn cũng thích" to={`/genre/${album.genre}`}>
            {similar.map((i) => (
              <ContextCard key={i.ctx.id} item={i} />
            ))}
          </Shelf>
        )}
      </div>
    </div>
  )
}
