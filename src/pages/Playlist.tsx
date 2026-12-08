import { Ellipsis, Folder, Pencil, Plus, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useLibraryMenu } from '../components/LibraryMenu'
import { displayName, useAuth } from '../store/auth'
import { PlayButton } from '../components/Buttons'
import { Cover, PlaylistCover } from '../components/Cover'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { tracks as catalogTracks } from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { formatTotal, normalize } from '../lib/format'
import { folderOf, useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { getTrack, useTrackStore } from '../store/tracks'
import { toast, useUi } from '../store/ui'
import type { Playlist } from '../types'
import NotFound from './NotFound'
import { t } from '../lib/i18n'

export default function PlaylistPage() {
  const { id = '' } = useParams()
  const playlist = useLibrary((s) => s.playlists.find((p) => p.id === id))
  const folder = useLibrary((s) => folderOf(s.folders, id))
  const user = useAuth((s) => s.user)
  const { open: openMenu, element: menu } = useLibraryMenu()
  const [adderOpen, setAdderOpen] = useState<number>(0)
  const local = useTrackStore((s) => s.local)
  const durations = useTrackStore((s) => s.durations)
  const { playing } = useContextState('playlist', id)

  const rows = useMemo(
    () =>
      (playlist?.tracks ?? []).flatMap((e, playlistIndex) => {
        const track = getTrack(e.id)
        return track ? [{ track, addedAt: e.addedAt, playlistIndex }] : []
      }),
    // `local` is a dependency so rows refresh once local files finish loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playlist?.tracks, local],
  )

  const firstCover = rows[0]?.track.cover
  const color = useCoverColor(firstCover ?? playlist?.cover)

  if (!playlist) return <NotFound />

  const total = rows.reduce((s, r) => s + (durations[r.track.id] ?? r.track.duration ?? 0), 0)
  const context = { type: 'playlist' as const, id, name: playlist.name }
  const edit = () => useUi.setState({ editingPlaylistId: id })

  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        backdrop={firstCover?.image}
        kind={t('Danh sách phát')}
        title={playlist.name}
        onTitleClick={edit}
        cover={
          <button onClick={edit} className="group relative h-full w-full" aria-label={t('Sửa thông tin chi tiết')}>
            <PlaylistCover playlist={playlist} className="h-full w-full" />
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded bg-black/60 opacity-0 transition-opacity group-hover:opacity-100">
              <Pencil size={40} />
              <span className="text-sm">{t('Chọn ảnh')}</span>
            </span>
          </button>
        }
        meta={
          <>
            {playlist.description && <div className="mb-1 w-full text-subdued">{playlist.description}</div>}
            <span className="flex items-center gap-2 font-bold text-white">
              <span className="bg-brand flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold text-on-accent uppercase">
                {[...(displayName(user) || 'B')][0]}
              </span>
              {displayName(user) || t('Bạn')}
            </span>
            {folder && (
              <>
                <Dot />
                <Link to={`/folder/${folder.id}`} className="flex items-center gap-1 hover:underline">
                  <Folder size={14} /> {folder.name}
                </Link>
              </>
            )}
            {rows.length > 0 && (
              <>
                <Dot />
                <span>{t('{0} bài hát{1}', rows.length, total > 0 ? `, ${formatTotal(total)}` : '')}</span>
              </>
            )}
          </>
        }
      />
      <ActionBar color={color}>
        {rows.length > 0 && (
          <PlayButton
            size="lg"
            playing={playing}
            onClick={() =>
              usePlayer.getState().playContextOrToggle(
                rows.map((r) => r.track.id),
                context,
              )
            }
          />
        )}
        <button
          aria-label={t('Tùy chọn khác')}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            openMenu(r.left, r.bottom + 6, `playlist:${id}`)
          }}
          className="text-subdued transition hover:scale-105 hover:text-white"
        >
          <Ellipsis size={32} />
        </button>
      </ActionBar>

      {/* Spotify's shortcuts under a new playlist. */}
      <div className="-mt-1 mb-4 flex flex-wrap gap-2 px-4 md:px-7">
        <button
          onClick={() => setAdderOpen((n) => n + 1)}
          className="flex items-center gap-2 rounded-full bg-white/[0.08] px-4 py-2 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/15"
        >
          <Plus size={17} /> {t('Thêm')}
        </button>
        <button
          onClick={edit}
          className="flex items-center gap-2 rounded-full bg-white/[0.08] px-4 py-2 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/15"
        >
          <Pencil size={15} /> {t('Tên và thông tin chi tiết')}
        </button>
      </div>

      {rows.length > 0 && <TrackList rows={rows} context={context} playlistId={id} defaultOrder={t('Thứ tự tùy chỉnh')} />}

      <PlaylistAdder playlist={playlist} startOpen={rows.length === 0} openSignal={adderOpen} />
      {menu}
    </div>
  )
}

/** "Let's find something for your playlist" search box. */
function PlaylistAdder({ playlist, startOpen, openSignal }: { playlist: Playlist; startOpen: boolean; openSignal: number }) {
  const [open, setOpen] = useState(startOpen)
  const [q, setQ] = useState('')
  const local = useTrackStore((s) => s.local)
  const inputRef = useRef<HTMLInputElement>(null)
  const inPlaylist = new Set(playlist.tracks.map((tk) => tk.id))

  useEffect(() => setOpen(startOpen), [playlist.id, startOpen])
  // "+ Thêm": open the search box and jump to it.
  useEffect(() => {
    if (!openSignal) return
    setOpen(true)
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }, [openSignal])

  if (!open) {
    return (
      <div className="mt-6 flex justify-end px-6">
        <button onClick={() => setOpen(true)} className="text-sm font-bold text-subdued hover:text-white">
          {t('Tìm thêm')}
        </button>
      </div>
    )
  }

  const needle = normalize(q.trim())
  const all = [...catalogTracks, ...local]
  const results = needle
    ? all.filter((tk) => normalize(`${tk.title} ${tk.artistName} ${tk.albumTitle ?? ''}`).includes(needle))
    : all.filter((tk) => !inPlaylist.has(tk.id)).slice(0, 6)

  return (
    <section className="mx-6 mt-8 border-t border-white/10 pt-6">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-2xl font-bold">{t('Hãy cùng tìm nội dung cho danh sách phát của bạn')}</h2>
          <div className="relative mt-4 w-full max-w-xl">
            <Search size={18} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-subdued" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('Tìm bài hát, nghệ sĩ, album')}
              className="h-11 w-full rounded-xl bg-white/[0.08] pr-3 pl-11 text-[15px] ring-1 ring-white/10 outline-none placeholder:text-subdued focus:ring-2 focus:ring-accent"
            />
          </div>
        </div>
        <button aria-label={t('Đóng')} onClick={() => setOpen(false)} className="p-2 text-subdued hover:text-white">
          <X size={24} />
        </button>
      </div>
      <div className="mt-4">
        {!needle && <div className="mb-2 text-sm text-subdued">{t('Đề xuất')}</div>}
        {results.map((tk) => (
          <div key={tk.id} className="group flex items-center gap-3 rounded-md px-2 py-2 hover:bg-white/10">
            <Cover spec={tk.cover} className="h-10 w-10" />
            <div className="min-w-0 flex-1">
              <div className="truncate">{tk.title}</div>
              <div className="truncate text-sm text-subdued">{tk.artistName}</div>
            </div>
            <div className="hidden flex-1 truncate text-sm text-subdued md:block">{tk.albumTitle ?? t('Tệp cục bộ')}</div>
            <button
              onClick={() => {
                useLibrary.getState().addToPlaylist(playlist.id, tk.id)
                toast(t('Đã thêm vào {0}', playlist.name))
              }}
              className="rounded-full border border-white/40 px-4 py-1.5 text-sm font-bold hover:scale-105 hover:border-white"
            >
              {t('Thêm')}
            </button>
          </div>
        ))}
        {needle && results.length === 0 && <div className="py-4 text-subdued">{t('Không tìm thấy bài hát nào.')}</div>}
      </div>
    </section>
  )
}
