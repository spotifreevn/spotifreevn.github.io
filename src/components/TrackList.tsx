import { ArrowDownUp, ChevronDown, ChevronUp, Clock3, Ellipsis, Pause, Play } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { DRAG_TRACK } from '../lib/drag'
import { formatDate, formatTime } from '../lib/format'
import { formatPlays, usePlaysAdded } from '../lib/plays'
import { useIsMobile } from '../lib/platform'
import { usePlayer, useProgress } from '../store/player'
import { useSettings } from '../store/settings'
import { ensureDurations, useDuration, useTrackStore } from '../store/tracks'
import { nextSort, sortId, sortOptions, sortRows, useListSort, type SortKey, type TrackSort } from '../lib/trackSort'
import type { PlayContext, Track } from '../types'
import { ArtistLinks, artistNames } from './ArtistLinks'
import { LikeButton } from './Buttons'
import { Cover } from './Cover'
import { TrackMenu, type MenuState } from './TrackMenu'
import { t } from '../lib/i18n'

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
  /** "Xóa khỏi danh sách phát này" for a list that isn't in your library (a collaborative playlist you joined). */
  onRemove?: (row: TrackRow) => void
  /** Column headers and the "Sắp xếp" menu re-order the list (default: when the header shows). */
  sortable?: boolean
  /** The page already applied the chosen order (e.g. it sorts more songs than it shows). */
  presorted?: boolean
  /** Name of the list's own order in the "Sắp xếp" menu. */
  defaultOrder?: string
}

/** An E song while "Cho phép nội dung nhạy cảm" is off: shown dimmed, skipped when playing. */
const useHidden = (tk: Track) => useSettings((s) => !s.explicit && !!tk.explicit)

/** The "E" label of songs with explicit content. */
export function ExplicitBadge() {
  return (
    <span
      title={t('Nội dung nhạy cảm')}
      aria-label={t('Nội dung nhạy cảm')}
      className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-[3px] bg-white/60 px-1 text-[10px] leading-none font-bold text-black"
    >
      E
    </span>
  )
}

export function Equalizer() {
  return (
    <span className="eq" aria-label={t('Đang phát')}>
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
  onRemove,
  sortable = showHeader,
  presorted = false,
  defaultOrder = t('Mặc định'),
}: Props) {
  const currentId = usePlayer((s) => s.currentId)
  const sameContext = usePlayer((s) => s.context?.type === context.type && s.context.id === context.id)
  const isPlaying = useProgress((s) => s.isPlaying)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const mobile = useIsMobile()
  // In a narrow panel (side panels open, small window) the album column makes way for the title.
  const [narrow, setNarrow] = useState(false)
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 680))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const albumCol = showAlbum && !narrow

  useEffect(() => ensureDurations(rows.map((r) => r.track)), [rows])

  const [chosenSort, setSort] = useListSort(`${context.type}:${context.id}`)
  const canSort = sortable && rows.length > 1
  const sort = canSort ? chosenSort : null
  // Re-sort once durations are measured or play counts go up, when sorting by them.
  const durations = useTrackStore((s) => (sort?.key === 'duration' ? s.durations : null))
  const playsAdded = usePlaysAdded((s) => (sort?.key === 'plays' ? s : null))
  const shown = useMemo(
    () =>
      presorted || !sort
        ? rows
        : // Keep each song's place in the playlist, for "Xóa khỏi danh sách phát".
          sortRows(
            rows.map((r, i) => ({ ...r, playlistIndex: r.playlistIndex ?? i })),
            sort,
          ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, sort, presorted, durations, playsAdded],
  )

  const ids = useMemo(() => shown.map((r) => r.track.id), [shown])

  // A shared song link (`?song=<id>`): bring that song into view and light it up for a moment.
  const [params] = useSearchParams()
  const song = params.get('song')
  useEffect(() => {
    if (!song || !ids.includes(song)) return
    const tk = setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-song="${CSS.escape(song)}"]`)
      if (!el) return
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      el.classList.remove('song-flash')
      void el.offsetWidth
      el.classList.add('song-flash')
    }, 300)
    return () => clearTimeout(tk)
  }, [song, ids])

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
    albumCol && 'minmax(0,3fr)',
    // Wide enough for its heading ("LƯỢT NGHE" and the sort arrow) in a narrow panel.
    showPlays && 'minmax(7.5rem,2fr)',
    showAddedAt && 'minmax(0,2fr)',
    '128px',
  ]
    .filter(Boolean)
    .join(' ')

  const closeMenu = useCallback(() => setMenu(null), [])
  const options = sortOptions({ album: showAlbum, plays: showPlays, added: showAddedAt }).map((o) =>
    o.sort ? o : { ...o, label: defaultOrder },
  )
  const head = (key: SortKey, label: string, right?: boolean) =>
    canSort ? <SortHeader sortKey={key} label={label} sort={sort} onSort={setSort} right={right} /> : label

  if (mobile) {
    return (
      <div className="px-2">
        {canSort && (
          <div className="flex justify-end px-1 pb-1">
            <SortMenu sort={sort} onSort={setSort} options={options} />
          </div>
        )}
        {shown.map((row, i) => (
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
        {menu && (
          <TrackMenu
            menu={menu}
            playlistId={playlistId}
            onRemove={onRemove && (() => onRemove({ track: menu.track, playlistIndex: menu.playlistIndex }))}
            onClose={closeMenu}
          />
        )}
      </div>
    )
  }

  return (
    <div ref={measure} className="px-2 md:px-5">
      {canSort && (
        <div className="mb-1 flex justify-end">
          <SortMenu sort={sort} onSort={setSort} options={options} />
        </div>
      )}
      {showHeader && (
        <div
          className="mb-2 grid h-10 items-center gap-4 border-b border-white/[0.07] px-4 text-[11px] font-bold tracking-[0.14em] text-subdued uppercase"
          style={{ gridTemplateColumns: cols }}
        >
          <div className="text-right">
            {sort ? (
              <button onClick={() => setSort(null)} title={t('Về {0}', defaultOrder.toLowerCase())} className="hover:text-white">
                #
              </button>
            ) : (
              '#'
            )}
          </div>
          <div className="flex min-w-0 items-center gap-3">
            {head('title', t('Tiêu đề'))}
            {canSort && showArtist && (
              <>
                <span className="text-white/20" aria-hidden>
                  /
                </span>
                {head('artist', t('Nghệ sĩ'))}
              </>
            )}
          </div>
          {albumCol && <div>{head('album', 'Album')}</div>}
          {showPlays && <div className="flex justify-end">{head('plays', t('Lượt nghe'), true)}</div>}
          {showAddedAt && <div>{head('added', t('Ngày thêm'))}</div>}
          <div className="flex justify-end pr-8">
            {canSort ? (
              <SortHeader sortKey="duration" label={<Clock3 size={16} />} title={t('Thời lượng')} sort={sort} onSort={setSort} right />
            ) : (
              <Clock3 size={16} />
            )}
          </div>
        </div>
      )}
      {shown.map((row, i) => (
        <Row
          key={`${i}-${row.track.id}`}
          row={row}
          i={i}
          cols={cols}
          active={currentId === row.track.id}
          playing={currentId === row.track.id && isPlaying}
          showAlbum={albumCol}
          showCover={showCover}
          showAddedAt={showAddedAt}
          showArtist={showArtist}
          showPlays={showPlays}
          onPlay={playAt}
          onMenu={(x, y) => setMenu({ x, y, track: row.track, playlistIndex: row.playlistIndex ?? i })}
        />
      ))}
      {menu && (
        <TrackMenu
          menu={menu}
          playlistId={playlistId}
          onRemove={onRemove && (() => onRemove({ track: menu.track, playlistIndex: menu.playlistIndex }))}
          onClose={closeMenu}
        />
      )}
    </div>
  )
}

/** A column title that sorts the list: first click one way, then the other, then back. */
function SortHeader({
  sortKey,
  label,
  title,
  sort,
  onSort,
  right,
}: {
  sortKey: SortKey
  label: ReactNode
  title?: string
  sort: TrackSort | null
  onSort: (s: TrackSort | null) => void
  right?: boolean
}) {
  const active = sort?.key === sortKey
  const name = title ?? String(label)
  return (
    <button
      onClick={() => onSort(nextSort(sort, sortKey))}
      title={t('Sắp xếp theo {0}', name.toLowerCase())}
      aria-label={t('Sắp xếp theo {0}', name.toLowerCase())}
      aria-pressed={active}
      className={`inline-flex min-w-0 items-center gap-1 uppercase transition hover:text-white ${active ? 'text-accent' : ''} ${right ? 'flex-row-reverse' : ''}`}
    >
      <span className="truncate">{label}</span>
      {active && (sort.dir === 'asc' ? <ChevronUp size={14} strokeWidth={3} /> : <ChevronDown size={14} strokeWidth={3} />)}
    </button>
  )
}

/** "Sắp xếp" menu above the list: every order, including ones without a column. */
function SortMenu({
  sort,
  onSort,
  options,
}: {
  sort: TrackSort | null
  onSort: (s: TrackSort | null) => void
  options: { label: string; sort: TrackSort | null }[]
}) {
  const current = sortId(sort)
  return (
    <label
      className={`relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full pr-2 pl-3 text-[13px] font-semibold transition hover:bg-white/[0.07] hover:text-white ${
        sort ? 'text-accent' : 'text-subdued'
      }`}
    >
      <ArrowDownUp size={14} />
      <span>{options.find((o) => sortId(o.sort) === current)?.label ?? options[0].label}</span>
      <ChevronDown size={14} />
      <select
        aria-label={t('Sắp xếp danh sách')}
        value={current}
        onChange={(e) => onSort(options.find((o) => sortId(o.sort) === e.target.value)?.sort ?? null)}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {options.map((o) => (
          <option key={sortId(o.sort)} value={sortId(o.sort)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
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
  const hidden = useHidden(track)
  return (
    <div
      data-song={track.id}
      onClick={onPlay}
      className={`flex items-center gap-3 rounded-xl px-2 py-2 transition-colors active:bg-white/10 ${active ? 'bg-white/[0.06]' : ''} ${hidden ? 'opacity-40' : ''}`}
    >
      {showCover && <Cover spec={track.cover} className="h-12 w-12 rounded-lg" />}
      <div className="min-w-0 flex-1">
        <div className={`flex items-center gap-2 truncate ${active ? 'text-accent' : 'text-white'}`}>
          {playing && <Equalizer />}
          <span className="truncate">{track.title}</span>
          {track.explicit && <ExplicitBadge />}
        </div>
        <div className="truncate text-sm text-subdued">{artistNames(track)}</div>
      </div>
      <button
        aria-label={t('Tùy chọn khác')}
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
  const tk = row.track
  const duration = useDuration(tk.id)
  const added = usePlaysAdded((s) => s[tk.id] ?? 0)
  const hidden = useHidden(tk)

  return (
    <div
      data-song={tk.id}
      draggable
      onDragStart={(e) => {
        // Drop on a playlist (or Bài hát đã thích) in the library to add it.
        e.dataTransfer.setData(DRAG_TRACK, tk.id)
        e.dataTransfer.setData('text/plain', `${tk.title} – ${tk.artistName}`)
        e.dataTransfer.effectAllowed = 'copy'
      }}
      onDoubleClick={() => onPlay(i)}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(e.clientX, e.clientY)
      }}
      className={`group grid h-[60px] items-center gap-4 rounded-xl px-4 transition-colors ${active ? 'bg-white/[0.07]' : 'hover:bg-white/[0.05]'} ${hidden ? 'opacity-40' : ''}`}
      title={hidden ? t('Nội dung nhạy cảm: đang tắt trong Cài đặt') : undefined}
      style={{ gridTemplateColumns: cols }}
    >
      <div className="flex justify-end text-subdued tabular-nums">
        <span className="group-hover:hidden">{playing ? <Equalizer /> : <span className={active ? 'text-accent' : ''}>{i + 1}</span>}</span>
        <button
          className="hidden text-white group-hover:block"
          aria-label={playing ? t('Tạm dừng') : t('Phát {0}', tk.title)}
          onClick={() => onPlay(i)}
        >
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
      </div>

      <div className="flex min-w-0 items-center gap-3">
        {showCover && <Cover spec={tk.cover} className="h-11 w-11 rounded-lg shadow-md" />}
        <div className="min-w-0">
          <div className={`flex items-center gap-2 ${active ? 'text-accent' : 'text-white'}`}>
            <span className="truncate">{tk.title}</span>
            {tk.explicit && <ExplicitBadge />}
          </div>
          {showArtist && (
            <div className="truncate text-sm text-subdued">
              <ArtistLinks track={tk} />
            </div>
          )}
        </div>
      </div>

      {showAlbum && (
        <div className="truncate text-sm text-subdued">
          {tk.albumId ? (
            <Link to={`/album/${tk.albumId}`} className="hover:text-white hover:underline">
              {tk.albumTitle}
            </Link>
          ) : tk.local ? (
            t('Tệp cục bộ')
          ) : null}
        </div>
      )}

      {showPlays && (
        <div className="truncate text-right text-sm text-subdued tabular-nums">
          {tk.plays !== undefined ? formatPlays(tk.plays + added) : ''}
        </div>
      )}

      {showAddedAt && <div className="truncate text-sm text-subdued">{row.addedAt ? formatDate(row.addedAt) : ''}</div>}

      <div className="flex items-center justify-end gap-4 text-sm text-subdued">
        <LikeButton trackId={tk.id} hideUntilHover />
        <span className="w-10 text-right tabular-nums">{formatTime(duration)}</span>
        <button
          aria-label={t('Tùy chọn khác')}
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
