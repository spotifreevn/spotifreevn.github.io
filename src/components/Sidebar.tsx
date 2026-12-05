import { Download, House, Library, Plus, Search, Volume2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { NavLink, useNavigate, Link } from 'react-router'
import { albumById, artistById } from '../data/catalog'
import { isElectron } from '../lib/platform'
import { useLibrary } from '../store/library'
import { useContextState } from '../store/player'
import { useTrackStore } from '../store/tracks'
import type { ContextType } from '../types'
import { Cover, LikedCover, LocalCover, PlaylistCover } from './Cover'
import { Logo } from './Logo'

type Filter = 'all' | 'playlist' | 'album' | 'artist'

export function Sidebar() {
  const navigate = useNavigate()
  const createPlaylist = useLibrary((s) => s.createPlaylist)

  return (
    <aside className="hidden w-[72px] shrink-0 flex-col gap-2 md:flex lg:w-[300px]">
      <nav className="rounded-xl bg-surface px-3 py-4">
        <Link to="/" aria-label="Spotifree — Trang chủ" className="mb-5 block w-fit px-3">
          <span className="hidden lg:block">
            <Logo />
          </span>
          <span className="lg:hidden">
            <Logo withText={false} />
          </span>
        </Link>
        <TopLink to="/" icon={<House size={24} />} label="Trang chủ" />
        <TopLink to="/search" icon={<Search size={24} />} label="Tìm kiếm" />
      </nav>

      <div className="flex min-h-0 flex-1 flex-col rounded-xl bg-surface">
        <div className="flex items-center justify-between px-5 pt-4 pb-2 text-subdued">
          <span className="flex items-center gap-3 font-bold">
            <Library size={24} />
            <span className="hidden lg:inline">Thư viện</span>
          </span>
          <button
            aria-label="Tạo danh sách phát"
            title="Tạo danh sách phát"
            onClick={() => navigate(`/playlist/${createPlaylist()}`)}
            className="hidden rounded-full p-1.5 hover:bg-white/10 hover:text-white lg:block"
          >
            <Plus size={18} />
          </button>
        </div>
        <LibraryList />
      </div>
    </aside>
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

  return (
    <>
      <div className={`gap-2 px-4 py-2 ${expanded ? 'flex' : 'hidden lg:flex'}`}>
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
            className={`rounded-full px-3 py-1.5 text-sm whitespace-nowrap transition-colors ${
              filter === f ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'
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
              cover={<LikedCover className="h-12 w-12" />}
              title="Bài hát đã thích"
              subtitle={`Danh sách phát • ${likedCount} bài hát`}
            />
            {localCount > 0 && (
              <Item
                to="/local"
                type="local"
                id="local"
                textCls={textCls}
                cover={<LocalCover className="h-12 w-12" />}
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
                cover={<PlaylistCover playlist={p} className="h-12 w-12" />}
                title={p.name}
                subtitle={`Danh sách phát • ${p.tracks.length} bài hát`}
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
                cover={<Cover spec={a.cover} className="h-12 w-12" />}
                title={a.title}
                subtitle={`Album • ${artistById[a.artistId].name}`}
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
                cover={<Cover spec={a.cover} round className="h-12 w-12" />}
                title={a.name}
                subtitle="Nghệ sĩ"
              />
            )
          })}
        <NavLink
          to="/local"
          className={`mt-2 rounded-md px-3 py-2 text-sm text-subdued hover:text-white ${textCls}`}
        >
          + Thêm nhạc từ máy của bạn
        </NavLink>
        {!isElectron && (
          <a
            href="https://github.com/spotifreevn/spotifreevn.github.io/releases/latest"
            target="_blank"
            rel="noreferrer"
            className={`mt-1 items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-subdued hover:text-white ${textCls === 'block' ? 'flex' : 'hidden lg:flex'}`}
          >
            <Download size={16} /> Tải app cho Windows
          </a>
        )}
      </div>
    </>
  )
}

function TopLink({ to, icon, label }: { to: string; icon: ReactNode; label: string }) {
  return (
    <NavLink
      to={to}
      end
      title={label}
      className={({ isActive }) =>
        `flex items-center gap-5 rounded-md px-3 py-2 font-bold transition-colors ${
          isActive ? 'text-white' : 'text-subdued hover:text-white'
        }`
      }
    >
      {icon}
      <span className="hidden lg:inline">{label}</span>
    </NavLink>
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
        `flex items-center gap-3 rounded-md p-2 transition-colors ${isActive ? 'bg-white/10' : 'hover:bg-white/[0.07]'}`
      }
    >
      {cover}
      <div className={`min-w-0 flex-1 ${textCls}`}>
        <div className={`truncate ${active ? 'text-accent' : ''}`}>{title}</div>
        <div className="truncate text-sm text-subdued">{subtitle}</div>
      </div>
      {playing && <Volume2 size={16} className={`shrink-0 text-accent ${textCls}`} />}
    </NavLink>
  )
}
