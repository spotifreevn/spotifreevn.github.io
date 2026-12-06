import { Clock3, Ellipsis, Pause, Play } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { DRAG_TRACK } from '../lib/drag'
import { formatDate, formatTime } from '../lib/format'
import { formatPlays, usePlaysAdded } from '../lib/plays'
import { useIsMobile } from '../lib/platform'
import { usePlayer, useProgress } from '../store/player'
import { ensureDurations, useDuration } from '../store/tracks'
import type { PlayContext, Track } from '../types'
import { ArtistLinks, artistNames } from './ArtistLinks'
import { LikeButton } from './Buttons'
import { Cover } from './Cover'
import { TrackMenu, type MenuState } from './TrackMenu'

export interface TrackRow {
  track: Track
  addedAt?: number
  /** Index in the underlying playlist (for removal). */
  playlistIndex?: number
}

interface Props {
  rows: TrackRow[]
  context: PlayContext
  showAlbum?: boolean
  showCover?: boolean
  showAddedAt?: boolean
  showHeader?: boolean
  showArtist?: boolean
  /** "Lượt nghe" column (uploaded songs). */
  showPlays?: boolean
  playlistId?: string
}

export function Equalizer() {
  return (
    <span className="eq" aria-label="Đang phát">
      <span />
      <span />
      <span />
    </span>
  )
}

export function TrackList({
  rows,
  context,
  showAlbum = true,
  showCover = true,
  showAddedAt = false,
  showHeader = true,
  showArtist = true,
  showPlays = false,
  playlistId,
}: Props) {
  const currentId = usePlayer((s) => s.currentId)
  const sameContext = usePlayer((s) => s.context?.type === context.type && s.context.id === context.id)
  const isPlaying = useProgress((s) => s.isPlaying)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const mobile = useIsMobile()

  useEffect(() => ensureDurations(rows.map((r) => r.track)), [rows])

  const ids = useMemo(() => rows.map((r) => r.track.id), [rows])

  const playAt = useCallback(
    (i: number) => {
      const p = usePlayer.getState()
      if (sameContext && p.currentId === ids[i]) p.toggle()
      else p.playContext(ids, i, context)
    },
    [ids, context, sameContext],
  )

  const cols = [
    '24px',
    'minmax(0,4fr)',
    showAlbum && 'minmax(0,3fr)',
    showPlays && 'minmax(0,2fr)',
    showAddedAt && 'minmax(0,2fr)',
    '128px',
  ]
    .filter(Boolean)
    .join(' ')

  const closeMenu = useCallback(() => setMenu(null), [])

  if (mobile) {
    return (
      <div className="px-2">
        {rows.map((row, i) => (
          <MobileRow
            key={`${i}-${row.track.id}`}
            track={row.track}
            showCover={showCover}
            active={currentId === row.track.id}
            playing={currentId === row.track.id && isPlaying}
            onPlay={() => playAt(i)}
            onMenu={() => setMenu({ x: 0, y: 0, track: row.track, playlistIndex: row.playlistIndex ?? i })}
          />
        ))}
        {menu && <TrackMenu menu={menu} playlistId={playlistId} onClose={closeMenu} />}
      </div>
    )
  }

  return (
    <div className="px-2 md:px-5">
      {showHeader && (
        <div
          className="mb-2 grid h-10 items-center gap-4 border-b border-white/[0.07] px-4 text-[11px] font-bold tracking-[0.14em] text-subdued uppercase"
          style={{ gridTemplateColumns: cols }}
        >
          <div className="text-right">#</div>
          <div>Tiêu đề</div>
          {showAlbum && <div>Album</div>}
          {showPlays && <div className="text-right">Lượt nghe</div>}
          {showAddedAt && <div>Ngày thêm</div>}
          <div className="flex justify-end pr-8">
            <Clock3 size={16} />
          </div>
        </div>
      )}
      {rows.map((row, i) => (
        <Row
          key={`${i}-${row.track.id}`}
          row={row}
          i={i}
          cols={cols}
          active={currentId === row.track.id}
          playing={currentId === row.track.id && isPlaying}
          showAlbum={showAlbum}
          showCover={showCover}
          showAddedAt={showAddedAt}
          showArtist={showArtist}
          showPlays={showPlays}
          onPlay={playAt}
          onMenu={(x, y) => setMenu({ x, y, track: row.track, playlistIndex: row.playlistIndex ?? i })}
        />
      ))}
      {menu && <TrackMenu menu={menu} playlistId={playlistId} onClose={closeMenu} />}
    </div>
  )
}

function MobileRow({
  track,
  showCover,
  active,
  playing,
  onPlay,
  onMenu,
}: {
  track: Track
  showCover: boolean
  active: boolean
  playing: boolean
  onPlay: () => void
  onMenu: () => void
}) {
  return (
    <div
      onClick={onPlay}
      className={`flex items-center gap-3 rounded-xl px-2 py-2 transition-colors active:bg-white/10 ${active ? 'bg-white/[0.06]' : ''}`}
    >
      {showCover && <Cover spec={track.cover} className="h-12 w-12 rounded-lg" />}
      <div className="min-w-0 flex-1">
        <div className={`flex items-center gap-2 truncate ${active ? 'text-accent' : 'text-white'}`}>
          {playing && <Equalizer />}
          <span className="truncate">{track.title}</span>
        </div>
        <div className="truncate text-sm text-subdued">{artistNames(track)}</div>
      </div>
      <button
        aria-label="Tùy chọn khác"
        onClick={(e) => {
          e.stopPropagation()
          onMenu()
        }}
        className="p-2 text-subdued"
      >
        <Ellipsis size={20} />
      </button>
    </div>
  )
}

const Row = memo(function Row({
  row,
  i,
  cols,
  active,
  playing,
  showAlbum,
  showCover,
  showAddedAt,
  showArtist,
  showPlays,
  onPlay,
  onMenu,
}: {
  row: TrackRow
  i: number
  cols: string
  active: boolean
  playing: boolean
  showAlbum: boolean
  showCover: boolean
  showAddedAt: boolean
  showArtist: boolean
  showPlays: boolean
  onPlay: (i: number) => void
  onMenu: (x: number, y: number) => void
}) {
  const t = row.track
  const duration = useDuration(t.id)
  const added = usePlaysAdded((s) => s[t.id] ?? 0)

  return (
    <div
      draggable
      onDragStart={(e) => {
        // Drop on a playlist (or Bài hát đã thích) in the library to add it.
        e.dataTransfer.setData(DRAG_TRACK, t.id)
        e.dataTransfer.setData('text/plain', `${t.title} – ${t.artistName}`)
        e.dataTransfer.effectAllowed = 'copy'
      }}
      onDoubleClick={() => onPlay(i)}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(e.clientX, e.clientY)
      }}
      className={`group grid h-[60px] items-center gap-4 rounded-xl px-4 transition-colors ${active ? 'bg-white/[0.07]' : 'hover:bg-white/[0.05]'}`}
      style={{ gridTemplateColumns: cols }}
    >
      <div className="flex justify-end text-subdued tabular-nums">
        <span className="group-hover:hidden">
          {playing ? <Equalizer /> : <span className={active ? 'text-accent' : ''}>{i + 1}</span>}
        </span>
        <button
          className="hidden text-white group-hover:block"
          aria-label={playing ? 'Tạm dừng' : `Phát ${t.title}`}
          onClick={() => onPlay(i)}
        >
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
      </div>

      <div className="flex min-w-0 items-center gap-3">
        {showCover && <Cover spec={t.cover} className="h-11 w-11 rounded-lg shadow-md" />}
        <div className="min-w-0">
          <div className={`truncate ${active ? 'text-accent' : 'text-white'}`}>{t.title}</div>
          {showArtist && (
            <div className="truncate text-sm text-subdued">
              <ArtistLinks track={t} />
            </div>
          )}
        </div>
      </div>


      {showAlbum && (
        <div className="truncate text-sm text-subdued">
          {t.albumId ? (
            <Link to={`/album/${t.albumId}`} className="hover:text-white hover:underline">
              {t.albumTitle}
            </Link>
          ) : t.local ? (
            'Tệp cục bộ'
          ) : null}
        </div>
      )}

      {showPlays && (
        <div className="truncate text-right text-sm text-subdued tabular-nums">
          {t.plays !== undefined ? formatPlays(t.plays + added) : ''}
        </div>
      )}

      {showAddedAt && (
        <div className="truncate text-sm text-subdued">{row.addedAt ? formatDate(row.addedAt) : ''}</div>
      )}

      <div className="flex items-center justify-end gap-4 text-sm text-subdued">
        <LikeButton trackId={t.id} hideUntilHover />
        <span className="w-10 text-right tabular-nums">{formatTime(duration)}</span>
        <button
          aria-label="Tùy chọn khác"
          className="text-subdued opacity-0 group-hover:opacity-100 hover:text-white"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            onMenu(r.left - 200, r.bottom + 4)
          }}
        >
          <Ellipsis size={18} />
        </button>
      </div>
    </div>
  )
})
