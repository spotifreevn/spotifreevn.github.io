import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Shelf } from '../components/Card'
import { Cover } from '../components/Cover'
import {
  AppleMusicHint,
  FullPlayButton,
  PlayAllButton,
  usePlayableId,
  AlbumCard,
  AppleMusicBadge,
  artistImage,
  ArtistCard,
  CatalogCredits,
  CatalogNotice,
  coverOf,
  entryRows,
  OnSpotifree,
  PreviewButton,
  SongList,
  SongListSkeleton,
  trackRows,
} from '../components/MusicCatalog'
import { useAppleMusic } from '../lib/applemusic'
import { playableId } from '../lib/catalogPlay'
import { useYouTubeMatch } from '../lib/youtubeMatch'
import { PageHeader } from '../components/PageHeader'
import { useCoverColor } from '../lib/color'
import { formatTime } from '../lib/format'
import {
  ago,
  ARTIST_TYPES,
  chartId,
  COUNTRY_NAMES,
  longDate,
  STOREFRONT_NAMES,
  storefrontsOf,
  totalLength,
  useCharts,
  useMusicAlbum,
  useMusicArtist,
  useMusicBrowse,
  useMusicRecent,
  useMusicTrack,
  VERSION_NAMES,
  year,
  type BrowseKind,
  type BrowseOrder,
  type Chart,
  type MusicAlbum,
  type MusicArtist,
  type MusicTrack,
} from '../lib/music'
import { useHeaderColor } from '../store/ui'

/**
 * Bảng xếp hạng (/discover) and the pages of the synced catalog: a chart, an album, an artist.
 * Everything here is metadata from music APIs; see lib/music.
 */

function Updated({ chart }: { chart?: Chart }) {
  if (!chart) return null
  return <span>Cập nhật {ago(chart.updated_at)}</span>
}

/** /discover: charts for one storefront at a time, Vietnam first. */
export default function DiscoverPage() {
  const { charts, state, stale, load } = useCharts()
  const places = storefrontsOf(charts)
  const [picked, setPicked] = useState<string | null>(null)
  const sf = picked && places.includes(picked) ? picked : (places[0] ?? 'vn')
  const [genre, setGenre] = useState<string | null>(null)

  const songs = charts[chartId('apple', sf, 'songs')]
  const albums = charts[chartId('apple', sf, 'albums')]
  const fresh = charts[chartId('apple', sf, 'new-albums')]
  const artists = charts[chartId('apple', sf, 'artists')]
  const genres = useMemo(() => {
    const count = new Map<string, number>()
    for (const e of songs?.entries ?? []) if (e.track?.genre) count.set(e.track.genre, (count.get(e.track.genre) ?? 0) + 1)
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g)
  }, [songs])
  const shown = (songs?.entries ?? []).filter((e) => !genre || e.track?.genre === genre)
  const color = useCoverColor(coverOf('discover', songs?.entries[0]?.track?.artwork_url ?? fresh?.entries[0]?.album?.artwork_url))
  useHeaderColor(color)
  const hasData = Object.values(charts).some((c) => c.entries.length)

  return (
    <div className="relative pb-10">
      <div
        className="lg-wash pointer-events-none absolute inset-x-0 top-0 h-[460px]"
        style={{
          background: `linear-gradient(to bottom, color-mix(in srgb, ${color} 50%, transparent), transparent)`,
          ['--wash' as string]: color,
        }}
      />
      <div className="relative px-4 pt-20 md:px-7">
        <header className="fade-up mb-5">
          <div className="text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">Khám phá</div>
          <h1 className="mt-1 text-[34px] leading-[1.25] font-black tracking-[-0.01em] md:text-[46px]">Bảng xếp hạng</h1>
          <p className="mt-1 text-sm text-subdued">
            Bài hát, album và nghệ sĩ đang được nghe nhiều nhất, tự cập nhật từ Apple Music. <Updated chart={songs} />
            {stale && ' • đang xem bản lưu trên máy'}
          </p>
        </header>
        {places.length > 1 && (
          <div className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0" role="tablist" aria-label="Khu vực">
            {places.map((p) => (
              <button
                key={p}
                role="tab"
                aria-selected={p === sf}
                onClick={() => {
                  setPicked(p)
                  setGenre(null)
                }}
                className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold whitespace-nowrap ring-1 transition ${
                  p === sf ? 'bg-white text-black ring-white' : 'bg-white/[0.06] ring-white/10 hover:bg-white/[0.12]'
                }`}
              >
                {STOREFRONT_NAMES[p] ?? p.toUpperCase()}
              </button>
            ))}
          </div>
        )}
      </div>

      {!hasData && state === 'loading' ? (
        <SongListSkeleton rows={8} />
      ) : !hasData && state === 'off' ? (
        <CatalogNotice title="Bảng xếp hạng chưa được bật">
          Kho nhạc tự động chưa được cài đặt trên máy chủ. Quản trị viên xem hướng dẫn trong Studio → Nguồn dữ liệu.
        </CatalogNotice>
      ) : !hasData && state === 'error' ? (
        <CatalogNotice tone="error" title="Không tải được bảng xếp hạng" onRetry={() => void load(true)}>
          Kiểm tra kết nối mạng rồi thử lại.
        </CatalogNotice>
      ) : !hasData ? (
        <CatalogNotice title="Chưa có dữ liệu">Bảng xếp hạng sẽ xuất hiện sau lượt đồng bộ đầu tiên.</CatalogNotice>
      ) : (
        <>
          <section className="mb-10">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3 px-4 md:px-7">
              <h2 className="text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em] md:text-[26px]">
                {songs?.title ?? `Top bài hát ${STOREFRONT_NAMES[sf] ?? sf}`}
              </h2>
              {songs && (
                <Link to={`/discover/chart/${songs.id}`} className="text-[13px] font-semibold text-subdued hover:text-white">
                  Xem tất cả
                </Link>
              )}
            </div>
            {genres.length > 1 && (
              <div className="no-scrollbar mb-3 flex gap-2 overflow-x-auto px-4 md:px-7" aria-label="Thể loại">
                <GenreChip active={!genre} onClick={() => setGenre(null)}>
                  Tất cả
                </GenreChip>
                {genres.map((g) => (
                  <GenreChip key={g} active={genre === g} onClick={() => setGenre(g)}>
                    {g}
                  </GenreChip>
                ))}
              </div>
            )}
            {songs ? (
              <>
                <SongList rows={entryRows(shown.slice(0, genre ? 50 : 20))} name={songs.title} />
                <div className="mt-4 flex justify-start px-4 md:px-7">
                  <AppleMusicBadge href={songs.entries[0]?.track?.external_url ?? 'https://music.apple.com/vn/'} />
                </div>
              </>
            ) : (
              <CatalogNotice title="Chưa có bảng xếp hạng bài hát cho khu vực này" />
            )}
          </section>

          {fresh && fresh.entries.length > 0 && (
            <Shelf title="Mới phát hành" subtitle="Từ nghệ sĩ đang thịnh hành" to={`/discover/chart/${fresh.id}`}>
              {fresh.entries.flatMap((e) => (e.album ? [<AlbumCard key={e.position} album={e.album} />] : []))}
            </Shelf>
          )}
          {albums && albums.entries.length > 0 && (
            <Shelf title={albums.title} subtitle="Album được nghe nhiều" to={`/discover/chart/${albums.id}`}>
              {albums.entries.flatMap((e) =>
                e.album ? [<AlbumCard key={e.position} album={e.album} subtitle={`#${e.position} • ${e.album.artist_name}`} />] : [],
              )}
            </Shelf>
          )}
          {artists && artists.entries.length > 0 && (
            <Shelf title={artists.title} subtitle="Có bài trên bảng xếp hạng" to={`/discover/chart/${artists.id}`}>
              {artists.entries.flatMap((e) =>
                e.artist
                  ? [
                      <ArtistCard
                        key={e.position}
                        artist={e.artist}
                        image={artistImage(charts, e.artist.id)}
                        subtitle={e.artist.genre ?? 'Nghệ sĩ'}
                      />,
                    ]
                  : [],
              )}
            </Shelf>
          )}
          <MoreToDiscover />
          <CatalogCredits />
        </>
      )}
    </div>
  )
}

function GenreChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`shrink-0 rounded-full px-3.5 py-1 text-[13px] font-semibold whitespace-nowrap ring-1 transition ${
        active ? 'bg-accent text-on-accent ring-accent' : 'bg-white/[0.05] ring-white/10 hover:bg-white/[0.1]'
      }`}
    >
      {children}
    </button>
  )
}

/** /discover/chart/:id — one chart in full. */
export function ChartPage() {
  const { id = '' } = useParams()
  const { charts, state, load } = useCharts()
  const chart = charts[id]
  const top = chart?.entries[0]
  const color = useCoverColor(coverOf(id, top?.track?.artwork_url ?? top?.album?.artwork_url))
  useHeaderColor(color)

  if (!chart) {
    return (
      <div className="pt-24 pb-10">
        {state === 'loading' || state === 'idle' ? (
          <SongListSkeleton rows={10} />
        ) : state === 'error' ? (
          <CatalogNotice tone="error" title="Không tải được bảng xếp hạng" onRetry={() => void load(true)} />
        ) : (
          <CatalogNotice title="Không tìm thấy bảng xếp hạng này">
            <Link to="/discover" className="underline hover:text-white">
              Xem các bảng xếp hạng khác
            </Link>
          </CatalogNotice>
        )}
      </div>
    )
  }
  const place = STOREFRONT_NAMES[chart.storefront] ?? chart.storefront
  return (
    <div className="relative pb-10">
      <div
        className="lg-wash pointer-events-none absolute inset-x-0 top-0 h-[400px]"
        style={{
          background: `linear-gradient(to bottom, color-mix(in srgb, ${color} 50%, transparent), transparent)`,
          ['--wash' as string]: color,
        }}
      />
      <header className="fade-up relative mb-6 px-4 pt-20 md:px-7">
        <div className="text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">Apple Music • {place}</div>
        <h1 className="mt-1 text-[30px] leading-[1.25] font-black tracking-[-0.01em] md:text-[44px]">{chart.title}</h1>
        <p className="mt-1 text-sm text-subdued">
          {chart.entries.length} mục • <Updated chart={chart} />
        </p>
      </header>
      {chart.kind === 'songs' ? (
        <SongList rows={entryRows(chart.entries)} name={chart.title} />
      ) : chart.kind === 'albums' ? (
        <Shelf title="Album" wrap>
          {chart.entries.flatMap((e) =>
            e.album
              ? [
                  <AlbumCard
                    key={e.position}
                    album={e.album}
                    subtitle={chart.id.endsWith('new-albums') ? undefined : `#${e.position} • ${e.album.artist_name}`}
                  />,
                ]
              : [],
          )}
        </Shelf>
      ) : (
        <Shelf title="Nghệ sĩ" wrap>
          {chart.entries.flatMap((e) =>
            e.artist
              ? [<ArtistCard key={e.position} artist={e.artist} image={artistImage(charts, e.artist.id)} subtitle={`#${e.position}`} />]
              : [],
          )}
        </Shelf>
      )}
      {chart.provider === 'apple' && (
        <div className="mt-4 px-4 md:px-7">
          <AppleMusicBadge href={top?.track?.external_url ?? top?.album?.external_url ?? 'https://music.apple.com/'} />
        </div>
      )}
      <CatalogCredits />
    </div>
  )
}

/** What of an album plays in full here, and what is only a sample. */
function AlbumNote({ tracks, previews }: { tracks: MusicTrack[]; previews: number }) {
  const apple = useAppleMusic((s) => s.status === 'connected')
  const youtube = useYouTubeMatch((s) => s.status === 'on')
  const none = useYouTubeMatch((s) => s.none)
  const ids = tracks.map((t) => playableId(t, apple, youtube, none))
  const full = ids.filter(Boolean).length
  if (!tracks.length) return null
  const text =
    full === tracks.length
      ? ids.every((i) => i?.startsWith('am-'))
        ? 'Nghe cả album qua Apple Music.'
        : ids.some((i) => i?.startsWith('yt-'))
          ? 'Nghe cả album: các bài phát từ video chính thức trên YouTube (video hiện trong khung Đang phát).'
          : 'Nghe cả album trên Spotifree.'
      : full > 0
        ? `${full}/${tracks.length} bài nghe được cả bài; các bài còn lại chỉ nghe thử 30 giây.`
        : previews > 0
          ? `Chỉ nghe thử 30 giây${previews < tracks.length ? ` (${previews}/${tracks.length} bài có)` : ''}. Kết nối Apple Music để nghe cả album.`
          : 'Spotifree chưa phát được album này. Nghe trên Apple Music.'
  return <p className="max-w-md text-sm text-subdued">{text}</p>
}

/** /discover/album/:id */
export function MusicAlbumPage() {
  const { id = '' } = useParams()
  const res = useMusicAlbum(id)
  const data = res.state === 'ready' ? res.data : null
  const color = useCoverColor(coverOf(id, data?.album.artwork_url))
  if (res.state === 'loading') return <Loading />
  if (res.state === 'off' || (res.state === 'ready' && !res.data)) return <Missing what="album" />
  if (res.state === 'error') return <Failed onRetry={res.retry} />
  const { album, tracks, artist, more } = data!
  const total = tracks.reduce((n, t) => n + (t.duration_ms ?? 0), 0) / 1000
  const previews = tracks.filter((t) => t.preview_url).length
  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        kind={album.kind}
        title={album.title}
        cover={<Cover spec={coverOf(album.id, album.artwork_url)} eager className="h-full w-full" />}
        meta={
          <>
            {artist ? (
              <Link to={`/discover/artist/${artist.id}`} className="font-bold hover:underline">
                {album.artist_name}
              </Link>
            ) : (
              <span className="font-bold">{album.artist_name}</span>
            )}
            {album.release_date && <span>• {year(album.release_date)}</span>}
            {tracks.length > 0 && (
              <span>
                • {tracks.length} bài hát
                {total > 0 ? `, ${totalLength(total)}` : ''}
              </span>
            )}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-5 md:px-7 md:py-6">
        <PlayAllButton list={tracks} name={album.title} />
        {album.local_album_id && <OnSpotifree to={`/album/db-al-${album.local_album_id}`} />}
        <AppleMusicBadge href={album.external_url} />
        <AlbumNote tracks={tracks} previews={previews} />
      </div>
      {tracks.length ? (
        <SongList rows={trackRows(tracks, 'track')} showAlbum={false} name={album.title} />
      ) : (
        <CatalogNotice title="Chưa có danh sách bài hát">Danh sách bài sẽ có sau lượt đồng bộ tiếp theo.</CatalogNotice>
      )}
      <div className="mt-6 space-y-0.5 px-4 text-xs text-subdued md:px-7">
        {album.release_date && <p>{longDate(album.release_date)}</p>}
        {album.copyright && <p>{album.copyright}</p>}
        {album.mbid && (
          <p>
            <a
              href={`https://musicbrainz.org/release-group/${album.mbid}`}
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-white"
            >
              Xem trên MusicBrainz
            </a>
            {album.release_type ? ` • ${album.release_type}` : ''}
          </p>
        )}
      </div>
      {more.length > 0 && (
        <div className="mt-10">
          <Shelf title={`Thêm từ ${album.artist_name}`} to={artist ? `/discover/artist/${artist.id}` : undefined}>
            {more.map((a) => (
              <AlbumCard key={a.id} album={a} />
            ))}
          </Shelf>
        </div>
      )}
      <CatalogCredits musicbrainz={!!album.mbid} />
    </div>
  )
}

/** /discover/artist/:id */
export function MusicArtistPage() {
  const { id = '' } = useParams()
  const res = useMusicArtist(id)
  const data = res.state === 'ready' ? res.data : null
  const picture = data ? (data.artist.image_url ?? data.albums[0]?.artwork_url ?? data.tracks[0]?.artwork_url ?? null) : null
  const color = useCoverColor(coverOf(id, picture))
  if (res.state === 'loading') return <Loading />
  if (res.state === 'off' || (res.state === 'ready' && !res.data)) return <Missing what="nghệ sĩ" />
  if (res.state === 'error') return <Failed onRetry={res.retry} />
  const { artist, albums, tracks } = data!
  // The same song on a single and on an album: show it once here (they stay separate releases).
  const seen = new Set<string>()
  const songs = tracks.filter((t) => {
    const k = `${t.title.toLowerCase()}|${t.duration_ms ? Math.round(t.duration_ms / 2000) : ''}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  const singles = albums.filter((a) => a.kind !== 'Album')
  const full = albums.filter((a) => a.kind === 'Album')
  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        kind="Nghệ sĩ"
        title={artist.name}
        round
        cover={<Cover spec={coverOf(artist.id, picture)} round eager className="h-full w-full" />}
        meta={
          <>
            {[
              artist.artist_type ? (ARTIST_TYPES[artist.artist_type] ?? artist.artist_type) : null,
              artist.country ? (COUNTRY_NAMES[artist.country] ?? artist.country) : null,
              artist.genre,
              `${albums.length} bản phát hành`,
            ]
              .filter(Boolean)
              .join(' • ')}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-5 md:px-7 md:py-6">
        <PlayAllButton list={songs.slice(0, 10)} name={artist.name} />
        {artist.local_artist_id && <OnSpotifree to={`/artist/db-ar-${artist.local_artist_id}`}>Nghe trên Spotifree</OnSpotifree>}
        <AppleMusicBadge href={artist.external_url} />
        {!!artist.aliases?.length && <p className="text-sm text-subdued">Còn được biết đến là {artist.aliases.slice(0, 5).join(', ')}</p>}
      </div>
      {songs.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 px-4 text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em] md:px-7 md:text-[26px]">Bài hát</h2>
          <SongList rows={trackRows(songs.slice(0, 10))} name={artist.name} />
        </section>
      )}
      {full.length > 0 && (
        <Shelf title="Album">
          {full.map((a) => (
            <AlbumCard key={a.id} album={a} subtitle={[year(a.release_date), a.kind].filter(Boolean).join(' • ')} />
          ))}
        </Shelf>
      )}
      {singles.length > 0 && (
        <Shelf title="Đĩa đơn và EP">
          {singles.map((a) => (
            <AlbumCard key={a.id} album={a} subtitle={[year(a.release_date), a.kind].filter(Boolean).join(' • ')} />
          ))}
        </Shelf>
      )}
      {!songs.length && !albums.length && <CatalogNotice title="Chưa có bài hát nào của nghệ sĩ này" />}
      <CatalogCredits musicbrainz={!!artist.mbid} />
    </div>
  )
}

/** The song page's play button: the full song when it can play here, else its sample. */
function TrackPlay({ track, localPath }: { track: MusicTrack; localPath: string | null }) {
  const id = usePlayableId(track)
  if (id)
    return (
      <span className="flex items-center gap-2.5 text-sm font-semibold">
        <FullPlayButton track={track} list={[track]} name={track.title} size={52} />
        {id.startsWith('am-')
          ? 'Phát cả bài (Apple Music)'
          : id.startsWith('yt-')
            ? 'Phát cả bài (video YouTube chính thức)'
            : 'Phát cả bài'}
      </span>
    )
  return (
    <>
      {localPath && <OnSpotifree to={localPath} />}
      {track.preview_url && (
        <span className="flex items-center gap-2.5 text-sm text-subdued">
          <PreviewButton track={track} size={44} /> Nghe thử 30 giây
        </span>
      )}
    </>
  )
}

/** /discover/track/:id — one song: details, its sample, other versions, the same song on Spotifree. */
export function MusicTrackPage() {
  const { id = '' } = useParams()
  const res = useMusicTrack(id)
  const data = res.state === 'ready' ? res.data : null
  const color = useCoverColor(coverOf(id, data?.track.artwork_url))
  if (res.state === 'loading') return <Loading />
  if (res.state === 'off' || (res.state === 'ready' && !res.data)) return <Missing what="bài hát" />
  if (res.state === 'error') return <Failed onRetry={res.retry} />
  const { track, album, artist, others, local } = data!
  const version = track.version && track.version !== 'original' ? VERSION_NAMES[track.version] : null
  const facts: [string, string][] = [
    ['Nghệ sĩ', track.artist_name],
    ['Album', album?.title ?? track.album_title ?? ''],
    ['Phát hành', track.release_date ? longDate(track.release_date) : ''],
    ['Thời lượng', track.duration_ms ? formatTime(track.duration_ms / 1000) : ''],
    ['Thể loại', track.genre ?? ''],
    ['Phiên bản', track.version ? VERSION_NAMES[track.version] : ''],
    ['ISRC', track.isrc ?? ''],
  ]
  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        kind={version ? `Bài hát • ${version}` : 'Bài hát'}
        title={track.title}
        cover={<Cover spec={coverOf(track.id, track.artwork_url)} eager className="h-full w-full" />}
        meta={
          <>
            {artist ? (
              <Link to={`/discover/artist/${artist.id}`} className="font-bold hover:underline">
                {track.artist_name}
              </Link>
            ) : (
              <span className="font-bold">{track.artist_name}</span>
            )}
            {album && (
              <>
                <span>•</span>
                <Link to={`/discover/album/${album.id}`} className="hover:underline">
                  {album.title}
                </Link>
              </>
            )}
            {track.release_date && <span>• {year(track.release_date)}</span>}
            {track.duration_ms ? <span>• {formatTime(track.duration_ms / 1000)}</span> : null}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-5 md:px-7 md:py-6">
        <TrackPlay track={track} localPath={local?.albumPath ?? null} />
        <AppleMusicBadge href={track.external_url} />
      </div>
      <AppleMusicHint list={[track]} />
      <dl className="mx-4 grid max-w-2xl grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm md:mx-7">
        {facts
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-subdued">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
      </dl>
      {track.mbid && (
        <p className="mx-4 mt-3 text-xs text-subdued md:mx-7">
          <a
            href={`https://musicbrainz.org/recording/${track.mbid}`}
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-white"
          >
            Bản thu này trên MusicBrainz
          </a>
        </p>
      )}
      {others.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 px-4 text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em] md:px-7 md:text-[26px]">
            Phiên bản và bản phát hành khác
          </h2>
          <SongList rows={trackRows(others)} />
        </section>
      )}
      <CatalogCredits musicbrainz={!!track.mbid} />
    </div>
  )
}

/** Khám phá, under the charts: what was added to the catalog lately, followed artists, and the whole catalog. */
function MoreToDiscover() {
  const res = useMusicRecent()
  if (res.state !== 'ready') return null
  const { albums, followed } = res.data
  return (
    <>
      {albums.length > 0 && (
        <Shelf title="Vừa thêm vào kho nhạc" subtitle="Từ lượt đồng bộ gần nhất" to="/discover/browse/albums">
          {albums.map((a) => (
            <AlbumCard key={a.id} album={a} />
          ))}
        </Shelf>
      )}
      {followed.length > 0 && (
        <Shelf title="Nghệ sĩ trong kho nhạc" subtitle="Toàn bộ bản phát hành, tự cập nhật" to="/discover/browse/artists">
          {followed.map((a) => (
            <ArtistCard key={a.id} artist={a} subtitle={a.genre ?? 'Nghệ sĩ'} />
          ))}
        </Shelf>
      )}
      <div className="mx-4 mb-8 flex flex-wrap gap-2 md:mx-7">
        <span className="mr-1 self-center text-sm font-semibold text-subdued">Duyệt toàn bộ kho nhạc:</span>
        {(['artists', 'albums', 'tracks'] as const).map((k) => (
          <Link
            key={k}
            to={`/discover/browse/${k}`}
            className="rounded-full bg-white/[0.06] px-4 py-1.5 text-sm font-semibold ring-1 ring-white/10 transition hover:bg-white/[0.12]"
          >
            {BROWSE_NAMES[k]}
          </Link>
        ))}
      </div>
    </>
  )
}

const BROWSE_NAMES: Record<BrowseKind, string> = { artists: 'Nghệ sĩ', albums: 'Album', tracks: 'Bài hát' }

/** /discover/browse/:kind — every artist, album or song in the catalog, newest first or A–Z. */
export function MusicBrowsePage() {
  const { kind: raw = 'albums' } = useParams()
  const kind: BrowseKind = raw === 'artists' || raw === 'tracks' ? raw : 'albums'
  const [order, setOrder] = useState<BrowseOrder>('new')
  const [pages, setPages] = useState(1)
  return (
    <div className="relative pb-10">
      <header className="fade-up relative mb-5 px-4 pt-20 md:px-7">
        <div className="text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">Kho nhạc</div>
        <h1 className="mt-1 text-[30px] leading-[1.25] font-black tracking-[-0.01em] md:text-[44px]">{BROWSE_NAMES[kind]}</h1>
        <div className="mt-3 flex flex-wrap gap-2">
          {(['artists', 'albums', 'tracks'] as const).map((k) => (
            <Link
              key={k}
              to={`/discover/browse/${k}`}
              onClick={() => setPages(1)}
              aria-current={k === kind ? 'page' : undefined}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ring-1 transition ${
                k === kind ? 'bg-white text-black ring-white' : 'bg-white/[0.06] ring-white/10 hover:bg-white/[0.12]'
              }`}
            >
              {BROWSE_NAMES[k]}
            </Link>
          ))}
          <span className="mx-1 w-px self-stretch bg-white/10" />
          {(
            [
              ['new', 'Mới thêm'],
              ['name', 'A–Z'],
            ] as const
          ).map(([o, label]) => (
            <button
              key={o}
              onClick={() => {
                setOrder(o)
                setPages(1)
              }}
              aria-pressed={order === o}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ring-1 transition ${
                order === o ? 'bg-accent text-on-accent ring-accent' : 'bg-white/[0.06] ring-white/10 hover:bg-white/[0.12]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>
      {Array.from({ length: pages }, (_, p) => (
        <BrowsePage
          key={`${kind}:${order}:${p}`}
          kind={kind}
          order={order}
          page={p}
          last={p === pages - 1}
          onMore={() => setPages(p + 2)}
        />
      ))}
      <CatalogCredits />
    </div>
  )
}

function BrowsePage({
  kind,
  order,
  page,
  last,
  onMore,
}: {
  kind: BrowseKind
  order: BrowseOrder
  page: number
  last: boolean
  onMore: () => void
}) {
  const res = useMusicBrowse(kind, order, page)
  if (res.state === 'loading') return <SongListSkeleton rows={6} />
  if (res.state === 'off') return <CatalogNotice title="Kho nhạc tự động chưa được bật" />
  if (res.state === 'error') return <CatalogNotice tone="error" title="Không tải được" onRetry={res.retry} />
  const { rows, more } = res.data
  if (!rows.length && page === 0) return <CatalogNotice title="Kho nhạc chưa có gì" />
  return (
    <>
      {kind === 'tracks' ? (
        <SongList rows={trackRows(rows as MusicTrack[]).map((r, i) => ({ ...r, position: page * 48 + i + 1 }))} head={page === 0} />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] px-2 *:w-auto! *:max-w-none! md:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] md:px-4">
          {kind === 'albums'
            ? (rows as MusicAlbum[]).map((a) => <AlbumCard key={a.id} album={a} />)
            : (rows as MusicArtist[]).map((a) => <ArtistCard key={a.id} artist={a} subtitle={a.genre ?? 'Nghệ sĩ'} />)}
        </div>
      )}
      {last && more && (
        <div className="mt-4 flex justify-center">
          <button
            onClick={onMore}
            className="rounded-full bg-white/[0.08] px-5 py-2.5 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/[0.14]"
          >
            Xem thêm
          </button>
        </div>
      )}
    </>
  )
}

function Loading() {
  return (
    <div className="pt-24 pb-10">
      <div className="mb-8 flex items-end gap-6 px-4 md:px-7">
        <div className="h-44 w-44 animate-pulse rounded-2xl bg-white/[0.07]" />
        <div className="flex-1 space-y-3">
          <div className="h-4 w-20 animate-pulse rounded bg-white/[0.07]" />
          <div className="h-10 w-2/3 animate-pulse rounded bg-white/[0.09]" />
        </div>
      </div>
      <SongListSkeleton rows={6} />
    </div>
  )
}

function Missing({ what }: { what: string }) {
  return (
    <div className="pt-24 pb-10">
      <CatalogNotice title={`Không tìm thấy ${what}`}>
        <Link to="/discover" className="underline hover:text-white">
          Về Bảng xếp hạng
        </Link>
      </CatalogNotice>
    </div>
  )
}

function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="pt-24 pb-10">
      <CatalogNotice tone="error" title="Không tải được" onRetry={onRetry}>
        Kiểm tra kết nối mạng rồi thử lại.
      </CatalogNotice>
    </div>
  )
}
