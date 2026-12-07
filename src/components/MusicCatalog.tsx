import { AlertCircle, Clock3, ExternalLink, Pause, Play, RefreshCw } from 'lucide-react'
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { coverFromString, formatTime } from '../lib/format'
import { APPLE_BADGE, year, type Chart, type ChartEntry, type MusicAlbum, type MusicArtist, type MusicTrack } from '../lib/music'
import { togglePreview, usePreview } from '../lib/preview'
import { appleSongId, probeAppleMusic, useAppleMusic } from '../lib/applemusic'
import { playableId, playCatalog } from '../lib/catalogPlay'
import { useYouTubeMatch } from '../lib/youtubeMatch'
import { usePlayer, useProgress } from '../store/player'
import type { CoverSpec } from '../types'
import { Cover } from './Cover'

/**
 * Pieces for the synced music catalog (lib/music): charts, albums and artists from music APIs.
 * Same look as the rest of Spotifree; what differs is honesty about playback: these songs show
 * a 30-second sample at most, always beside Apple's "Listen on Apple Music" badge.
 */

export const coverOf = (id: string, image: string | null | undefined): CoverSpec => ({ ...coverFromString(id), image: image ?? undefined })

export const albumPath = (id: string) => `/discover/album/${id}`
export const artistPath = (id: string) => `/discover/artist/${id}`
export const trackPath = (id: string) => `/discover/track/${id}`

/** Apple's official badge, linking to the song, album or artist on Apple Music. */
export function AppleMusicBadge({ href, className = '' }: { href: string | null | undefined; className?: string }) {
  if (!href) return null
  return (
    <a href={href} target="_blank" rel="noreferrer" className={`inline-block shrink-0 transition hover:opacity-85 ${className}`}>
      <img src={APPLE_BADGE} alt="Nghe trên Apple Music" className="h-10 w-auto" loading="lazy" />
    </a>
  )
}

/** Play / pause a song's sample, with its progress as a ring. Nothing at all when there's no sample. */
export function PreviewButton({ track, size = 34 }: { track: Pick<MusicTrack, 'id' | 'title' | 'preview_url'>; size?: number }) {
  const active = usePreview((s) => s.id === track.id)
  const playing = usePreview((s) => s.id === track.id && s.playing)
  const progress = usePreview((s) => (s.id === track.id ? s.progress : 0))
  if (!track.preview_url) return null
  const r = size / 2 - 2
  const c = 2 * Math.PI * r
  return (
    <button
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        togglePreview(track.id, track.preview_url!)
      }}
      aria-label={`${playing ? 'Dừng' : 'Nghe thử'} 30 giây: ${track.title}`}
      title={playing ? 'Dừng nghe thử' : 'Nghe thử 30 giây'}
      className="glass-btn relative flex shrink-0 items-center justify-center rounded-full text-white transition hover:scale-105"
      style={{ width: size, height: size }}
    >
      <svg className="pointer-events-none absolute inset-0 -rotate-90" width={size} height={size} aria-hidden>
        {active && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="2"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - progress)}
            strokeLinecap="round"
          />
        )}
      </svg>
      {playing ? (
        <Pause size={size * 0.42} fill="currentColor" />
      ) : (
        <Play size={size * 0.42} fill="currentColor" className="translate-x-px" />
      )}
    </button>
  )
}

/** The list a row belongs to, so playing one song plays on through the rest (like an album). */
const ListContext = createContext<{ list: MusicTrack[]; name: string }>({ list: [], name: 'Kho nhạc' })

/** The id the player uses for this song now (Studio upload, Apple Music once connected, its YouTube video), or null. */
export function usePlayableId(t: MusicTrack | null | undefined) {
  const apple = useAppleMusic((s) => s.status === 'connected')
  const youtube = useYouTubeMatch((s) => s.status === 'on')
  const none = useYouTubeMatch((s) => s.none)
  return t ? playableId(t, apple, youtube, none) : null
}

/**
 * Play a song in full in the main player (timeline, queue, listen count): the Studio upload, or
 * Apple Music for a connected subscriber. Plays on through the list it is in.
 */
export function FullPlayButton({ track, list, name, size = 34 }: { track: MusicTrack; list?: MusicTrack[]; name?: string; size?: number }) {
  const ctx = useContext(ListContext)
  const id = usePlayableId(track)
  const current = usePlayer((s) => !!id && s.currentId === id)
  const playing = useProgress((s) => s.isPlaying) && current
  if (!id) return null
  const via = id.startsWith('am-')
    ? 'Phát cả bài qua Apple Music'
    : id.startsWith('yt-')
      ? 'Phát cả bài từ video chính thức trên YouTube'
      : 'Phát cả bài trên Spotifree'
  return (
    <button
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (current) return usePlayer.getState().toggle()
        playCatalog(list ?? (ctx.list.length ? ctx.list : [track]), name ?? ctx.name, track)
      }}
      aria-label={`${playing ? 'Tạm dừng' : 'Phát'}: ${track.title}`}
      title={playing ? 'Tạm dừng' : via}
      className="flex shrink-0 items-center justify-center rounded-full bg-accent text-on-accent shadow-md transition hover:scale-105"
      style={{ width: size, height: size }}
    >
      {playing ? (
        <Pause size={size * 0.42} fill="currentColor" />
      ) : (
        <Play size={size * 0.42} fill="currentColor" className="translate-x-px" />
      )}
    </button>
  )
}

/** "Phát": a whole album, an artist's songs… from the first song that can play in full. */
export function PlayAllButton({ list, name, size = 56 }: { list: MusicTrack[]; name: string; size?: number }) {
  const apple = useAppleMusic((s) => s.status === 'connected')
  const youtube = useYouTubeMatch((s) => s.status === 'on')
  const none = useYouTubeMatch((s) => s.none)
  const ids = list.map((t) => playableId(t, apple, youtube, none)).filter(Boolean)
  const context = usePlayer((s) => s.context?.id === `catalog:${name}`)
  const playing = useProgress((s) => s.isPlaying) && context
  if (!ids.length) return null
  return (
    <button
      onClick={() => (context ? usePlayer.getState().toggle() : playCatalog(list, name))}
      aria-label={playing ? `Tạm dừng ${name}` : `Phát ${name}`}
      title={`${ids.length}/${list.length} bài nghe được cả bài`}
      className="flex shrink-0 items-center justify-center rounded-full bg-accent text-on-accent shadow-lg transition hover:scale-105"
      style={{ width: size, height: size }}
    >
      {playing ? (
        <Pause size={size * 0.4} fill="currentColor" />
      ) : (
        <Play size={size * 0.4} fill="currentColor" className="translate-x-0.5" />
      )}
    </button>
  )
}

/** The row's button: the full song when it can play, else the sample, else a link out. */
function RowAction({ row, size }: { row: SongRow; size?: number }) {
  const t = row.track
  const id = usePlayableId(t)
  if (t && id) return <FullPlayButton track={t} size={size} />
  if (t?.preview_url) return <PreviewButton track={t} size={size} />
  return <OpenLink href={t?.external_url ?? row.externalUrl} />
}

/** Whether this row is the one playing, sample or full song. */
function useRowCurrent(t: MusicTrack | null) {
  const sample = usePreview((s) => !!t && s.id === t.id)
  const id = usePlayableId(t)
  const full = usePlayer((s) => !!id && s.currentId === id)
  return sample || full
}

/**
 * Under a list with songs that only have a sample: how to hear them in full (Apple Music), or
 * why not yet. Nothing when Apple Music isn't offered on this site or device.
 */
export function AppleMusicHint({ list }: { list: MusicTrack[] }) {
  const status = useAppleMusic((s) => s.status)
  useEffect(() => {
    if (status === 'unknown') void probeAppleMusic()
  }, [status])
  const apple = status === 'connected'
  const youtube = useYouTubeMatch((s) => s.status === 'on')
  const missing = !youtube && list.some((t) => !playableId(t, apple, false) && appleSongId(t.external_url))
  if (!missing || !['disconnected', 'no-subscription', 'error'].includes(status)) return null
  return (
    <div className="mx-4 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-white/[0.04] px-4 py-3 text-sm ring-1 ring-white/[0.07] md:mx-7">
      <span className="min-w-0 flex-1 text-subdued">
        {status === 'no-subscription'
          ? 'Tài khoản Apple Music của bạn chỉ nghe được đoạn thử 30 giây. Cần gói Apple Music để nghe cả bài.'
          : status === 'error'
            ? 'Apple Music đang lỗi kết nối, các bài này tạm thời chỉ nghe thử 30 giây.'
            : 'Các bài có nút tròn trong suốt chỉ nghe thử 30 giây. Kết nối Apple Music (cần gói Apple Music) để nghe cả bài ngay trên Spotifree.'}
      </span>
      <Link
        to="/settings#apple-music"
        className="shrink-0 rounded-full bg-white px-4 py-1.5 text-[13px] font-bold text-black transition hover:scale-[1.03]"
      >
        {status === 'disconnected' ? 'Kết nối Apple Music' : 'Xem cài đặt'}
      </Link>
    </div>
  )
}

/** "Chỉ thông tin" unless the song plays in full here. */
function RowTag({ track }: { track: MusicTrack }) {
  return usePlayableId(track) ? null : <AvailabilityTag track={track} />
}

/** "Chỉ thông tin": a song Spotifree can't play at all (no sample either). Songs with a sample show its button instead. */
export function AvailabilityTag({ track }: { track: Pick<MusicTrack, 'availability'> }) {
  if (track.availability !== 'metadata') return null
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-subdued ring-1 ring-white/12 ring-inset"
      title="Spotifree chưa có quyền phát bài này, kể cả nghe thử"
    >
      Chỉ thông tin
    </span>
  )
}

export interface SongRow {
  key: string
  position?: number
  track: MusicTrack | null
  /** As the chart printed it, for rows without catalog details. */
  name: string
  artistName: string | null
  externalUrl: string | null
}

export const entryRows = (entries: ChartEntry[]): SongRow[] =>
  entries.map((e) => ({
    key: `${e.position}:${e.track?.id ?? e.name}`,
    position: e.position,
    track: e.track,
    name: e.track?.title ?? e.name,
    artistName: e.track?.artist_name ?? e.artist_name,
    externalUrl: e.external_url,
  }))

export const trackRows = (tracks: MusicTrack[], numbered: 'position' | 'track' = 'position'): SongRow[] =>
  tracks.map((t, i) => ({
    key: t.id,
    position: numbered === 'track' ? (t.track_number ?? i + 1) : i + 1,
    track: t,
    name: t.title,
    artistName: t.artist_name,
    externalUrl: t.external_url,
  }))

/** An artist's picture: their own, or the artwork of one of their songs or albums on the charts. */
export function artistImage(charts: Record<string, Chart>, artistId: string) {
  for (const c of Object.values(charts))
    for (const e of c.entries) {
      if (e.artist?.id === artistId && e.artist.image_url) return e.artist.image_url
      if (e.track?.artist_id === artistId && e.track.artwork_url) return e.track.artwork_url
      if (e.album?.artist_id === artistId && e.album.artwork_url) return e.album.artwork_url
    }
  return null
}

/** A list of songs: number, artwork, title, artist, album, length, sample. */
export function SongList({
  rows,
  showAlbum = true,
  numbered = true,
  head = true,
  name = 'Kho nhạc',
}: {
  rows: SongRow[]
  showAlbum?: boolean
  numbered?: boolean
  head?: boolean
  /** What "Đang phát từ" says when a song of this list plays. */
  name?: string
}) {
  const wide = useWide()
  const list = useMemo(() => rows.map((r) => r.track).filter((t): t is MusicTrack => !!t), [rows])
  const cols = `${numbered ? '2.25rem ' : ''}minmax(0,3fr) ${showAlbum && wide.on ? 'minmax(0,2fr) ' : ''}3.5rem 8rem`
  const ctx = useMemo(() => ({ list, name }), [list, name])
  return (
    <ListContext.Provider value={ctx}>
      <div ref={wide.ref} className="px-2 md:px-5">
        {head && wide.on && (
          <div
            className="mb-2 grid h-10 items-center gap-4 border-b border-white/[0.07] px-4 text-[11px] font-bold tracking-[0.14em] text-subdued uppercase"
            style={{ gridTemplateColumns: cols }}
          >
            {numbered && <div className="text-right">#</div>}
            <div>Tiêu đề</div>
            {showAlbum && <div>Album</div>}
            <div className="flex justify-end" title="Thời lượng" aria-label="Thời lượng">
              <Clock3 size={15} />
            </div>
            <div />
          </div>
        )}
        <ol>
          {rows.map((row, i) =>
            wide.on ? (
              <WideRow key={row.key} row={row} n={row.position ?? i + 1} cols={cols} numbered={numbered} showAlbum={showAlbum} />
            ) : (
              <NarrowRow key={row.key} row={row} n={row.position ?? i + 1} numbered={numbered} />
            ),
          )}
        </ol>
      </div>
      <AppleMusicHint list={list} />
    </ListContext.Provider>
  )
}

/** Compact numbered songs in columns (home page). */
export function CompactSongs({ rows, name = 'Kho nhạc' }: { rows: SongRow[]; name?: string }) {
  const list = useMemo(() => rows.map((r) => r.track).filter((t): t is MusicTrack => !!t), [rows])
  const ctx = useMemo(() => ({ list, name }), [list, name])
  return (
    <ListContext.Provider value={ctx}>
      <ol className="grid grid-cols-1 gap-x-4 px-2 md:grid-cols-2 md:px-5 2xl:grid-cols-3">
        {rows.map((row, i) => (
          <NarrowRow key={row.key} row={row} n={row.position ?? i + 1} numbered />
        ))}
      </ol>
      <AppleMusicHint list={list} />
    </ListContext.Provider>
  )
}

/** Below 640px of room the list drops the album and duration columns. */
function useWide() {
  const [on, setOn] = useState(true)
  const ro = useRef<ResizeObserver | null>(null)
  const ref = (el: HTMLDivElement | null) => {
    ro.current?.disconnect()
    if (!el) return
    ro.current = new ResizeObserver(([e]) => setOn(e.contentRect.width >= 640))
    ro.current.observe(el)
  }
  useEffect(() => () => ro.current?.disconnect(), [])
  return { ref, on }
}

function Title({ row }: { row: SongRow }) {
  const t = row.track
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-2">
        {t ? (
          <Link to={trackPath(t.id)} className="truncate text-white hover:underline">
            {row.name}
          </Link>
        ) : (
          <span className="truncate text-white">{row.name}</span>
        )}
        {t?.explicit && (
          <span
            className="shrink-0 rounded-[3px] bg-white/60 px-1 text-[9px] leading-[14px] font-bold text-black"
            title="Lời bài hát nhạy cảm"
          >
            E
          </span>
        )}
      </div>
      <div className="truncate text-sm text-subdued">
        {t?.artist_id ? (
          <Link to={artistPath(t.artist_id)} className="hover:text-white hover:underline">
            {t.artist_name}
          </Link>
        ) : (
          row.artistName
        )}
      </div>
    </div>
  )
}

function WideRow({ row, n, cols, numbered, showAlbum }: { row: SongRow; n: number; cols: string; numbered: boolean; showAlbum: boolean }) {
  const t = row.track
  const current = useRowCurrent(t)
  return (
    <li
      className={`group grid h-[60px] items-center gap-4 rounded-xl px-4 transition-colors ${current ? 'bg-white/[0.07]' : 'hover:bg-white/[0.05]'}`}
      style={{ gridTemplateColumns: cols }}
    >
      {numbered && <div className={`text-right tabular-nums ${current ? 'text-accent' : 'text-subdued'}`}>{n}</div>}
      <div className="flex min-w-0 items-center gap-3">
        <RowCover row={row} className="h-11 w-11 rounded-lg shadow-md" />
        <Title row={row} />
      </div>
      {showAlbum && (
        <div className="truncate text-sm text-subdued">
          {t?.album_id ? (
            <Link to={albumPath(t.album_id)} className="hover:text-white hover:underline">
              {t.album_title}
            </Link>
          ) : (
            (t?.album_title ?? '')
          )}
        </div>
      )}
      <div className="text-right text-sm text-subdued tabular-nums">{t?.duration_ms ? formatTime(t.duration_ms / 1000) : ''}</div>
      <div className="flex min-w-0 items-center justify-end gap-2">
        {t ? <RowTag track={t} /> : null}
        <RowAction row={row} />
      </div>
    </li>
  )
}

function NarrowRow({ row, n, numbered }: { row: SongRow; n: number; numbered: boolean }) {
  const t = row.track
  const current = useRowCurrent(t)
  return (
    <li className={`flex items-center gap-3 rounded-xl px-2 py-2 ${current ? 'bg-white/[0.06]' : ''}`}>
      {numbered && <span className={`w-6 shrink-0 text-right text-sm tabular-nums ${current ? 'text-accent' : 'text-subdued'}`}>{n}</span>}
      <RowCover row={row} className="h-12 w-12 rounded-lg" />
      <div className="min-w-0 flex-1">
        <Title row={row} />
      </div>
      <RowAction row={row} size={36} />
    </li>
  )
}

/** The artwork, opening the album when there is one. */
function RowCover({ row, className }: { row: SongRow; className: string }) {
  const t = row.track
  const cover = <Cover spec={coverOf(t?.id ?? row.key, t?.artwork_url)} className={className} />
  if (!t?.album_id) return cover
  return (
    <Link
      to={albumPath(t.album_id)}
      aria-label={`Album ${t.album_title ?? ''}`}
      title={t.album_title ?? undefined}
      className="shrink-0 transition hover:opacity-80"
    >
      {cover}
    </Link>
  )
}

function OpenLink({ href }: { href: string | null | undefined }) {
  if (!href) return <span className="w-[34px]" />
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label="Mở ở dịch vụ nghe nhạc"
      title="Mở ở dịch vụ nghe nhạc"
      className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full text-subdued transition hover:bg-white/10 hover:text-white"
    >
      <ExternalLink size={16} />
    </a>
  )
}

/** Album card, like the home page's. */
export function AlbumCard({ album, subtitle }: { album: MusicAlbum; subtitle?: string }) {
  return (
    <Link
      to={albumPath(album.id)}
      className="group lift w-[42vw] max-w-[196px] shrink-0 snap-start rounded-2xl p-2.5 hover:bg-white/[0.06] md:w-[180px] md:p-3"
    >
      <div className="relative mb-3">
        <Cover spec={coverOf(album.id, album.artwork_url)} className="aspect-square w-full rounded-xl shadow-card" />
        <div className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-white/10 ring-inset" />
      </div>
      <div className="truncate text-[15px] font-semibold">{album.title}</div>
      <div className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-subdued">
        {subtitle ?? [year(album.release_date), album.kind, album.artist_name].filter(Boolean).join(' • ')}
      </div>
    </Link>
  )
}

/** Artist card (round). Apple gives no artist photos without its paid API: their latest artwork stands in. */
export function ArtistCard({
  artist,
  image,
  subtitle = 'Nghệ sĩ',
}: {
  artist: Pick<MusicArtist, 'id' | 'name' | 'image_url'>
  image?: string | null
  subtitle?: string
}) {
  return (
    <Link
      to={artistPath(artist.id)}
      className="group lift w-[42vw] max-w-[196px] shrink-0 snap-start rounded-2xl p-2.5 hover:bg-white/[0.06] md:w-[180px] md:p-3"
    >
      <div className="relative mb-3">
        <Cover spec={coverOf(artist.id, artist.image_url ?? image)} round className="aspect-square w-full shadow-card" />
        <div className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-white/10 ring-inset" />
      </div>
      <div className="truncate text-center text-[15px] font-semibold">{artist.name}</div>
      <div className="mt-0.5 truncate text-center text-[13px] text-subdued">{subtitle}</div>
    </Link>
  )
}

/** Grey blocks shaped like a song list while it loads. */
export function SongListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-1 px-4 md:px-9" aria-label="Đang tải" role="status">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-[60px] items-center gap-3">
          <div className="h-11 w-11 animate-pulse rounded-lg bg-white/[0.07]" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-2/5 animate-pulse rounded bg-white/[0.08]" />
            <div className="h-3 w-1/4 animate-pulse rounded bg-white/[0.05]" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Empty / error / not set up, with an optional retry. */
export function CatalogNotice({
  tone = 'empty',
  title,
  children,
  onRetry,
}: {
  tone?: 'empty' | 'error'
  title: string
  children?: ReactNode
  onRetry?: () => void
}) {
  return (
    <div className="glass-soft mx-4 rounded-3xl p-6 md:mx-7 md:p-7" role={tone === 'error' ? 'alert' : undefined}>
      <div className="flex items-start gap-3">
        {tone === 'error' && <AlertCircle size={20} className="mt-0.5 shrink-0 text-accent" />}
        <div className="min-w-0">
          <div className="text-lg font-bold">{title}</div>
          {children && <div className="mt-1 text-sm leading-relaxed text-subdued">{children}</div>}
          {onRetry && (
            <button
              onClick={onRetry}
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/[0.08] px-4 py-2 text-sm font-semibold ring-1 ring-white/10 transition hover:bg-white/[0.13]"
            >
              <RefreshCw size={14} /> Thử lại
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** Where the data comes from, as the providers' terms ask. */
export function CatalogCredits({ musicbrainz = false }: { musicbrainz?: boolean }) {
  return (
    <p className="mx-4 mt-6 text-xs leading-relaxed text-subdued md:mx-7">
      Bảng xếp hạng, thông tin bài hát, ảnh bìa và đoạn nghe thử từ Apple Music.
      {musicbrainz && (
        <>
          {' '}
          Mã bản thu, quốc gia và bí danh từ{' '}
          <a href="https://musicbrainz.org" target="_blank" rel="noreferrer" className="underline hover:text-white">
            MusicBrainz
          </a>
          .
        </>
      )}{' '}
      Spotifree chưa có quyền phát trọn các bài này; nghe đầy đủ trên dịch vụ của nhà cung cấp.
    </p>
  )
}

/** A link to the same thing in Spotifree's own library (uploaded in Studio), where it plays in full. */
export function OnSpotifree({ to, children = 'Nghe trên Spotifree' }: { to: string; children?: ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-bold text-on-accent shadow-lg transition hover:scale-[1.03]"
    >
      <Play size={16} fill="currentColor" />
      {children}
    </Link>
  )
}
