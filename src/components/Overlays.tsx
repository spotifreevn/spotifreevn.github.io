import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLibrary } from '../store/library'
import { useUi } from '../store/ui'
import { PlaylistCover } from './Cover'

export function Toast() {
  const t = useUi((s) => s.toast)
  if (!t) return null
  return (
    <div
      key={t.id}
      role="status"
      className="toast fixed bottom-28 left-1/2 z-50 -translate-x-1/2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-black shadow-[0_12px_40px_rgba(0,0,0,0.5)]"
    >
      {t.msg}
    </div>
  )
}

export function EditPlaylistModal() {
  const id = useUi((s) => s.editingPlaylistId)
  const playlist = useLibrary((s) => s.playlists.find((p) => p.id === id))
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')

  useEffect(() => {
    if (playlist) {
      setName(playlist.name)
      setDescription(playlist.description)
    }
    // Only reset the form when a different playlist is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  if (!playlist) return null

  function close() {
    useUi.setState({ editingPlaylistId: null })
  }

  const save = () => {
    useLibrary.getState().updatePlaylist(playlist.id, {
      name: name.trim() || playlist.name,
      description: description.trim(),
    })
    close()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70" onMouseDown={close}>
      <form
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
        className="w-[524px] max-w-[92vw] rounded-3xl bg-[#1d1d27] p-6 shadow-2xl ring-1 ring-white/10"
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-2xl font-bold">Sửa thông tin chi tiết</h2>
          <button type="button" aria-label="Đóng" onClick={close} className="rounded-full p-1.5 hover:bg-white/10">
            <X size={20} />
          </button>
        </div>
        <div className="flex gap-4">
          <PlaylistCover playlist={playlist} className="h-44 w-44 shadow-lg" />
          <div className="flex flex-1 flex-col gap-3">
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Thêm tên"
              maxLength={100}
              className="rounded bg-white/10 px-3 py-2.5 text-sm outline-none focus:bg-[#333] focus:ring-1 focus:ring-white/60"
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Thêm phần mô tả không bắt buộc"
              maxLength={300}
              className="flex-1 resize-none rounded bg-white/10 px-3 py-2.5 text-sm outline-none focus:bg-[#333] focus:ring-1 focus:ring-white/60"
            />
          </div>
        </div>
        <div className="mt-5 flex justify-end">
          <button
            type="submit"
            className="rounded-full bg-white px-8 py-3 font-bold text-black transition hover:scale-105"
          >
            Lưu
          </button>
        </div>
      </form>
    </div>
  )
}
