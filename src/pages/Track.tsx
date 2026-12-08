import { Gift, Link2, Share2, Timer } from 'lucide-react'
import { openGift } from '../components/Gift'
import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { LikeButton, PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import { ContextMenu, type MenuItem } from '../components/ContextMenu'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { Cover } from '../components/Cover'
import { shareLink, trackLink } from '../components/LibraryMenu'
import { useLyrics } from '../components/LyricsView'
import { LyricsCardButton } from '../components/LyricsCard'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { ArtistLinks, artistNames } from '../components/ArtistLinks'
import { albumById, albumsByArtist, tracksByArtist } from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { formatNumber, formatTime } from '../lib/format'
import { t } from '../lib/i18n'
import { currentTime, usePlayer, useProgress } from '../store/player'
import { useTrack } from '../store/tracks'
import type { PlayContext, Track } from '../types'
import NotFound from './NotFound'

/** "?t=83" or "?t=1:23" → seconds. */
export function parseStart(raw: string | null): number {
  if (!raw) return 0
  const parts = raw.split(':').map(Number)
  if (parts.some((n) => !isFinite(n) || n < 0)) return 0
  return Math.floor(parts.reduce((sum, n) => sum * 60 + n, 0))
}

/** Play a song within its album (or its artist's songs), from `at` seconds. */
export function playTrack(track: Track, at = 0) {
  const album = track.albumId ? albumById[track.albumId] : undefined
  const ids = album?.trackIds.includes(track.id) ? album.trackIds : [track.id]
  const ctx: PlayContext = album
    ? { type: 'album', id: album.id, name: album.title }
    : { type: 'artist', id: track.artistId, name: track.artistName }
  const p = usePlayer.getState()
  // Already loaded (paused): carry on from there rather than start the list again.
  if (p.currentId === track.id) {
    if (at > 0) p.seek(at)
    if (!useProgress.getState().isPlaying) p.toggle()
    return
  }
  p.playContext(ids, ids.indexOf(track.id), ctx)
  // Set before the file has loaded, the browser starts it there once it can.
  if (at > 0 && usePlayer.getState().currentId === track.id) p.seek(at)
}

/** "Bài hát": one song's own page, the one a shared song link opens (from a moment in it with ?t=). */
export default function TrackPage() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const track = useTrack(id)
  const color = useCoverColor(track?.cover)
  const start = parseStart(params.get('t'))
  const isCurrent = usePlayer((s) => s.currentId === id)
  const playing = useProgress((s) => s.isPlaying) && isCurrent
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const resolve = useResolveContext()

  const popular = useMemo(() => {
    if (!track?.artistId) return []
    return [...tracksByArtist(track.artistId)]
      .filter((tk) => tk.id !== track.id)
      .sort((a, b) => (b.plays ?? 0) - (a.plays ?? 0))
      .slice(0, 5)
      .map((tk) => ({ track: tk }))
  }, [track])

  if (!track) return <NotFound />
  const album = track.albumId ? albumById[track.albumId] : undefined
  const artistCtx: PlayContext = { type: 'artist', id: track.artistId, name: track.artistName }
  const more = (track.artistId ? albumsByArtist(track.artistId) : [])
    .map((a) => resolve({ type: 'album', id: a.id, name: a.title }))
    .filter((x): x is ResolvedContext => !!x)

  const onPlay = () => (isCurrent ? usePlayer.getState().toggle() : playTrack(track, start))
  const shareItems = (): MenuItem[] => {
    const at = isCurrent ? Math.floor(currentTime()) : 0
    const title = `${track.title} – ${artistNames(track)}`
    return [
      { label: t('Sao chép liên kết bài hát'), icon: <Link2 size={16} />, onSelect: () => void shareLink(trackLink(track.id), title) },
      ...(at >= 1
        ? [
            {
              label: t('Chia sẻ từ {0}', formatTime(at)),
              icon: <Timer size={16} />,
              onSelect: () => void shareLink(trackLink(track.id, at), title),
            },
          ]
        : []),
    ]
  }

  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        backdrop={track.cover.image}
        kind={t('Bài hát')}
        title={track.title}
        cover={<Cover spec={track.cover} eager className="h-full w-full rounded-none" />}
        meta={
          <>
            <span className="font-bold text-white">
              <ArtistLinks track={track} className="hover:underline" />
            </span>
            {album && (
              <>
                <Dot />
                <Link to={`/album/${album.id}`} className="hover:underline">
                  {album.title}
                </Link>
              </>
            )}
            {album?.year && (
              <>
                <Dot />
                <span>{album.year}</span>
              </>
            )}
            {!!track.duration && (
              <>
                <Dot />
                <span>{formatTime(track.duration)}</span>
              </>
            )}
            {!!track.plays && (
              <>
                <Dot />
                <span>{t('{0} lượt nghe', formatNumber(track.plays))}</span>
              </>
            )}
          </>
        }
      />
      <ActionBar color={color}>
        <PlayButton size="lg" playing={playing} onClick={onPlay} />
        <div className="glass-soft flex h-11 w-11 items-center justify-center rounded-full">
          <LikeButton trackId={track.id} size={22} />
        </div>
        <button
          aria-label={t('Chia sẻ bài hát')}
          title={t('Chia sẻ bài hát')}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setMenu({ x: r.left, y: r.bottom + 6 })
          }}
          className="glass-soft flex h-11 w-11 items-center justify-center rounded-full text-white/80 transition hover:scale-105 hover:bg-white/10 hover:text-white"
        >
          <Share2 size={20} />
        </button>
        <button
          aria-label={t('Gửi tặng bài hát')}
          title={t('Gửi tặng bài hát')}
          onClick={() => openGift(track)}
          className="glass-soft flex h-11 w-11 items-center justify-center rounded-full text-white/80 transition hover:scale-105 hover:bg-white/10 hover:text-white"
        >
          <Gift size={20} />
        </button>
        {start > 0 && !playing && (
          <button
            onClick={() => playTrack(track, start)}
            className="glass-soft flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold whitespace-nowrap transition hover:bg-white/10"
          >
            <Timer size={16} className="text-accent" />
            {t('Phát từ {0}', formatTime(start))}
          </button>
        )}
      </ActionBar>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={shareItems()} title={track.title} onClose={() => setMenu(null)} />}

      {track.hasLyrics && <LyricsPreview track={track} />}

      {popular.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 px-4 text-2xl leading-[1.25] font-bold tracking-[-0.01em] md:px-7">
            {t('Bài phổ biến khác của {0}', track.artistName)}
          </h2>
          <TrackList rows={popular} context={artistCtx} showHeader={false} showPlays />
        </section>
      )}

      {more.length > 0 && (
        <div className="mt-10">
          <Shelf title={t('Thêm từ {0}', track.artistName)} to={`/artist/${track.artistId}`}>
            {more.map((i) => (
              <ContextCard key={i.ctx.id} item={i} />
            ))}
          </Shelf>
        </div>
      )}
    </div>
  )
}

/** The words, plain (no times): the first verses, the rest one click away. */
function LyricsPreview({ track }: { track: Track }) {
  const loaded = useLyrics(track)
  const [all, setAll] = useState(false)
  const lines = loaded?.lyrics?.lines.filter((l) => l.text).map((l) => l.text) ?? []
  if (!lines.length) return null
  const shown = all ? lines : lines.slice(0, 10)
  return (
    <section className="mt-2 px-4 md:px-7">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl leading-[1.25] font-bold tracking-[-0.01em]">{t('Lời bài hát')}</h2>
        <LyricsCardButton track={track} lyrics={loaded?.lyrics} />
      </div>
      <div className="max-w-2xl space-y-1 text-lg leading-[1.45] font-semibold text-white/80">
        {shown.map((l, i) => (
          <p key={i}>{l}</p>
        ))}
      </div>
      {lines.length > 10 && (
        <button onClick={() => setAll(!all)} className="mt-3 text-sm font-bold text-subdued transition hover:text-white">
          {all ? t('Thu gọn') : t('Xem thêm')}
        </button>
      )}
    </section>
  )
}
