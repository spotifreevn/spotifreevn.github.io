import { Compass, Download, FolderPlus, House, Library, Plus, Volume2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { albumById, artistById } from '../data/catalog'
import { isElectron } from '../lib/platform'
import { useLibrary } from '../store/library'
import { useContextState } from '../store/player'
import { useTrackStore } from '../store/tracks'
import type { ContextType } from '../types'
import { Cover, LikedCover, LocalCover, PlaylistCover } from './Cover'
import { Logo } from './Logo'

type Filter = 'all' | 'playlist' | 'album' | 'artist'

/** Desktop navigation: one glass column with the logo, main links and the library. */
export function Sidebar() {
  const navigate = useNavigate()
  const createPlaylist = useLibrary((s) => s.createPlaylist)

  return (
    <aside aria-label="Điều hướng và thư viện" className="glass hidden w-[76px] shrink-0 flex-col rounded-[var(--radius-panel)] md:flex lg:w-[288px]">
      <Link to="/" aria-label="Spotifree — Trang chủ" className="mx-4 mt-5 mb-6 block w-fit lg:mx-5">
        <span className="hidden lg:block">
          <Logo />
        </span>
        <span className="lg:hidden">
          <Logo withText={false} />
        </span>
      </Link>

      <nav className="space-y-1 px-3">
        <NavItem to="/" icon={<House size={20} />} label="Trang chủ" />
        <NavItem to="/search" icon={<Compass size={20} />} label="Khám phá" />
      </nav>

      <div className="mx-5 my-4 h-px bg-white/[0.07]" />

      <div className="flex items-center justify-between px-5 pb-1">
        <span className="flex items-center gap-2 text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">
          <Library size={16} className="lg:hidden" />
          <span className="hidden lg:inline">Thư viện của bạn</span>
        </span>
        <button
          aria-label="Tạo danh sách phát"
          title="Tạo danh sách phát"
          onClick={() => navigate(`/playlist/${createPlaylist()}`)}
          className="hidden h-7 w-7 items-center justify-center rounded-full bg-white/[0.07] text-subdued transition hover:bg-white/15 hover:text-white lg:flex"
        >
          <Plus size={16} />
        </button>
      </div>
      <LibraryList />
    </aside>
  )
}

function NavItem({ to, icon, label }: { to: string; icon: ReactNode; label: string }) {
  return (
    <NavLink
      to={to}
      end
      title={label}
      className={({ isActive }) =>
        `group relative flex items-center gap-4 rounded-xl px-3 py-2.5 text-[15px] font-semibold transition ${
          isActive ? 'bg-white/[0.08] text-white' : 'text-subdued hover:bg-white/[0.04] hover:text-white'
        }`
      }
    >
      {({ isActive }) => (
        <>
          {isActive && <span className="bg-brand absolute top-2 bottom-2 left-0 w-[3px] rounded-full" />}
          <span className={isActive ? 'text-accent' : ''}>{icon}</span>
          <span className="hidden lg:inline">{label}</span>
        </>
      )}
    </NavLink>
  )
}

/**
 * The user's library (liked songs, playlists, albums, artists).
 * `expanded` always shows titles (mobile library page); otherwise titles
 * collapse with the sidebar on medium screens.
 */
export function LibraryList({ expanded = false }: { expanded?: boolean }) {
  const [filter, setFilter] = useState<Filter>('all')
  const playlists = useLibrary((s) => s.playlists)
  const savedAlbums = useLibrary((s) => s.savedAlbums)
  const followed = useLibrary((s) => s.followedArtists)
  const likedCount = useLibrary((s) => s.liked.length)
  const localCount = useTrackStore((s) => s.local.length)

  const show = (f: Filter) => filter === 'all' || filter === f
  const textCls = expanded ? 'block' : 'hidden lg:block'
  const flexCls = expanded ? 'flex' : 'hidden lg:flex'

  return (
    <>
      <div className={`gap-1.5 px-4 py-2 ${flexCls}`}>
        {(
          [
            ['playlist', 'Danh sách phát'],
            ['album', 'Album'],
            ['artist', 'Nghệ sĩ'],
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

      <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {show('playlist') && (
          <>
            <Item
              to="/collection/tracks"
              type="liked"
              id="liked"
              textCls={textCls}
              cover={<LikedCover className="h-11 w-11 rounded-lg" />}
              title="Bài hát đã thích"
              subtitle={`Danh sách phát • ${likedCount} bài`}
            />
            {localCount > 0 && (
              <Item
                to="/local"
                type="local"
                id="local"
                textCls={textCls}
                cover={<LocalCover className="h-11 w-11 rounded-lg" />}
                title="Tệp cục bộ"
                subtitle={`${localCount} bài hát`}
              />
            )}
            {playlists.map((p) => (
              <Item
                key={p.id}
                to={`/playlist/${p.id}`}
                type="playlist"
                id={p.id}
                textCls={textCls}
                cover={<PlaylistCover playlist={p} className="h-11 w-11 rounded-lg" />}
                title={p.name}
                subtitle={`Danh sách phát • ${p.tracks.length} bài`}
              />
            ))}
          </>
        )}
        {show('album') &&
          savedAlbums.map((id) => {
            const a = albumById[id]
            if (!a) return null
            return (
              <Item
                key={id}
                to={`/album/${id}`}
                type="album"
                id={id}
                textCls={textCls}
                cover={<Cover spec={a.cover} className="h-11 w-11 rounded-lg" />}
                title={a.title}
                subtitle={`${a.type} • ${artistById[a.artistId].name}`}
              />
            )
          })}
        {show('artist') &&
          followed.map((id) => {
            const a = artistById[id]
            if (!a) return null
            return (
              <Item
                key={id}
                to={`/artist/${id}`}
                type="artist"
                id={id}
                textCls={textCls}
                cover={<Cover spec={a.cover} round className="h-11 w-11" />}
                title={a.name}
                subtitle="Nghệ sĩ"
              />
            )
          })}

        <NavLink
          to="/local"
          className={`mt-2 items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium text-subdued transition hover:bg-white/[0.04] hover:text-white ${flexCls}`}
        >
          <FolderPlus size={16} /> Thêm nhạc từ máy của bạn
        </NavLink>
      </div>

      {!isElectron && (
        <a
          href="https://github.com/spotifreevn/spotifreevn.github.io/releases/latest"
          target="_blank"
          rel="noreferrer"
          className={`glass-soft group m-3 mt-1 items-center gap-3 rounded-2xl p-3 transition hover:bg-white/[0.08] ${flexCls}`}
        >
          <span className="bg-brand flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#04130d]">
            <Download size={18} />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-bold">Tải app cho Windows</span>
            <span className="block truncate text-xs text-subdued">Nghe nhạc ngay trên máy tính</span>
          </span>
        </a>
      )}
    </>
  )
}

function Item({
  to,
  type,
  id,
  cover,
  title,
  subtitle,
  textCls,
}: {
  to: string
  type: ContextType
  id: string
  cover: ReactNode
  title: string
  subtitle: string
  textCls: string
}) {
  const { active, playing } = useContextState(type, id)
  return (
    <NavLink
      to={to}
      title={title}
      className={({ isActive }) =>
        `flex items-center gap-3 rounded-xl p-2 transition ${isActive ? 'bg-white/[0.09]' : 'hover:bg-white/[0.05]'}`
      }
    >
      <span className="shrink-0 overflow-hidden rounded-lg shadow-md">{cover}</span>
      <div className={`min-w-0 flex-1 ${textCls}`}>
        <div className={`truncate text-[14px] font-medium ${active ? 'text-accent' : ''}`}>{title}</div>
        <div className="truncate text-[12px] text-subdued">{subtitle}</div>
      </div>
      {playing && <Volume2 size={15} className={`shrink-0 text-accent ${textCls}`} />}
    </NavLink>
  )
}
