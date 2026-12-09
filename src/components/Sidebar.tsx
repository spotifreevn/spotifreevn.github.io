import {
  ArrowDownUp,
  Check,
  Compass,
  Download,
  Folder,
  FolderPlus,
  House,
  Library,
  ListMusic,
  Pin,
  Plus,
  Search,
  Volume2,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { albumArtistName, albumById, artistById } from '../data/catalog'
import { DRAG_PLAYLIST, DRAG_TRACK } from '../lib/drag'
import { normalize } from '../lib/format'
import { isElectron } from '../lib/platform'
import { useAuth } from '../store/auth'
import { blendName, createBlend, useBlends } from '../store/blends'
import { resizeSidebar, SIDEBAR, toggleSidebar, useLargeScreen, useLayout, useSidebarWide } from '../store/layout'
import { useLibrary } from '../store/library'
import { useContextState, useProgress } from '../store/player'
import { asPlaylist, sharedPath, useSocial } from '../store/social'
import { getTrack, useTrackStore } from '../store/tracks'
import { toast } from '../store/ui'
import type { ContextType, LibraryKey } from '../types'
import { BlendCover } from './BlendCover'
import { Cover, LikedCover, LocalCover, PlaylistCover } from './Cover'
import { useLibraryMenu } from './LibraryMenu'
import { Logo } from './Logo'
import { ResizeHandle } from './ResizeHandle'
import { viError } from '../lib/errors'
import { t } from '../lib/i18n'

type Filter = 'all' | 'playlist' | 'album' | 'artist'
type Sort = 'recent' | 'added' | 'alpha'
type Tip = { title: string; sub?: string; left: number; top: number }

const sorts = (): [Sort, string][] => [
  ['recent', t('Gần đây')],
  ['added', t('Mới thêm gần đây')],
  ['alpha', t('Thứ tự chữ cái')],
]

/** Desktop navigation: one glass column with the logo, main links and the library. */
export function Sidebar() {
  const large = useLargeScreen()
  const wide = useSidebarWide()
  const width = useLayout((s) => s.sidebarWidth)
  const navIndex = ['/', '/search'].indexOf(useLocation().pathname)
  const live = useProgress((s) => s.isPlaying)
  const [tip, setTip] = useState<Tip | null>(null)
  // Icons only: a glass label slides out beside whatever the pointer (or the keyboard) is on.
  const showTip = (e: SyntheticEvent<HTMLElement>) => {
    if (wide) return
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]')
    if (!el || el.getAttribute('aria-expanded') === 'true') return setTip(null)
    const r = el.getBoundingClientRect()
    const a = e.currentTarget.getBoundingClientRect()
    // Screen positions are zoomed by the text size setting; the label's own CSS pixels are zoomed again.
    const zoom = a.width / (e.currentTarget.offsetWidth || a.width) || 1
    setTip({ title: el.dataset.tip ?? '', sub: el.dataset.tipSub, left: a.right / zoom + 10, top: (r.top + r.height / 2) / zoom })
  }
  const hideTip = () => setTip(null)
  return (
    <div className="relative hidden shrink-0 md:flex" style={{ width: wide ? width : SIDEBAR.collapsed }}>
      <aside
        aria-label={t('Điều hướng và thư viện')}
        className={`glass panel relative flex w-full min-w-0 flex-col rounded-[var(--radius-panel)] ${wide ? '' : 'rail'}`}
        onPointerOver={showTip}
        onPointerLeave={hideTip}
        onFocus={(e) => e.target.matches(':focus-visible') && showTip(e)}
        onBlur={hideTip}
        onPointerDown={hideTip}
        onScrollCapture={hideTip}
      >
        <Link
          to="/"
          aria-label={t('Spotifree — Trang chủ')}
          data-tip={wide ? undefined : 'Spotifree'}
          data-tip-sub={wide ? undefined : live ? t('Đang phát nhạc') : t('Trang chủ')}
          className={`mt-5 mb-6 block w-fit ${wide ? 'mx-5' : 'mx-auto'}`}
        >
          <Logo withText={wide} live={live} />
        </Link>

        <nav
          className={
            wide
              ? 'nav-seg relative mx-3 grid grid-cols-2 gap-1 rounded-[20px] bg-white/[0.04] p-1 ring-1 ring-white/[0.05]'
              : 'nav-rail relative mx-auto grid w-11 gap-1.5'
          }
        >
          {!wide && navIndex >= 0 && <span className="rail-drop" style={{ '--i': navIndex } as CSSProperties} aria-hidden />}
          {/* Kính lỏng: a drop of amber that slides to the page you are on. */}
          {wide && navIndex >= 0 && <span className="nav-drop" style={{ '--i': navIndex } as CSSProperties} aria-hidden />}
          <NavItem to="/" icon={<House size={19} />} label={t('Trang chủ')} wide={wide} />
          <NavItem to="/search" icon={<Compass size={19} />} label={t('Khám phá')} wide={wide} />
        </nav>

        <div className="mx-5 my-4 h-px bg-gradient-to-r from-transparent via-white/[0.14] to-transparent" />
        <LibraryList />
      </aside>
      {tip &&
        createPortal(
          <div
            key={tip.title + tip.top}
            role="tooltip"
            className="rail-tip pointer-events-none fixed z-[60] max-w-[260px] rounded-2xl bg-popover/90 px-3.5 py-2 shadow-[0_16px_40px_-10px_rgba(0,0,0,0.8)] ring-1 ring-white/10 backdrop-blur-xl"
            style={{ left: tip.left, top: tip.top }}
          >
            <div className="truncate text-[13.5px] leading-[1.3] font-bold">{tip.title}</div>
            {tip.sub && <div className="truncate text-[12px] leading-[1.3] text-subdued">{tip.sub}</div>}
          </div>,
          document.body,
        )}
      {large && (
        <ResizeHandle
          edge="right"
          width={wide ? width : SIDEBAR.collapsed}
          min={SIDEBAR.collapsed}
          max={SIDEBAR.max}
          label={t('Đổi độ rộng Thư viện')}
          onResize={resizeSidebar}
          onReset={() =>
            useLayout.setState({
              sidebarCollapsed: false,
              sidebarWidth: SIDEBAR.def,
            })
          }
        />
      )}
    </div>
  )
}

function NavItem({ to, icon, label, wide }: { to: string; icon: ReactNode; label: string; wide: boolean }) {
  return (
    <NavLink
      to={to}
      end
      aria-label={wide ? undefined : label}
      data-tip={wide ? undefined : label}
      className={({ isActive }) =>
        `group relative flex items-center rounded-2xl text-[14.5px] font-bold transition ${wide ? 'justify-center gap-2 px-2 py-2.5' : 'h-11 w-11 justify-center'} ${
          isActive ? 'bg-brand text-on-accent shadow-glow' : 'text-subdued hover:bg-white/[0.06] hover:text-white'
        }`
      }
    >
      <span className={wide ? '' : 'rail-icon'}>{icon}</span>
      {wide && <span>{label}</span>}
    </NavLink>
  )
}

/** "+ Tạo": new playlist or folder, like Spotify's menu. */
function CreateButton({ compact }: { compact: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const choose = (fn: () => void) => () => {
    setOpen(false)
    fn()
  }

  const newBlend = async () => {
    if (!useAuth.getState().user) {
      toast(t('Đăng nhập để tạo Giai điệu chung với bạn bè'))
      return navigate('/login', { state: { from: '/' } })
    }
    try {
      toast(t('Đang tạo Giai điệu chung…'))
      navigate(`/blend/${await createBlend()}`, { state: { invite: true } })
    } catch (e) {
      toast(viError(e))
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        aria-label={t('Tạo')}
        aria-haspopup="menu"
        aria-expanded={open}
        title={compact ? undefined : t('Tạo danh sách phát hoặc thư mục')}
        data-tip={compact ? t('Tạo') : undefined}
        data-tip-sub={compact ? t('Danh sách phát, Giai điệu chung, thư mục') : undefined}
        onClick={() => setOpen(!open)}
        className={`flex items-center gap-1.5 font-bold transition ${
          open ? 'bg-white text-black' : compact ? 'rail-create text-white' : 'bg-white/[0.08] text-white hover:bg-white/15'
        } ${compact ? 'h-11 w-11 justify-center rounded-2xl' : 'h-9 rounded-full px-3.5 text-[13px]'}`}
      >
        {open ? <X size={17} /> : <Plus size={compact ? 19 : 17} className={compact ? 'rail-plus' : ''} />}
        {!compact && t('Tạo')}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-11 left-0 z-40 w-[300px] rounded-2xl bg-popover/95 p-2 shadow-[0_24px_60px_-10px_rgba(0,0,0,0.85)] ring-1 ring-white/10 backdrop-blur-xl"
        >
          <CreateItem
            icon={<ListMusic size={22} />}
            title={t('Danh sách phát')}
            text={t('Tạo danh sách phát gồm các bài hát bạn thích')}
            onClick={choose(() => navigate(`/playlist/${useLibrary.getState().createPlaylist()}`))}
          />
          <CreateItem
            icon={<BlendIcon />}
            title={t('Giai điệu chung')}
            text={t('Tạo danh sách phát tổng hợp gu nhạc của bạn bè')}
            onClick={choose(() => void newBlend())}
          />
          <div className="mx-3 my-1 h-px bg-white/10" />
          <CreateItem
            icon={<FolderPlus size={22} />}
            title={t('Thư mục')}
            text={t('Sắp xếp các danh sách phát của bạn')}
            onClick={choose(() =>
              navigate(`/folder/${useLibrary.getState().createFolder()}`, {
                state: { rename: true },
              }),
            )}
          />
        </div>
      )}
    </div>
  )
}

/** Two overlapping circles, like Spotify's Blend icon. */
function BlendIcon() {
  return (
    <span className="relative block h-6 w-7" aria-hidden>
      <span className="absolute top-0 left-0 h-[18px] w-[18px] rounded-full bg-white/45" />
      <span className="absolute right-0 bottom-0 h-[18px] w-[18px] rounded-full bg-white/85 mix-blend-screen" />
    </span>
  )
}

function CreateItem({ icon, title, text, onClick }: { icon: ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-4 rounded-xl p-3 text-left transition hover:bg-white/[0.07]"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white">{icon}</span>
      <span className="min-w-0">
        <span className="block font-bold">{title}</span>
        <span className="block text-[13px] leading-snug text-subdued">{text}</span>
      </span>
    </button>
  )
}

interface Row {
  key: LibraryKey
  type: ContextType | 'folder' | 'blend'
  id: string
  to: string
  title: string
  subtitle: string
  cover: ReactNode
  added: number
  /** Playlists inside a folder only show at the top level while searching. */
  hidden?: boolean
}

function readSort(): Sort {
  try {
    const s = localStorage.getItem('spotifree-library-sort') as Sort | null
    return s && sorts().some(([k]) => k === s) ? s : 'recent'
  } catch {
    return 'recent'
  }
}

/**
 * The user's library: liked songs, playlists, folders, albums and artists.
 * Pinned rows first, then sorted; right-click for Spotify's menu; drop songs
 * on a playlist to add them, or a playlist on a folder to move it.
 * `expanded` always shows titles (mobile library page); otherwise titles
 * collapse with the sidebar on medium screens.
 */
export function LibraryList({ expanded = false }: { expanded?: boolean }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [sort, setSortState] = useState<Sort>(readSort)
  const [sortOpen, setSortOpen] = useState(false)
  const { open: openMenu, element: menu } = useLibraryMenu()

  const playlists = useLibrary((s) => s.playlists)
  const folders = useLibrary((s) => s.folders)
  const savedAlbums = useLibrary((s) => s.savedAlbums)
  const followed = useLibrary((s) => s.followedArtists)
  const pinned = useLibrary((s) => s.pinned)
  const addedAt = useLibrary((s) => s.addedAt)
  const recent = useLibrary((s) => s.recent)
  const likedCount = useLibrary((s) => s.liked.length)
  const localCount = useTrackStore((s) => s.local.length)
  const blends = useBlends((s) => s.list)
  const collabs = useSocial((s) => s.collabs)

  const sidebarWide = useSidebarWide()
  const large = useLargeScreen()
  const wide = expanded || sidebarWide
  const textCls = wide ? 'block' : 'hidden'
  const flexCls = wide ? 'flex' : 'hidden'

  const setSort = (s: Sort) => {
    setSortState(s)
    setSortOpen(false)
    try {
      localStorage.setItem('spotifree-library-sort', s)
    } catch {
      /* not remembered */
    }
  }

  // ---- rows ----
  const inFolder = new Set(folders.flatMap((f) => f.playlistIds))
  const rows: Row[] = []
  if (filter === 'all' || filter === 'playlist') {
    rows.push({
      key: 'liked',
      type: 'liked',
      id: 'liked',
      to: '/collection/tracks',
      title: t('Bài hát đã thích'),
      subtitle: t('Danh sách phát • {0} bài', likedCount),
      cover: <LikedCover className="h-12 w-12 rounded-lg" />,
      added: Number.MAX_SAFE_INTEGER,
    })
    if (localCount > 0)
      rows.push({
        key: 'local',
        type: 'local',
        id: 'local',
        to: '/local',
        title: t('Tệp cục bộ'),
        subtitle: t('{0} bài hát', localCount),
        cover: <LocalCover className="h-12 w-12 rounded-lg" />,
        added: Number.MAX_SAFE_INTEGER - 1,
      })
    for (const f of folders)
      rows.push({
        key: `folder:${f.id}`,
        type: 'folder',
        id: f.id,
        to: `/folder/${f.id}`,
        title: f.name,
        subtitle: t('Thư mục • {0} danh sách phát', f.playlistIds.length),
        cover: (
          <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-white/[0.08] text-subdued">
            <Folder size={22} />
          </span>
        ),
        added: addedAt[`folder:${f.id}`] ?? f.createdAt,
      })
    for (const b of blends)
      rows.push({
        key: `blend:${b.id}`,
        type: 'blend',
        id: b.id,
        to: `/blend/${b.id}`,
        title: blendName(b),
        subtitle: t('Giai điệu chung • {0} thành viên', b.members.length),
        cover: <BlendCover names={b.members.map((m) => m.name)} className="h-12 w-12 rounded-lg" />,
        added: addedAt[`blend:${b.id}`] ?? b.createdAt,
      })
    // Collaborative playlists you joined (someone else's).
    for (const c of collabs)
      rows.push({
        key: `collab:${c.id}`,
        type: 'shared',
        id: c.id,
        to: sharedPath(c.id),
        title: c.name,
        subtitle: t('Danh sách cộng tác • {0}', c.owner_name),
        cover: <PlaylistCover playlist={asPlaylist(c.id, c.name, c.tracks)} className="h-12 w-12 rounded-lg" />,
        added: addedAt[`collab:${c.id}`] ?? Date.parse(c.joined_at),
      })
    for (const p of playlists)
      rows.push({
        key: `playlist:${p.id}`,
        type: 'playlist',
        id: p.id,
        to: `/playlist/${p.id}`,
        title: p.name,
        subtitle: t('Danh sách phát • {0} bài', p.tracks.length),
        cover: <PlaylistCover playlist={p} className="h-12 w-12 rounded-lg" />,
        added: addedAt[`playlist:${p.id}`] ?? p.createdAt,
        hidden: inFolder.has(p.id),
      })
  }
  if (filter === 'all' || filter === 'album')
    savedAlbums.forEach((id, i) => {
      const a = albumById[id]
      if (a)
        rows.push({
          key: `album:${id}`,
          type: 'album',
          id,
          to: `/album/${id}`,
          title: a.title,
          subtitle: `${t(a.type)} • ${albumArtistName(a)}`,
          cover: <Cover spec={a.cover} className="h-12 w-12 rounded-lg" />,
          added: addedAt[`album:${id}`] ?? -i,
        })
    })
  if (filter === 'all' || filter === 'artist')
    followed.forEach((id, i) => {
      const a = artistById[id]
      if (a)
        rows.push({
          key: `artist:${id}`,
          type: 'artist',
          id,
          to: `/artist/${id}`,
          title: a.name,
          subtitle: t('Nghệ sĩ'),
          cover: <Cover spec={a.cover} round className="h-12 w-12" />,
          added: addedAt[`artist:${id}`] ?? -i,
        })
    })

  const needle = normalize(query.trim())
  const playedRank = (r: Row) => {
    const ids = r.type === 'folder' ? (folders.find((f) => f.id === r.id)?.playlistIds ?? []) : [r.id]
    const ranks = ids.map((id) =>
      r.type === 'blend'
        ? recent.findIndex((c) => c.type === 'playlist' && c.id === `blend-${id}`)
        : recent.findIndex((c) => c.id === id && (r.type === 'folder' ? c.type === 'playlist' : c.type === r.type)),
    )
    const hit = ranks.filter((x) => x >= 0)
    return hit.length ? Math.min(...hit) : Infinity
  }
  const pinRank = (r: Row) => {
    const i = pinned.indexOf(r.key)
    return i < 0 ? Infinity : i
  }
  const shown = rows
    .filter((r) => (needle ? normalize(r.title).includes(needle) : !r.hidden))
    .sort((a, b) => {
      const pa = pinRank(a)
      const pb = pinRank(b)
      if (pa !== pb) return pa - pb
      if (sort === 'alpha') return a.title.localeCompare(b.title, 'vi')
      if (sort === 'recent') {
        const ra = playedRank(a)
        const rb = playedRank(b)
        if (ra !== rb) return ra - rb
      }
      return b.added - a.added
    })

  return (
    <>
      <div className={`flex items-center justify-between gap-2 pb-1 ${wide ? 'px-5' : 'flex-col gap-1.5 px-4'}`}>
        {!expanded && large ? (
          // Like Spotify: the library title folds the column to icons, or opens it again.
          <button
            onClick={toggleSidebar}
            title={wide ? t('Thu gọn Thư viện') : undefined}
            aria-label={wide ? t('Thu gọn Thư viện') : t('Mở rộng Thư viện')}
            data-tip={wide ? undefined : t('Thư viện')}
            data-tip-sub={wide ? undefined : t('Bấm để mở rộng')}
            className={
              wide
                ? '-ml-1.5 flex items-center gap-2 rounded-lg px-1.5 py-1 text-[15px] font-bold text-white/90 transition hover:text-white'
                : 'flex h-11 w-11 items-center justify-center rounded-2xl text-white/80 transition hover:bg-white/[0.07] hover:text-white'
            }
          >
            <Library size={20} className={wide ? 'hidden' : ''} />
            <span className={textCls}>{t('Thư viện')}</span>
          </button>
        ) : expanded ? (
          // The Library page: this is the page title.
          <h1 className="text-2xl leading-[1.25] font-bold tracking-[-0.01em]">{t('Thư viện')}</h1>
        ) : (
          <span className="flex items-center gap-2 text-[15px] font-bold text-white/90">
            <Library size={20} className={wide ? 'hidden' : ''} />
            <span className={textCls}>{t('Thư viện')}</span>
          </span>
        )}
        <CreateButton compact={!wide} />
      </div>

      <div className={`no-scrollbar gap-1.5 overflow-x-auto px-4 py-2 ${flexCls}`}>
        {(
          [
            ['playlist', t('Danh sách phát')],
            ['album', 'Album'],
            ['artist', t('Nghệ sĩ')],
          ] as const
        ).map(([f, label]) => (
          <button
            key={f}
            onClick={() => setFilter(filter === f ? 'all' : f)}
            className={`rounded-full px-3 py-1 text-[13px] font-medium whitespace-nowrap transition ${
              filter === f ? 'bg-white text-black' : 'bg-white/[0.07] text-white/85 hover:bg-white/[0.13]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Search in the library + sort */}
      <div className={`items-center justify-between gap-2 px-3 pb-1 ${flexCls}`}>
        {searching ? (
          <div className="relative min-w-0 flex-1">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-subdued" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && (setQuery(''), setSearching(false))}
              onBlur={() => !query && setSearching(false)}
              placeholder={t('Tìm trong Thư viện')}
              aria-label={t('Tìm trong Thư viện')}
              className="h-8 w-full rounded-lg bg-white/[0.08] pr-7 pl-8 text-[13px] outline-none placeholder:text-subdued focus:ring-1 focus:ring-white/30"
            />
            {query && (
              <button
                aria-label={t('Xóa tìm kiếm')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setQuery('')}
                className="absolute top-1/2 right-1.5 -translate-y-1/2 p-0.5 text-subdued hover:text-white"
              >
                <X size={14} />
              </button>
            )}
          </div>
        ) : (
          <button
            aria-label={t('Tìm trong Thư viện')}
            title={t('Tìm trong Thư viện')}
            onClick={() => setSearching(true)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-subdued transition hover:bg-white/[0.07] hover:text-white"
          >
            <Search size={17} />
          </button>
        )}
        <div className="relative shrink-0">
          <button
            onClick={() => setSortOpen(!sortOpen)}
            aria-haspopup="menu"
            aria-expanded={sortOpen}
            className="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-subdued transition hover:text-white"
          >
            {sorts().find(([k]) => k === sort)?.[1]} <ArrowDownUp size={14} />
          </button>
          {sortOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setSortOpen(false)} />
              <div
                role="menu"
                className="absolute top-9 right-0 z-40 w-52 rounded-xl bg-popover p-1.5 text-[13px] shadow-2xl ring-1 ring-white/10"
              >
                <div className="px-3 pt-1.5 pb-1 text-[11px] font-bold text-subdued">{t('Sắp xếp theo')}</div>
                {sorts().map(([k, label]) => (
                  <button
                    key={k}
                    role="menuitemradio"
                    aria-checked={sort === k}
                    onClick={() => setSort(k)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-white/10 ${sort === k ? 'text-accent' : ''}`}
                  >
                    {label} {sort === k && <Check size={15} />}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {shown.map((r) => (
          <Item key={r.key} row={r} pinned={pinned.includes(r.key)} textCls={textCls} rail={!wide} onMenu={openMenu} />
        ))}
        {needle && shown.length === 0 && (
          <p className={`px-3 py-4 text-[13px] text-subdued ${textCls}`}>{t('Không tìm thấy “{0}” trong Thư viện.', query.trim())}</p>
        )}

        <NavLink
          to="/local"
          className={`mt-2 items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium text-subdued transition hover:bg-white/[0.04] hover:text-white ${flexCls}`}
        >
          <FolderPlus size={16} /> {t('Thêm nhạc từ máy của bạn')}
        </NavLink>
      </div>

      {/* The Library page has the same link in its footer. */}
      {!isElectron && !expanded && (
        <a
          href="https://github.com/spotifreevn/spotifreevn.github.io/releases/latest/download/Spotifree-Setup.exe"
          download="Spotifree-Setup.exe"
          onClick={() => toast(t('Đang tải bộ cài Spotifree cho Windows…'))}
          className={`glass-soft group m-3 mt-1 items-center gap-3 rounded-2xl p-3 transition hover:bg-white/[0.08] ${flexCls}`}
        >
          <span className="bg-brand flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-on-accent">
            <Download size={18} />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-bold">{t('Tải app cho Windows')}</span>
            <span className="block truncate text-xs text-subdued">{t('Nghe nhạc ngay trên máy tính')}</span>
          </span>
        </a>
      )}
      {menu}
    </>
  )
}

function Item({
  row,
  pinned,
  textCls,
  rail,
  onMenu,
}: {
  row: Row
  pinned: boolean
  textCls: string
  rail: boolean
  onMenu: (x: number, y: number, key: LibraryKey) => void
}) {
  const playType = row.type === 'folder' || row.type === 'blend' ? 'playlist' : row.type
  const { active, playing } = useContextState(playType, row.type === 'blend' ? `blend-${row.id}` : row.id)
  const [dropping, setDropping] = useState(false)

  // What can be dropped here: songs on playlists / liked songs, playlists on folders.
  const accepts = (e: DragEvent) =>
    ((row.type === 'playlist' || row.type === 'liked') && e.dataTransfer.types.includes(DRAG_TRACK)) ||
    (row.type === 'folder' && e.dataTransfer.types.includes(DRAG_PLAYLIST))

  const onDrop = (e: DragEvent) => {
    setDropping(false)
    if (!accepts(e)) return
    e.preventDefault()
    const lib = useLibrary.getState()
    const track = e.dataTransfer.getData(DRAG_TRACK)
    const playlist = e.dataTransfer.getData(DRAG_PLAYLIST)
    if (track && row.type === 'liked') {
      if (lib.liked.some((l) => l.id === track)) toast(t('Bài này đã có trong Bài hát đã thích'))
      else {
        lib.toggleLike(track)
        toast(t('Đã thêm vào Bài hát đã thích'))
      }
    } else if (track && row.type === 'playlist') {
      const n = lib.addManyToPlaylist(row.id, [track])
      toast(n ? t('Đã thêm "{0}" vào {1}', getTrack(track)?.title ?? t('bài hát'), row.title) : t('Bài này đã có trong {0}', row.title))
    } else if (playlist && row.type === 'folder') {
      lib.moveToFolder(playlist, row.id)
      toast(t('Đã chuyển vào {0}', row.title))
    }
  }

  return (
    <NavLink
      to={row.to}
      title={rail ? undefined : row.title}
      aria-label={rail ? row.title : undefined}
      data-tip={rail ? row.title : undefined}
      data-tip-sub={rail ? (playing ? t('Đang phát') : row.subtitle) : undefined}
      draggable={row.type === 'playlist'}
      onDragStart={(e) => {
        if (row.type !== 'playlist') return
        e.dataTransfer.setData(DRAG_PLAYLIST, row.id)
        e.dataTransfer.setData('text/plain', row.title)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragOver={(e) => {
        if (!accepts(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = row.type === 'folder' ? 'move' : 'copy'
        if (!dropping) setDropping(true)
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={onDrop}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(e.clientX, e.clientY, row.key)
      }}
      className={({ isActive }) =>
        rail
          ? `rail-item relative mx-auto flex w-fit items-center rounded-2xl p-1 transition ${dropping ? 'bg-accent/15 ring-2 ring-accent' : ''}`
          : `flex items-center gap-3 rounded-xl p-2 transition ${
              dropping ? 'bg-accent/15 ring-2 ring-accent' : isActive ? 'bg-white/[0.09]' : 'hover:bg-white/[0.05]'
            }`
      }
    >
      <span
        className={`relative shrink-0 overflow-hidden shadow-md ${rail ? 'rail-cover' : ''} ${row.type === 'artist' ? 'rounded-full' : 'rounded-lg'}`}
      >
        {row.cover}
        {rail && active && (
          // What is playing: an equalizer over the cover (still while paused).
          <span
            className={`rail-eq absolute inset-0 flex items-center justify-center gap-[3px] bg-black/50 ${playing ? 'is-on' : ''}`}
            aria-hidden
          >
            <i />
            <i />
            <i />
            <i />
          </span>
        )}
      </span>
      <div className={`min-w-0 flex-1 ${textCls}`}>
        <div className={`truncate text-[14px] font-medium ${active ? 'text-accent' : ''}`}>{row.title}</div>
        <div className="flex items-center gap-1 truncate text-[12px] text-subdued">
          {pinned && <Pin size={12} className="shrink-0 rotate-45 fill-accent text-accent" aria-label={t('Đã ghim')} />}
          <span className="truncate">{row.subtitle}</span>
        </div>
      </div>
      {playing && <Volume2 size={15} className={`shrink-0 text-accent ${textCls}`} />}
    </NavLink>
  )
}
