import { Ellipsis, Pencil, Search, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { Cover, PlaylistCover } from '../components/Cover'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { tracks as catalogTracks } from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { formatTotal, normalize } from '../lib/format'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { getTrack, useTrackStore } from '../store/tracks'
import { toast, useUi } from '../store/ui'
import type { Playlist } from '../types'
import NotFound from './NotFound'

export default function PlaylistPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const playlist = useLibrary((s) => s.playlists.find((p) => p.id === id))
  const local = useTrackStore((s) => s.local)
  const durations = useTrackStore((s) => s.durations)
  const { playing } = useContextState('playlist', id)
  const [menuOpen, setMenuOpen] = useState(false)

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

  const remove = () => {
    if (!confirm(`Xóa "${playlist.name}" khỏi Thư viện?`)) return
    useLibrary.getState().deletePlaylist(id)
    toast('Đã xóa khỏi Thư viện')
    navigate('/')
  }

  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        backdrop={firstCover?.image}
        kind="Danh sách phát"
        title={playlist.name}
        onTitleClick={edit}
        cover={
          <button onClick={edit} className="group relative h-full w-full" aria-label="Sửa thông tin chi tiết">
            <PlaylistCover playlist={playlist} className="h-full w-full" />
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded bg-black/60 opacity-0 transition-opacity group-hover:opacity-100">
              <Pencil size={40} />
              <span className="text-sm">Chọn ảnh</span>
            </span>
          </button>
        }
        meta={
          <>
            {playlist.description && <div className="mb-1 w-full text-subdued">{playlist.description}</div>}
            <span className="font-bold text-white">Bạn</span>
            {rows.length > 0 && (
              <>
                <Dot />
                <span>
                  {rows.length} bài hát{total > 0 && `, ${formatTotal(total)}`}
                </span>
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
            onClick={() => usePlayer.getState().playContextOrToggle(rows.map((r) => r.track.id), context)}
          />
        )}
        <div className="relative">
          <button
            aria-label="Tùy chọn khác"
            onClick={() => setMenuOpen(!menuOpen)}
            className="text-subdued transition hover:scale-105 hover:text-white"
          >
            <Ellipsis size={32} />
          </button>
          {menuOpen && (
            <div
              className="absolute top-10 left-0 z-30 w-56 rounded-xl bg-[#1d1d27] p-1.5 text-sm shadow-2xl ring-1 ring-white/10"
              onMouseLeave={() => setMenuOpen(false)}
            >
              <button
                onClick={() => {
                  setMenuOpen(false)
                  edit()
                }}
                className="flex w-full items-center gap-3 rounded-sm px-3 py-2.5 hover:bg-white/10"
              >
                <Pencil size={16} /> Sửa thông tin chi tiết
              </button>
              <button
                onClick={remove}
                className="flex w-full items-center gap-3 rounded-sm px-3 py-2.5 hover:bg-white/10"
              >
                <Trash2 size={16} /> Xóa
              </button>
            </div>
          )}
        </div>
      </ActionBar>

      {rows.length > 0 && <TrackList rows={rows} context={context} showAddedAt playlistId={id} />}

      <PlaylistAdder playlist={playlist} startOpen={rows.length === 0} />
    </div>
  )
}

/** "Let's find something for your playlist" search box. */
function PlaylistAdder({ playlist, startOpen }: { playlist: Playlist; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const [q, setQ] = useState('')
  const local = useTrackStore((s) => s.local)
  const inputRef = useRef<HTMLInputElement>(null)
  const inPlaylist = new Set(playlist.tracks.map((t) => t.id))

  useEffect(() => setOpen(startOpen), [playlist.id, startOpen])

  if (!open) {
    return (
      <div className="mt-6 flex justify-end px-6">
        <button onClick={() => setOpen(true)} className="text-sm font-bold text-subdued hover:text-white">
          Tìm thêm
        </button>
      </div>
    )
  }

  const needle = normalize(q.trim())
  const all = [...catalogTracks, ...local]
  const results = needle
    ? all.filter((t) => normalize(`${t.title} ${t.artistName} ${t.albumTitle ?? ''}`).includes(needle))
    : all.filter((t) => !inPlaylist.has(t.id)).slice(0, 6)

  return (
    <section className="mx-6 mt-8 border-t border-white/10 pt-6">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-2xl font-bold">Hãy cùng tìm nội dung cho danh sách phát của bạn</h2>
          <div className="relative mt-4 w-full max-w-sm">
            <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-subdued" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Tìm bài hát"
              className="h-10 w-full rounded bg-white/10 pr-3 pl-10 text-sm outline-none placeholder:text-subdued focus:ring-1 focus:ring-white/50"
            />
          </div>
        </div>
        <button aria-label="Đóng" onClick={() => setOpen(false)} className="p-2 text-subdued hover:text-white">
          <X size={24} />
        </button>
      </div>
      <div className="mt-4">
        {!needle && <div className="mb-2 text-sm text-subdued">Đề xuất</div>}
        {results.map((t) => (
          <div key={t.id} className="group flex items-center gap-3 rounded-md px-2 py-2 hover:bg-white/10">
            <Cover spec={t.cover} className="h-10 w-10" />
            <div className="min-w-0 flex-1">
              <div className="truncate">{t.title}</div>
              <div className="truncate text-sm text-subdued">{t.artistName}</div>
            </div>
            <div className="hidden flex-1 truncate text-sm text-subdued md:block">{t.albumTitle ?? 'Tệp cục bộ'}</div>
            <button
              onClick={() => {
                useLibrary.getState().addToPlaylist(playlist.id, t.id)
                toast(`Đã thêm vào ${playlist.name}`)
              }}
              className="rounded-full border border-white/40 px-4 py-1.5 text-sm font-bold hover:scale-105 hover:border-white"
            >
              Thêm
            </button>
          </div>
        ))}
        {needle && results.length === 0 && <div className="py-4 text-subdued">Không tìm thấy bài hát nào.</div>}
      </div>
    </section>
  )
}
