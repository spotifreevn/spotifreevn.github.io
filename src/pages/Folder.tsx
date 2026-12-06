import { Ellipsis, Folder as FolderIcon, ListMusic, Pencil } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { ContextCard } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { libraryTrackIds, useLibraryMenu } from '../components/LibraryMenu'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import { DRAG_PLAYLIST } from '../lib/drag'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { toast } from '../store/ui'
import NotFound from './NotFound'

const COLOR = '#3a4a6b'

/** A library folder: its playlists, play them all, rename it. */
export default function FolderPage() {
  const { id = '' } = useParams()
  const { state } = useLocation()
  const navigate = useNavigate()
  const folder = useLibrary((s) => s.folders.find((f) => f.id === id))
  const playlists = useLibrary((s) => s.playlists)
  const resolve = useResolveContext()
  const { open: openMenu, element: menu } = useLibraryMenu()
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')
  const [dropping, setDropping] = useState(false)
  const { playing } = useContextState('playlist', `folder-${id}`)

  // Opened right after "Tạo thư mục" / "Đổi tên": start with the name box.
  useEffect(() => {
    if ((state as { rename?: boolean } | null)?.rename && folder) {
      setName(folder.name)
      setRenaming(true)
      navigate('.', { replace: true, state: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, state])

  if (!folder) return <NotFound />

  const items = folder.playlistIds
    .map((pid) => resolve({ type: 'playlist', id: pid, name: playlists.find((p) => p.id === pid)?.name ?? '' }))
    .filter((x): x is ResolvedContext => !!x)
  const ids = libraryTrackIds(`folder:${id}`)
  const context = { type: 'playlist' as const, id: `folder-${id}`, name: folder.name }

  const finishRename = () => {
    useLibrary.getState().renameFolder(id, name)
    setRenaming(false)
  }

  return (
    <div
      className={`min-h-full pb-10 transition ${dropping ? 'bg-accent/[0.06]' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_PLAYLIST)) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        setDropping(false)
        const pid = e.dataTransfer.getData(DRAG_PLAYLIST)
        if (!pid) return
        e.preventDefault()
        useLibrary.getState().moveToFolder(pid, id)
        toast(`Đã chuyển vào ${folder.name}`)
      }}
    >
      <PageHeader
        color={COLOR}
        kind="Thư mục"
        title={folder.name}
        onTitleClick={() => {
          setName(folder.name)
          setRenaming(true)
        }}
        titleNode={
          renaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                finishRename()
              }}
              className="my-3"
            >
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onFocus={(e) => e.target.select()}
                onBlur={finishRename}
                onKeyDown={(e) => e.key === 'Escape' && setRenaming(false)}
                maxLength={100}
                aria-label="Tên thư mục"
                className="w-full max-w-[640px] rounded-xl bg-black/30 px-3 py-1 text-4xl font-black tracking-[-0.01em] outline-none ring-2 ring-white/40 focus:ring-accent md:text-6xl"
              />
            </form>
          ) : undefined
        }
        cover={
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-white/[0.12] to-white/[0.03]">
            <FolderIcon className="h-1/3 w-1/3 text-white/70" />
          </div>
        }
        meta={
          <>
            <span className="font-bold text-white">{folder.playlistIds.length} danh sách phát</span>
            {ids.length > 0 && (
              <>
                <Dot />
                <span>{ids.length} bài hát</span>
              </>
            )}
          </>
        }
      />
      <ActionBar color={COLOR}>
        {ids.length > 0 && (
          <PlayButton size="lg" playing={playing} onClick={() => usePlayer.getState().playContextOrToggle(ids, context)} />
        )}
        <button
          onClick={() => navigate(`/playlist/${useLibrary.getState().createPlaylist(undefined, id)}`)}
          className="flex items-center gap-2 rounded-full bg-white/[0.08] px-4 py-2 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/15"
        >
          <ListMusic size={16} /> Tạo danh sách phát
        </button>
        <button
          onClick={() => {
            setName(folder.name)
            setRenaming(true)
          }}
          className="flex items-center gap-2 rounded-full bg-white/[0.08] px-4 py-2 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/15"
        >
          <Pencil size={15} /> Đổi tên
        </button>
        <button
          aria-label="Tùy chọn khác"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            openMenu(r.left, r.bottom + 6, `folder:${id}`)
          }}
          className="text-subdued transition hover:scale-105 hover:text-white"
        >
          <Ellipsis size={30} />
        </button>
      </ActionBar>

      {items.length ? (
        <div className="flex flex-wrap gap-1 px-2 md:px-4">
          {items.map((item) => (
            <ContextCard key={item.ctx.id} item={item} />
          ))}
        </div>
      ) : (
        <div className="mx-4 rounded-3xl border border-dashed border-white/15 px-6 py-12 text-center md:mx-7">
          <FolderIcon size={40} className="mx-auto mb-3 text-subdued" />
          <div className="text-lg font-bold">Thư mục này còn trống</div>
          <p className="mx-auto mt-1 max-w-md text-sm text-subdued">
            Kéo danh sách phát từ Thư viện bên trái thả vào đây, hoặc bấm chuột phải vào một danh sách phát → “Di chuyển sang thư mục”.
          </p>
        </div>
      )}
      {menu}
    </div>
  )
}
