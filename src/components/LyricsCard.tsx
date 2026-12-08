import { Copy, Download, Quote, Share2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useCoverColor } from '../lib/color'
import { t } from '../lib/i18n'
import type { Lyrics } from '../lib/lyrics'
import { currentTime, usePlayer } from '../store/player'
import { toast } from '../store/ui'
import type { Track } from '../types'
import { artistNames } from './ArtistLinks'

/** Most lines on one card: more would have to be too small to read on a phone. */
const MAX_LINES = 6
const FONT = '"Be Vietnam Pro", "Segoe UI", system-ui, sans-serif'

type Format = 'post' | 'story'
type Look = { id: string; name: string; bg: (song: string) => [string, string]; ink: string; soft: string }

const LOOKS: Look[] = [
  { id: 'song', name: 'Màu bài hát', bg: (c) => [mix(c, '#000', 0.25), mix(c, '#000', 0.72)], ink: '#fff', soft: 'rgba(255,255,255,0.72)' },
  { id: 'amber', name: 'Hổ phách', bg: () => ['#ffc35a', '#ff5f3a'], ink: '#1c120c', soft: 'rgba(28,18,12,0.72)' },
  { id: 'son', name: 'Son', bg: () => ['#a3263a', '#3a0d16'], ink: '#fff', soft: 'rgba(255,255,255,0.72)' },
  { id: 'night', name: 'Đêm', bg: () => ['#262636', '#0d0d14'], ink: '#fff', soft: 'rgba(255,255,255,0.7)' },
  { id: 'paper', name: 'Giấy', bg: () => ['#f6ecdb', '#e9dcc4'], ink: '#231a12', soft: 'rgba(35,26,18,0.68)' },
]

/** Any CSS colour (the app's are hsl()) as #rrggbb: a canvas reads it back that way. */
let probe: CanvasRenderingContext2D | null = null
function toHex(c: string) {
  probe ??= document.createElement('canvas').getContext('2d')
  if (!probe) return '#28283a'
  probe.fillStyle = '#28283a'
  probe.fillStyle = c
  return String(probe.fillStyle)
}

/** Blend two colours (a little of `b` when `k` is small). */
function mix(a: string, b: string, k: number) {
  const p = (c: string) => {
    const m = toHex(c).replace('#', '').match(/../g)
    return m && m.length >= 3 ? m.slice(0, 3).map((x) => parseInt(x, 16)) : [40, 40, 50]
  }
  const [x, y] = [p(a), p(b)]
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(',')})`
}

/** The cover, if its server lets it be drawn into a picture that can be saved (CORS). */
function loadCover(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const words = text.split(/\s+/)
  const out: string[] = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (line && ctx.measureText(next).width > width) {
      out.push(line)
      line = w
    } else line = next
  }
  if (line) out.push(line)
  return out
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

/** Draw the card: the song at the top, the chosen lines big in the middle, Spotifree at the bottom. */
function draw(
  canvas: HTMLCanvasElement,
  o: { track: Track; lines: string[]; look: Look; songColor: string; format: Format; cover: HTMLImageElement | null },
) {
  const W = 1080
  const H = o.format === 'story' ? 1920 : 1350
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const [c1, c2] = o.look.bg(o.songColor)
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H)
  g.addColorStop(0, c1)
  g.addColorStop(1, c2)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  // A soft light in the top corner, like the app's glass.
  const glow = ctx.createRadialGradient(W * 0.85, H * 0.08, 0, W * 0.85, H * 0.08, W * 0.8)
  glow.addColorStop(0, 'rgba(255,255,255,0.16)')
  glow.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  const PAD = 96
  const top = o.format === 'story' ? 220 : PAD
  // ---- the song ----
  const C = 132
  let textX = PAD
  if (o.cover) {
    ctx.save()
    roundRect(ctx, PAD, top, C, C, 22)
    ctx.clip()
    ctx.drawImage(o.cover, PAD, top, C, C)
    ctx.restore()
    textX = PAD + C + 32
  }
  ctx.fillStyle = o.look.ink
  ctx.textBaseline = 'alphabetic'
  ctx.font = `800 46px ${FONT}`
  const titleW = W - textX - PAD
  const clip = (s: string) => {
    if (ctx.measureText(s).width <= titleW) return s
    while (s.length > 1 && ctx.measureText(`${s}…`).width > titleW) s = s.slice(0, -1)
    return `${s.trimEnd()}…`
  }
  ctx.fillText(clip(o.track.title), textX, top + 60)
  ctx.font = `600 34px ${FONT}`
  ctx.fillStyle = o.look.soft
  ctx.fillText(clip(artistNames(o.track)), textX, top + 108)

  // ---- the lines: as big as fits ----
  const areaTop = top + C + 90
  const areaBottom = H - (o.format === 'story' ? 330 : 200)
  const width = W - 2 * PAD
  let size = 92
  let laid: string[][] = []
  for (; size >= 40; size -= 4) {
    ctx.font = `800 ${size}px ${FONT}`
    laid = o.lines.map((l) => wrap(ctx, l, width))
    const rows = laid.reduce((n, l) => n + l.length, 0)
    const h = rows * size * 1.28 + (laid.length - 1) * size * 0.35
    if (h <= areaBottom - areaTop) break
  }
  const lineH = size * 1.28
  const gap = size * 0.35
  const total = laid.reduce((n, l) => n + l.length, 0) * lineH + (laid.length - 1) * gap
  let y = areaTop + Math.max(0, (areaBottom - areaTop - total) / 2) + size
  ctx.fillStyle = o.look.ink
  ctx.font = `800 ${size}px ${FONT}`
  for (const rows of laid) {
    for (const row of rows) {
      ctx.fillText(row, PAD, y)
      y += lineH
    }
    y += gap
  }

  // ---- Spotifree ----
  const by = H - (o.format === 'story' ? 220 : 110)
  const M = 56
  ctx.save()
  ctx.translate(PAD, by - M + 10)
  const tile = ctx.createLinearGradient(0, 0, M, M)
  tile.addColorStop(0.05, '#ffc35a')
  tile.addColorStop(0.95, '#ff5f3a')
  ctx.fillStyle = tile
  roundRect(ctx, 0, 0, M, M, M * 0.31)
  ctx.fill()
  ctx.scale(M / 32, M / 32)
  ctx.strokeStyle = '#1c120c'
  ctx.lineWidth = 3.4
  ctx.lineCap = 'round'
  ctx.stroke(new Path2D('M21.2 10.8A5.2 5.2 0 1 0 16 16a5.2 5.2 0 1 1-5.2 5.2'))
  ctx.restore()
  ctx.font = `800 44px ${FONT}`
  ctx.fillStyle = o.look.ink
  // "spoti" in the ink, "free" in the brand's amber → vermilion (in the ink on light cards, where it would fade).
  const wx = PAD + M + 18
  ctx.fillText('spoti', wx, by)
  const fx = wx + ctx.measureText('spoti').width
  if (o.look.ink === '#fff') {
    const brand = ctx.createLinearGradient(fx, 0, fx + ctx.measureText('free').width, 0)
    brand.addColorStop(0, '#ffc35a')
    brand.addColorStop(1, '#ff5f3a')
    ctx.fillStyle = brand
  }
  ctx.fillText('free', fx, by)
  ctx.font = `600 28px ${FONT}`
  ctx.fillStyle = o.look.soft
  ctx.textAlign = 'right'
  ctx.fillText('spotifreevn.github.io', W - PAD, by)
  ctx.textAlign = 'left'
}

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))

/**
 * "Thẻ lời bài hát": pick a few lines and get a picture of them (the song, its colours, Spotifree's mark)
 * to post or send. Made on this device; nothing is uploaded.
 */
export function LyricsCardDialog({ track, lyrics, onClose }: { track: Track; lyrics: Lyrics; onClose: () => void }) {
  const lines = useMemo(() => lyrics.lines.map((l, i) => ({ i, text: l.text.trim(), time: l.time })).filter((l) => l.text), [lyrics])
  const [picked, setPicked] = useState<number[]>(() => {
    // The line being sung (when this song plays), else the first ones.
    let at = 0
    if (lyrics.synced && usePlayer.getState().currentId === track.id) {
      const now = currentTime()
      let k = -1
      lines.forEach((l, j) => l.time !== undefined && l.time <= now + 0.3 && (k = j))
      if (k > 0) at = k
    }
    return lines.slice(at, at + 3).map((l) => l.i)
  })
  const [lookId, setLook] = useState('song')
  const [format, setFormat] = useState<Format>('post')
  const [cover, setCover] = useState<HTMLImageElement | null>(null)
  const [fontsReady, setFontsReady] = useState(false)
  const songColor = useCoverColor(track.cover)
  const canvas = useRef<HTMLCanvasElement>(null)
  const look = LOOKS.find((l) => l.id === lookId) ?? LOOKS[0]
  const chosen = lines.filter((l) => picked.includes(l.i)).map((l) => l.text)

  useEffect(() => {
    let live = true
    void loadCover(track.cover.image).then((img) => live && setCover(img))
    void Promise.all([document.fonts.load(`800 80px ${FONT}`), document.fonts.load(`600 30px ${FONT}`)]).finally(
      () => live && setFontsReady(true),
    )
    return () => {
      live = false
    }
  }, [track])

  useEffect(() => {
    if (canvas.current && fontsReady) draw(canvas.current, { track, lines: chosen, look, songColor, format, cover })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontsReady, picked, lookId, songColor, format, cover, track])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const toggle = (i: number) =>
    setPicked((p) => {
      if (p.includes(i)) return p.filter((x) => x !== i)
      if (p.length >= MAX_LINES) {
        toast(t('Tối đa {0} câu trên một thẻ', MAX_LINES))
        return p
      }
      return [...p, i]
    })

  const picture = async () => {
    const c = canvas.current
    if (!c || !chosen.length) return null
    try {
      return await toBlob(c)
    } catch {
      // The cover's server didn't allow saving it inside a picture: make the card without it.
      setCover(null)
      draw(c, { track, lines: chosen, look, songColor, format, cover: null })
      return toBlob(c)
    }
  }
  const fileName = `${track.title} - ${t('lời bài hát')}.png`.replace(/[\\/:*?"<>|]/g, '')
  const download = async () => {
    const blob = await picture()
    if (!blob) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = fileName
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    toast(t('Đã lưu ảnh'))
  }
  const file = async () => {
    const blob = await picture()
    return blob ? new File([blob], fileName, { type: 'image/png' }) : null
  }
  const canShareFiles = typeof navigator.canShare === 'function'
  const share = async () => {
    const f = await file()
    if (!f) return
    if (navigator.canShare?.({ files: [f] })) {
      try {
        await navigator.share({ files: [f], title: `${track.title} – ${artistNames(track)}` })
      } catch {
        /* closed */
      }
    } else void download()
  }
  const canCopy = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
  const copy = async () => {
    const blob = await picture()
    if (!blob) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      toast(t('Đã sao chép ảnh, dán vào tin nhắn hoặc bài đăng'))
    } catch {
      toast(t('Không sao chép được'))
    }
  }

  return createPortal(
    <div
      className="backdrop-in fixed inset-0 z-[70] flex items-end justify-center bg-black/70 p-3 backdrop-blur-md sm:items-center"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal
        aria-label={t('Thẻ lời bài hát')}
        onMouseDown={(e) => e.stopPropagation()}
        className="dialog-in relative flex max-h-[calc(100dvh/var(--zoom)-1.5rem)] w-full max-w-[920px] flex-col overflow-hidden rounded-[28px] bg-[linear-gradient(180deg,#23222e,#17161f)] shadow-[0_40px_120px_-20px_rgba(0,0,0,0.9)] ring-1 ring-white/10"
      >
        <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-3">
          <div className="min-w-0">
            <h2 className="text-xl leading-[1.25] font-extrabold tracking-[-0.01em]">{t('Thẻ lời bài hát')}</h2>
            <p className="truncate text-sm text-subdued">{t('Chọn tối đa {0} câu để làm ảnh chia sẻ', MAX_LINES)}</p>
          </div>
          <button
            aria-label={t('Đóng')}
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-subdued hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto px-6 pb-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] md:overflow-hidden">
          {/* ---- the picture ---- */}
          <div className="flex min-h-0 items-center justify-center">
            <canvas
              ref={canvas}
              aria-label={t('Xem trước thẻ')}
              className={`max-w-full rounded-2xl shadow-[0_24px_60px_-12px_rgba(0,0,0,0.8)] ring-1 ring-white/10 ${
                format === 'story' ? 'max-h-[min(62dvh,560px)]' : 'max-h-[min(56dvh,500px)]'
              } ${chosen.length ? '' : 'opacity-40'}`}
              style={{ aspectRatio: format === 'story' ? '9 / 16' : '4 / 5' }}
            />
          </div>

          {/* ---- choices ---- */}
          <div className="flex min-h-0 flex-col gap-4">
            <div className="scroll-area min-h-[180px] flex-1 overflow-y-auto rounded-2xl bg-black/25 p-1.5 ring-1 ring-white/[0.06] md:max-h-[300px]">
              {lines.map((l) => {
                const on = picked.includes(l.i)
                return (
                  <button
                    key={l.i}
                    aria-pressed={on}
                    onClick={() => toggle(l.i)}
                    className={`block w-full rounded-xl px-3 py-2 text-left text-[15px] leading-snug font-semibold transition ${
                      on ? 'bg-accent text-on-accent' : 'text-white/75 hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    {l.text}
                  </button>
                )
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t('Màu thẻ')}>
              {LOOKS.map((l) => {
                const [a, b] = l.bg(songColor)
                return (
                  <button
                    key={l.id}
                    role="radio"
                    aria-checked={lookId === l.id}
                    aria-label={t(l.name)}
                    title={t(l.name)}
                    onClick={() => setLook(l.id)}
                    className={`h-9 w-9 rounded-full ring-2 transition ${lookId === l.id ? 'scale-110 ring-white' : 'ring-white/15 hover:ring-white/40'}`}
                    style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}
                  />
                )
              })}
              <div className="ml-auto flex rounded-full bg-white/[0.07] p-1" role="radiogroup" aria-label={t('Khổ ảnh')}>
                {(['post', 'story'] as const).map((f) => (
                  <button
                    key={f}
                    role="radio"
                    aria-checked={format === f}
                    onClick={() => setFormat(f)}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${format === f ? 'bg-white text-black' : 'text-white/75 hover:text-white'}`}
                  >
                    {f === 'post' ? t('Bài đăng') : t('Story')}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => void download()}
                disabled={!chosen.length}
                className="bg-brand inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-bold text-on-accent transition enabled:hover:brightness-110 disabled:opacity-50"
              >
                <Download size={17} /> {t('Tải ảnh')}
              </button>
              {canShareFiles && (
                <button
                  onClick={() => void share()}
                  disabled={!chosen.length}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-white/[0.08] px-5 text-sm font-bold transition hover:bg-white/[0.14] disabled:opacity-50"
                >
                  <Share2 size={17} /> {t('Chia sẻ')}
                </button>
              )}
              {canCopy && (
                <button
                  onClick={() => void copy()}
                  disabled={!chosen.length}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-white/[0.08] px-5 text-sm font-bold transition hover:bg-white/[0.14] disabled:opacity-50"
                >
                  <Copy size={17} /> {t('Sao chép ảnh')}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** "Tạo thẻ lời": opens the card maker for these lyrics. */
export function LyricsCardButton({
  track,
  lyrics,
  className = '',
}: {
  track: Track
  lyrics: Lyrics | null | undefined
  className?: string
}) {
  const [open, setOpen] = useState(false)
  if (!lyrics?.lines.some((l) => l.text.trim())) return null
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={`glass-soft inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-bold whitespace-nowrap transition hover:bg-white/10 ${className}`}
      >
        <Quote size={16} className="text-accent" /> {t('Tạo thẻ lời')}
      </button>
      {open && <LyricsCardDialog track={track} lyrics={lyrics} onClose={() => setOpen(false)} />}
    </>
  )
}
