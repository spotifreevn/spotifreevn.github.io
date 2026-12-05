import { Heart } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { Cover } from '../components/Cover'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { albumById, albumsByArtist, artistById } from '../data/catalog'
import { formatTotal, headerColorFor } from '../lib/format'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { useTrackStore, useTracks } from '../store/tracks'
import { toast } from '../store/ui'
import NotFound from './NotFound'

export default function AlbumPage() {
  const { id = '' } = useParams()
  const album = albumById[id]
  const tracks = useTracks(album?.trackIds ?? [])
  const durations = useTrackStore((s) => s.durations)
  const saved = useLibrary((s) => s.savedAlbums.includes(id))
  const { playing } = useContextState('album', id)
  const resolve = useResolveContext()
  const rows = useMemo(() => tracks.map((track) => ({ track })), [tracks])

  if (!album) return <NotFound />
  const artist = artistById[album.artistId]
  const color = headerColorFor(album.cover)
  const total = tracks.reduce((sum, t) => sum + (durations[t.id] ?? 0), 0)
  const context = { type: 'album' as const, id, name: album.title }
  const more = albumsByArtist(artist.id)
    .filter((a) => a.id !== id)
    .map((a) => resolve({ type: 'album', id: a.id, name: a.title }))
    .filter((x): x is ResolvedContext => !!x)

  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        kind={album.type}
        title={album.title}
        cover={<Cover spec={album.cover} label={album.title} className="h-full w-full" />}
        meta={
          <>
            <Cover spec={artist.cover} round className="h-6 w-6" />
            <Link to={`/artist/${artist.id}`} className="font-bold text-white hover:underline">
              {artist.name}
            </Link>
            <Dot />
            <span>{album.year}</span>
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
      </ActionBar>

      <TrackList rows={rows} context={context} showAlbum={false} showCover={false} />

      <div className="px-6 pt-8 text-sm text-subdued">
        <div>{album.year}</div>
        <div className="mt-1 text-xs">
          © {album.year} {artist.name} • ℗ {album.year} Spotifree Demo
        </div>
      </div>

      {more.length > 0 && (
        <div className="mt-10 px-3">
          <Shelf title={`Thêm nội dung khác của ${artist.name}`} to={`/artist/${artist.id}`}>
            {more.map((i) => (
              <ContextCard key={i.ctx.id} item={i} />
            ))}
          </Shelf>
        </div>
      )}
    </div>
  )
}
