import { Play } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router'
import { Shelf } from '../components/Card'
import { Cover } from '../components/Cover'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import {
  CardsSkeleton,
  LoadMore,
  OpenOnSpotify,
  RowsSkeleton,
  SpArtistLinks,
  SpCard,
  SpotifyCredit,
  SpotifyEmbed,
  SpotifyErrorState,
  SpTrackList,
  SpotifyConnect,
  playSpotify,
  playSpotifyList,
  spCover,
  type EmbedKind,
} from '../components/Spotify'
import { useCoverColor } from '../lib/color'
import { formatTotal } from '../lib/format'
import {
  SPOTIFY_ID,
  albumTypeName,
  getAlbum,
  getAlbumTracks,
  getArtist,
  getArtistAlbums,
  getTrack,
  pickImage,
  spotifyArtistNames,
  useMore,
  useSpotify,
  type SpAlbum,
} from '../lib/spotify'
import NotFound from './NotFound'
import { SpotifyHome } from '../components/SpotifyHome'
import { useSpotifyConnected } from '../lib/spotifyPlayback'

/**
 * The big play button: Spotifree's player when signed in to Spotify on this device (albums, songs),
 * otherwise Spotify's player at the bottom.
 */
function PlayInDock({ kind, id, title, onPlay }: { kind: EmbedKind; id: string; title: string; onPlay?: () => void }) {
  return (
    <button
      onClick={() => (onPlay ? onPlay() : playSpotify(kind, id, title))}
      aria-label={`Phát ${title}`}
      className="bg-brand flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-on-accent shadow-glow transition hover:scale-[1.06] hover:brightness-110 active:scale-95"
    >
      <Play size={26} fill="currentColor" className="ml-0.5" />
    </button>
  )
}

/** Header placeholder while the page loads: same height as the real one, so nothing jumps. */
function HeaderSkeleton() {
  return (
    <div className="flex min-h-[400px] items-end px-4 pb-8 md:min-h-[min(50vh,480px)] md:px-7" aria-hidden>
      <div className="w-full max-w-xl">
        <div className="h-6 w-24 animate-pulse rounded-full bg-white/[0.08]" />
        <div className="mt-4 h-14 w-4/5 animate-pulse rounded-xl bg-white/[0.08]" />
        <div className="mt-4 h-4 w-1/2 animate-pulse rounded bg-white/[0.06]" />
      </div>
    </div>
  )
}

const year = (date: string | null) => date?.slice(0, 4) ?? ''

function AlbumCard({ album, showYear = true }: { album: SpAlbum; showYear?: boolean }) {
  return (
    <SpCard
      id={album.id}
      to={`/sp/album/${album.id}`}
      images={album.images}
      title={album.name}
      subtitle={[showYear ? year(album.release_date) : '', albumTypeName(album.album_type)].filter(Boolean).join(' • ')}
      onPlay={() => playSpotify('album', album.id, album.name)}
    />
  )
}

/**
 * Spotify songs in the player and the library carry ids like "sp:<Spotify id>", so the usual links
 * (/artist/sp:…, /album/sp:…, /track/sp:…) lead to the Spotify pages.
 */
export function SpotifyOr({ kind, page }: { kind: 'artist' | 'album' | 'track'; page: ReactNode }) {
  const { id = '' } = useParams()
  if (id.startsWith('sp:')) return <Navigate to={`/sp/${kind}/${id.slice(3)}`} replace />
  return page
}

// ---------- artist ----------

export function SpArtistPage() {
  const { id = '' } = useParams()
  const valid = SPOTIFY_ID.test(id)
  const { data, error, loading, retry } = useSpotify(valid ? `artist:${id}` : null, () => getArtist(id))
  const albums = useMore(valid ? id : null, data?.albums, (offset) => getArtistAlbums(id, offset))
  const hero = pickImage(data?.artist.images, 1000)
  const color = useCoverColor(data ? spCover(id, hero) : undefined)

  if (!valid) return <NotFound />
  if (error && !data) return <div className="pt-28 pb-10">{<SpotifyErrorState error={error} onRetry={retry} />}</div>
  if (loading || !data) {
    return (
      <div className="pb-10">
        <HeaderSkeleton />
        <CardsSkeleton />
      </div>
    )
  }
  const { artist } = data
  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        hero={hero}
        backdrop={hero}
        kind="Nghệ sĩ"
        title={artist.name}
        cover={<Cover spec={spCover(id, hero)} eager round className="h-full w-full" />}
        meta={
          <>
            {artist.followers != null && <span>{artist.followers.toLocaleString('vi-VN')} người theo dõi</span>}
            {artist.followers != null && artist.genres.length > 0 && <Dot />}
            {artist.genres.length > 0 && <span className="capitalize">{artist.genres.slice(0, 3).join(', ')}</span>}
          </>
        }
      />
      <ActionBar color={color}>
        <PlayInDock kind="artist" id={id} title={artist.name} />
        <OpenOnSpotify url={artist.spotify_url} />
      </ActionBar>

      {/* Spotify's own list of their popular songs (the Web API no longer gives top tracks). */}
      <section className="mb-10 px-4 md:px-7">
        <h2 className="mb-3 text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em] md:text-[26px]">Phổ biến</h2>
        <SpotifyEmbed kind="artist" id={id} height={352} title={artist.name} />
      </section>

      {albums.items.length > 0 && (
        <Shelf title="Danh sách phát hành" wrap>
          {albums.items.map((al) => (
            <AlbumCard key={al.id} album={al} />
          ))}
        </Shelf>
      )}
      {albums.error ? <SpotifyErrorState error={albums.error} onRetry={albums.more} /> : null}
      {albums.hasMore && !albums.error && <LoadMore loading={albums.loading} onClick={albums.more} />}
      <SpotifyCredit className="px-4 pt-4 md:px-7" />
    </div>
  )
}

// ---------- album ----------

export function SpAlbumPage() {
  const { id = '' } = useParams()
  const valid = SPOTIFY_ID.test(id)
  const { data, error, loading, retry } = useSpotify(valid ? `album:${id}` : null, () => getAlbum(id))
  const tracks = useMore(valid ? id : null, data?.tracks, (offset) => getAlbumTracks(id, offset))
  const hero = pickImage(data?.album.images, 640)
  const color = useCoverColor(data ? spCover(id, hero) : undefined)

  if (!valid) return <NotFound />
  if (error && !data) return <div className="pt-28 pb-10">{<SpotifyErrorState error={error} onRetry={retry} />}</div>
  if (loading || !data) {
    return (
      <div className="pb-10">
        <HeaderSkeleton />
        <RowsSkeleton count={8} />
      </div>
    )
  }
  const { album } = data
  const total = tracks.hasMore ? 0 : tracks.items.reduce((s, tk) => s + tk.duration_ms, 0) / 1000
  const count = album.total_tracks ?? tracks.items.length
  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        hero={hero}
        backdrop={hero}
        kind={albumTypeName(album.album_type)}
        title={album.name}
        cover={<Cover spec={spCover(id, hero)} eager className="h-full w-full rounded-none" />}
        meta={
          <>
            <span className="font-bold text-white">
              <SpArtistLinks list={album.artists} className="hover:underline" />
            </span>
            {album.release_date && (
              <>
                <Dot />
                <span>{year(album.release_date)}</span>
              </>
            )}
            <Dot />
            <span>
              {count} bài hát{total > 0 ? `, ${formatTotal(total)}` : ''}
            </span>
          </>
        }
      />
      <ActionBar color={color}>
        <PlayInDock kind="album" id={id} title={album.name} />
        <OpenOnSpotify url={album.spotify_url} />
      </ActionBar>
      <SpTrackList tracks={tracks.items} showAlbum={false} showCover={false} numbered context={{ id: `album:${id}`, name: album.name }} />
      {tracks.error ? <SpotifyErrorState error={tracks.error} onRetry={tracks.more} className="mt-3" /> : null}
      {tracks.hasMore && !tracks.error && <LoadMore loading={tracks.loading} onClick={tracks.more} />}
      <div className="px-4 pt-6 md:px-7">
        {album.release_date && (
          <p className="mb-1 text-xs text-subdued">
            Phát hành {album.release_date.split('-').reverse().join('/')} • © {spotifyArtistNames(album.artists)}
          </p>
        )}
        <SpotifyCredit />
      </div>
    </div>
  )
}

// ---------- track ----------

export function SpTrackPage() {
  const { id = '' } = useParams()
  const valid = SPOTIFY_ID.test(id)
  const { data, error, loading, retry } = useSpotify(valid ? `track:${id}` : null, () => getTrack(id))
  const albumId = data?.track.album?.id ?? null
  const more = useSpotify(albumId ? `album:${albumId}` : null, () => getAlbum(albumId!))
  const hero = pickImage(data?.track.images, 640)
  const color = useCoverColor(data ? spCover(id, hero) : undefined)
  const connected = useSpotifyConnected()

  if (!valid) return <NotFound />
  if (error && !data) return <div className="pt-28 pb-10">{<SpotifyErrorState error={error} onRetry={retry} />}</div>
  if (loading || !data) {
    return (
      <div className="pb-10">
        <HeaderSkeleton />
      </div>
    )
  }
  const { track } = data
  const others = (more.data?.tracks.items ?? []).filter((tk) => tk.id !== id)
  const albumContext = { id: track.album ? `album:${track.album.id}` : `track:${id}`, name: track.album?.name ?? track.name }
  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        hero={hero}
        backdrop={hero}
        kind="Bài hát"
        title={track.name}
        cover={<Cover spec={spCover(id, hero)} eager className="h-full w-full rounded-none" />}
        meta={
          <>
            <span className="font-bold text-white">
              <SpArtistLinks list={track.artists} className="hover:underline" />
            </span>
            {track.album && (
              <>
                <Dot />
                <Link to={`/sp/album/${track.album.id}`} className="hover:underline">
                  {track.album.name}
                </Link>
              </>
            )}
            <Dot />
            <span>{formatTotal(track.duration_ms / 1000)}</span>
          </>
        }
      />
      <ActionBar color={color}>
        <PlayInDock
          kind="track"
          id={id}
          title={track.name}
          onPlay={connected ? () => playSpotifyList([track, ...others], 0, albumContext) : undefined}
        />
        <OpenOnSpotify url={track.spotify_url} />
      </ActionBar>
      <section className="mb-10 px-4 md:px-7">
        {/* Signed in to Spotify: the song plays in Spotifree's player bar, not in a second player here. */}
        {!connected && <SpotifyEmbed kind="track" id={id} height={152} title={track.name} />}
        {!track.playable && <p className="mt-2 text-sm text-subdued">Bài này hiện không phát được ở Việt Nam.</p>}
      </section>
      {others.length > 0 && track.album && (
        <section>
          <h2 className="mb-3 px-4 text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em] md:px-7 md:text-[26px]">
            <Link to={`/sp/album/${track.album.id}`} className="transition hover:text-accent">
              Cùng album {track.album.name}
            </Link>
          </h2>
          <SpTrackList tracks={others} showAlbum={false} showCover={false} numbered context={albumContext} />
        </section>
      )}
      {more.loading && <RowsSkeleton count={4} />}
      <SpotifyCredit className="px-4 pt-6 md:px-7" />
    </div>
  )
}

// ---------- playlist (Spotify's player shows its songs) ----------

export function SpPlaylistPage() {
  const { id = '' } = useParams()
  const state = useLocation().state as { name?: string; image?: string } | null
  if (!SPOTIFY_ID.test(id)) return <NotFound />
  const name = state?.name ?? 'Danh sách phát'
  return (
    <div className="px-4 pt-24 pb-10 md:px-7">
      <div className="mb-5 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">Danh sách phát</div>
          <h1 className="mt-1 line-clamp-2 text-3xl leading-[1.3] font-black tracking-[-0.01em] md:text-5xl">{name}</h1>
        </div>
        <OpenOnSpotify url={`https://open.spotify.com/playlist/${id}`} />
      </div>
      <SpotifyEmbed kind="playlist" id={id} height={520} title={name} />
      <SpotifyCredit className="pt-4" />
    </div>
  )
}

// ---------- the Spotify catalog's own page (the "Spotify" chip on the home page) ----------

export function SpotifyBrowsePage() {
  return (
    <div className="pt-24 pb-10">
      <header className="mb-7 px-4 md:px-7">
        <div className="text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">Khám phá</div>
        <h1 className="mt-1 text-[34px] leading-[1.25] font-black tracking-[-0.01em] md:text-[46px]">Kho nhạc</h1>
        <p className="mt-2 max-w-2xl text-sm text-subdued">
          Hàng triệu bài hát, nghệ sĩ và album. Gõ tên bất kỳ bài hát hay nghệ sĩ nào vào ô tìm kiếm ở trên.
        </p>
        <SpotifyConnect className="mt-4" />
      </header>
      <SpotifyHome />
    </div>
  )
}
