import { Download, ImageUp, Link2, Loader2, ScanLine, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'
import { create } from 'zustand'
import { albumById, artistById } from '../data/catalog'
import { saveFile } from '../lib/backup'
import { t } from '../lib/i18n'
import { loadCover } from '../lib/lyricsCard'
import {
  CODE_LAYOUT,
  codePath,
  codeSvg,
  codeTarget,
  readCodes,
  resolveCode,
  toGray,
  type CodeKind,
  type CodeTarget,
} from '../lib/spotifreeCode'
import { getTrack } from '../store/tracks'
import { toast } from '../store/ui'
import type { CoverSpec } from '../types'
import { Cover } from './Cover'
import { pageLink, shareLink } from './LibraryMenu'

/** What a code is shown for. */
export interface CodeItem {
  /** Catalog id ("db-…", "db-al-…", "db-ar-…"). */
  id: string
  title: string
  subtitle: string
  cover: CoverSpec
}

// The dialogs live outside menus (they close as soon as an item is picked).
const useCodeUi = create<{ item: CodeItem | null; scanning: boolean }>(() => ({ item: null, scanning: false }))

/** Show the Spotifree code of a song, album or artist. */
export const openCode = (item: CodeItem) => useCodeUi.setState({ item })
/** Open the scanner (camera, or a picture). */
export const openScanner = () => useCodeUi.setState({ scanning: true })
/** Whether this catalog id has a code (your own files don't). */
export const hasCode = (id: string) => !!codeTarget(id)

/** Mounted once in App. */
export function CodeHost() {
  const item = useCodeUi((s) => s.item)
  const scanning = useCodeUi((s) => s.scanning)
  return (
    <>
      {item && <CodeDialog key={item.id} item={item} onClose={() => useCodeUi.setState({ item: null })} />}
      {scanning && <ScanDialog onClose={() => useCodeUi.setState({ scanning: false })} />}
    </>
  )
}

const kindName = (k: CodeKind) => (k === 'track' ? t('Bài hát') : k === 'album' ? t('Album') : t('Nghệ sĩ'))

function Shell({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div
      className="backdrop-in fixed inset-0 z-[70] flex items-end justify-center bg-black/70 p-3 backdrop-blur-md sm:items-center"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal
        aria-label={label}
        onMouseDown={(e) => e.stopPropagation()}
        className="dialog-in relative max-h-[calc(100dvh/var(--zoom)-1.5rem)] w-full max-w-[440px] overflow-y-auto overscroll-contain rounded-[28px] bg-[linear-gradient(180deg,#23222e,#17161f)] p-5 shadow-[0_40px_120px_-20px_rgba(0,0,0,0.9)] ring-1 ring-white/10 sm:p-6"
      >
        <button
          aria-label={t('Đóng')}
          onClick={onClose}
          className="absolute top-4 right-4 z-10 flex h-9 w-9 items-center justify-center rounded-full text-subdued hover:bg-white/10 hover:text-white"
        >
          <X size={18} />
        </button>
        {children}
      </div>
    </div>,
    document.body,
  )
}

/** The code card: the cover with the code under it, like a sticker. */
function CodeDialog({ item, onClose }: { item: CodeItem; onClose: () => void }) {
  const target = codeTarget(item.id)!
  const svg = useMemo(() => codeSvg(target), [target])
  const [saving, setSaving] = useState(false)
  const link = pageLink(codePath(target.kind, item.id))

  const save = async () => {
    setSaving(true)
    try {
      const blob = await cardPng(item, svg)
      saveFile(
        blob,
        `ma-spotifree-${item.title
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '')
          .replace(/đ/gi, 'd')
          .replace(/[^\w]+/g, '-')
          .toLowerCase()}.png`,
      )
    } catch {
      toast(t('Không lưu được ảnh. Thử lại sau.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Shell label={t('Mã Spotifree')} onClose={onClose}>
      <div className="mb-4 pr-10">
        <div className="flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] text-accent uppercase">
          <ScanLine size={13} /> {t('Mã Spotifree')}
        </div>
        <div className="mt-1 truncate text-lg leading-[1.25] font-extrabold tracking-[-0.01em]">{item.title}</div>
        <div className="truncate text-sm text-subdued">
          {kindName(target.kind)} · {item.subtitle}
        </div>
      </div>
      <div className="overflow-hidden rounded-3xl bg-black/30 ring-1 ring-white/10">
        <Cover spec={item.cover} round={target.kind === 'artist'} eager className="aspect-square w-full rounded-none" />
        <div
          className="code-svg [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
          role="img"
          aria-label={t('Mã Spotifree của {0}', item.title)}
          // Drawn by codeSvg from the item's id only (no outside text in it).
          dangerouslySetInnerHTML={{ __html: svg.replace('rx="24"', 'rx="0"') }}
        />
      </div>
      <p className="mt-3 text-center text-xs leading-relaxed text-subdued">
        {t('Mở Spotifree, bấm nút quét mã ở ô tìm kiếm rồi đưa camera vào mã để mở ngay.')}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          onClick={() => void save()}
          disabled={saving}
          className="bg-brand flex h-11 items-center justify-center gap-2 rounded-full text-sm font-bold text-on-accent transition hover:brightness-110 disabled:opacity-60"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} {t('Lưu ảnh')}
        </button>
        <button
          onClick={() => void shareLink(link, item.title)}
          className="flex h-11 items-center justify-center gap-2 rounded-full bg-white/[0.08] text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/[0.12]"
        >
          <Link2 size={16} /> {t('Sao chép liên kết')}
        </button>
      </div>
    </Shell>
  )
}

/** The card as a picture: the cover (when it can be drawn) above the code. */
async function cardPng(item: CodeItem, svg: string): Promise<Blob> {
  const W = 1080
  const codeH = Math.round((W * CODE_LAYOUT.height) / CODE_LAYOUT.width)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = W + codeH
  const ctx = canvas.getContext('2d')!
  const cover = await loadCover(item.cover.image).catch(() => null)
  if (cover) {
    // Cover-fit the square.
    const s = Math.max(W / cover.naturalWidth, W / cover.naturalHeight)
    ctx.drawImage(
      cover,
      (W - cover.naturalWidth * s) / 2,
      (W - cover.naturalHeight * s) / 2,
      cover.naturalWidth * s,
      cover.naturalHeight * s,
    )
  } else {
    const g = ctx.createLinearGradient(0, 0, W, W)
    g.addColorStop(0, `hsl(${item.cover.hue} 60% 45%)`)
    g.addColorStop(1, `hsl(${item.cover.hue2} 60% 30%)`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, W)
  }
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('rx="24"', 'rx="0"'))
  await img.decode()
  ctx.drawImage(img, 0, W, W, codeH)
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('toBlob'))), 'image/png'))
}

/** Where a scanned code leads, with a name for the message; null when it isn't on Spotifree (any more). */
function lookUp(c: CodeTarget): { path: string; name: string } | null {
  const id = resolveCode(c)
  if (!id) return null
  const name = c.kind === 'track' ? getTrack(id)?.title : c.kind === 'album' ? albumById[id]?.title : artistById[id]?.name
  return { path: codePath(c.kind, id), name: name ?? '' }
}

/** Pixels of an image or video frame, at most `max` wide (enough for the bars, quick to read). */
function pixels(src: CanvasImageSource, sw: number, sh: number, max: number, crop?: { x: number; y: number; w: number; h: number }) {
  const c = crop ?? { x: 0, y: 0, w: sw, h: sh }
  const k = Math.min(1, max / c.w)
  const w = Math.max(1, Math.round(c.w * k))
  const h = Math.max(1, Math.round(c.h * k))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(src, c.x, c.y, c.w, c.h, 0, 0, w, h)
  return { g: toGray(ctx.getImageData(0, 0, w, h).data, w, h), w, h }
}

/** The scanner: the camera reads codes held in the frame; a picture with a code works too. */
function ScanDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const video = useRef<HTMLVideoElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [camera, setCamera] = useState<'starting' | 'on' | 'none' | 'denied'>('starting')
  const [note, setNote] = useState('')
  const done = useRef(false)

  const found = (codes: CodeTarget[]) => {
    for (const c of codes) {
      const hit = lookUp(c)
      if (hit) {
        done.current = true
        onClose()
        navigate(hit.path)
        toast(hit.name ? t('Đã mở {0}', hit.name) : t('Đã mở'))
        return true
      }
    }
    if (codes.length) setNote(t('Đọc được mã nhưng không còn thấy trên Spotifree (có thể đã bị xóa).'))
    return false
  }

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer = 0
    let live = true
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera('none')
      return
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then(async (s) => {
        if (!live) return s.getTracks().forEach((tr) => tr.stop())
        stream = s
        const v = video.current!
        v.srcObject = s
        await v.play().catch(() => {})
        setCamera('on')
        // A few times a second: the part inside the frame drawn on screen (a wide strip in the middle).
        const tick = () => {
          if (!live || done.current) return
          if (v.videoWidth) {
            const vw = v.videoWidth
            const vh = v.videoHeight
            const crop = { x: vw * 0.05, y: vh * 0.25, w: vw * 0.9, h: vh * 0.5 }
            const a = pixels(v, vw, vh, 720, crop)
            if (found(readCodes(a.g, a.w, a.h))) return
          }
          timer = window.setTimeout(tick, 150)
        }
        tick()
      })
      .catch((e: Error) => live && setCamera(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'denied' : 'none'))
    return () => {
      live = false
      clearTimeout(timer)
      stream?.getTracks().forEach((tr) => tr.stop())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fromPicture = async (f: File | undefined) => {
    if (!f) return
    setNote(t('Đang đọc ảnh…'))
    try {
      const bmp = await createImageBitmap(f)
      // Large first (a code may be small in a screenshot), then smaller (a blurry photo reads better shrunk).
      for (const max of [1600, 900, 500]) {
        const a = pixels(bmp, bmp.width, bmp.height, max)
        const codes = readCodes(a.g, a.w, a.h)
        if (codes.length) return void found(codes)
      }
      setNote(t('Không thấy mã Spotifree trong ảnh này. Chọn ảnh rõ hơn, mã nằm ngang và không bị che.'))
    } catch {
      setNote(t('Không mở được ảnh này.'))
    }
  }

  return (
    <Shell label={t('Quét mã Spotifree')} onClose={onClose}>
      <div className="mb-4 pr-10">
        <div className="flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] text-accent uppercase">
          <ScanLine size={13} /> {t('Quét mã Spotifree')}
        </div>
        <div className="mt-1 text-lg leading-[1.25] font-extrabold tracking-[-0.01em]">{t('Đưa mã vào khung')}</div>
      </div>
      <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-black ring-1 ring-white/10">
        <video ref={video} muted playsInline className="h-full w-full object-cover" aria-hidden />
        {camera === 'on' ? (
          <div aria-hidden className="scan-frame pointer-events-none absolute inset-x-[5%] inset-y-[25%] rounded-2xl">
            <div className="scan-line absolute inset-x-3 h-0.5 rounded-full bg-accent shadow-[0_0_12px_2px] shadow-accent/60" />
          </div>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-white/70">
            {camera === 'starting' ? (
              <>
                <Loader2 size={22} className="animate-spin text-accent" /> {t('Đang mở camera…')}
              </>
            ) : camera === 'denied' ? (
              t('Spotifree chưa được dùng camera. Cho phép camera trong trình duyệt, hoặc chọn một ảnh có mã.')
            ) : (
              t('Máy này không có camera dùng được. Bạn có thể chọn một ảnh có mã.')
            )}
          </div>
        )}
      </div>
      <p className="mt-3 min-h-5 text-center text-xs leading-relaxed text-subdued" aria-live="polite">
        {note || (camera === 'on' ? t('Giữ mã nằm ngang trong khung, đủ sáng. Mã được đọc tự động.') : '')}
      </p>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void fromPicture(e.target.files?.[0])} />
      <button
        onClick={() => file.current?.click()}
        className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-white/[0.08] text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/[0.12]"
      >
        <ImageUp size={16} /> {t('Chọn ảnh có mã')}
      </button>
    </Shell>
  )
}
