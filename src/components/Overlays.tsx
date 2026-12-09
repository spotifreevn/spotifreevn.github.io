import { ImagePlus, Trash2, X, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLibrary } from '../store/library'
import { useUi } from '../store/ui'
import { PlaylistCover } from './Cover'
import { t } from '../lib/i18n'

export function Toast() {
  const tk = useUi((s) => s.toast)
  if (!tk) return null
  // A long message (e.g. why Spotify refused a sign-in) wraps onto a few lines instead of being cut off.
  const long = tk.msg.length > 64
  return (
    <div
      key={tk.id}
      role="status"
      className={`toast fixed bottom-28 left-1/2 z-[60] flex -translate-x-1/2 items-center overflow-hidden bg-white text-sm font-semibold text-black shadow-[0_12px_40px_rgba(0,0,0,0.5)] ${
        long ? 'w-max max-w-[min(520px,calc(100vw-24px))] rounded-2xl' : 'max-w-[calc(100vw-24px)] rounded-full'
      } ${tk.action ? 'gap-3 py-1.5 pr-1.5 pl-5' : 'px-5 py-2.5'}`}
    >
      <span className={long ? 'leading-snug' : 'truncate'}>{tk.msg}</span>
      {tk.action && (
        <button
          onClick={() => {
            tk.action!.run()
            useUi.setState({ toast: null })
          }}
          className="flex shrink-0 items-center gap-1.5 rounded-full bg-black px-3.5 py-1.5 text-[13px] font-bold text-white transition hover:bg-black/80"
        >
          <RotateCcw size={14} /> {tk.action.label}
        </button>
      )}
      {tk.action && (
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-[3px] origin-left bg-accent"
          style={{ animation: `toast-time ${tk.duration}ms linear forwards` }}
        />
      )}
    </div>
  )
}

export function EditPlaylistModal() {
  const id = useUi((s) => s.editingPlaylistId)
  const playlist = useLibrary((s) => s.playlists.find((p) => p.id === id))
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  /** undefined: keep the current picture; '': remove it; otherwise the new one. */
  const [image, setImage] = useState<string | undefined>(undefined)
  const [imgError, setImgError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (playlist) {
      setName(playlist.name)
      setDescription(playlist.description)
      setImage(undefined)
      setImgError('')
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
      ...(image !== undefined ? { image: image || undefined } : {}),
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
        className="w-[524px] max-w-[92vw] rounded-3xl bg-popover p-6 shadow-2xl ring-1 ring-white/10"
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-2xl font-bold">{t('Sửa thông tin chi tiết')}</h2>
          <button type="button" aria-label={t('Đóng')} onClick={close} className="rounded-full p-1.5 hover:bg-white/10">
            <X size={20} />
          </button>
        </div>
        <div className="flex gap-4">
          <div className="group relative h-44 w-44 shrink-0">
            <PlaylistCover
              playlist={image === undefined ? playlist : { ...playlist, image: image || undefined }}
              className="h-44 w-44 shadow-lg"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded bg-black/60 text-sm font-semibold opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            >
              <ImagePlus size={36} /> {t('Chọn ảnh')}
            </button>
            {(image || (image === undefined && playlist.image)) && (
              <button
                type="button"
                aria-label={t('Xóa ảnh')}
                title={t('Xóa ảnh')}
                onClick={() => setImage('')}
                className="absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-black focus-visible:opacity-100"
              >
                <Trash2 size={15} />
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f) return
                try {
                  setImage(await squareJpeg(f))
                  setImgError('')
                } catch {
                  setImgError(t('Không đọc được ảnh này. Thử ảnh JPG hoặc PNG khác.'))
                }
              }}
            />
          </div>
          <div className="flex flex-1 flex-col gap-3">
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('Thêm tên')}
              maxLength={100}
              className="rounded bg-white/10 px-3 py-2.5 text-sm outline-none focus:bg-[#333] focus:ring-1 focus:ring-white/60"
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('Thêm phần mô tả không bắt buộc')}
              maxLength={300}
              className="flex-1 resize-none rounded bg-white/10 px-3 py-2.5 text-sm outline-none focus:bg-[#333] focus:ring-1 focus:ring-white/60"
            />
          </div>
        </div>
        {imgError && <p className="mt-3 text-sm text-red-300">{imgError}</p>}
        <p className="mt-4 text-[11px] leading-relaxed text-subdued">
          {t('Ảnh được thu nhỏ thành hình vuông và lưu cùng thư viện của bạn (cả trong tài khoản nếu đã đăng nhập).')}
        </p>
        <div className="mt-5 flex justify-end">
          <button type="submit" className="rounded-full bg-white px-8 py-3 font-bold text-black transition hover:scale-105">
            {t('Lưu')}
          </button>
        </div>
      </form>
    </div>
  )
}

/** A picture cut to a centered square and shrunk to a small JPEG, so it fits in the synced library. */
function squareJpeg(file: File, size = 320) {
  return new Promise<string>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      const ctx = canvas.getContext('2d')
      if (!ctx || !side) return reject(new Error('image'))
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', 0.82))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('image'))
    }
    img.src = url
  })
}
