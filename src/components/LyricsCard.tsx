import { Check, Clapperboard, Copy, Download, ImageIcon, Link2, Loader2, Quote, Share2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { copyText } from '../lib/clipboard'
import { useCoverColor } from '../lib/color'
import { canRoute } from '../lib/eq'
import { formatTime } from '../lib/format'
import { t } from '../lib/i18n'
import type { Lyrics } from '../lib/lyrics'
import {
  FONT,
  loadCover,
  paint,
  PALETTES,
  recordCard,
  SIZES,
  videoRange,
  videoType,
  type CardInput,
  type Format,
  type Style,
} from '../lib/lyricsCard'
import { currentTime, usePlayer } from '../store/player'
import { toast } from '../store/ui'
import type { Track } from '../types'
import { artistNames } from './ArtistLinks'
import { pageLink, trackLink } from './LibraryMenu'

/** Most lines on one card: more would have to be too small to read on a phone. */
const MAX_LINES = 6

const STYLES: { id: Style; name: string }[] = [
  { id: 'classic', name: 'Cổ điển' },
  { id: 'vinyl', name: 'Đĩa than' },
  { id: 'chat', name: 'Tin nhắn' },
  { id: 'polaroid', name: 'Polaroid' },
]
const FORMATS: { id: Format; name: string; hint: string }[] = [
  { id: 'post', name: 'Bài đăng', hint: '4:5' },
  { id: 'square', name: 'Vuông', hint: '1:1' },
  { id: 'story', name: 'Story', hint: '9:16' },
]
type Tab = 'lines' | 'style' | 'color' | 'format'
type Media = 'image' | 'video'

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
const touch = () => matchMedia('(pointer: coarse)').matches
const openSite = (url: string) => window.open(url, '_blank', 'noopener,noreferrer')

/**
 * "Thẻ lời bài hát": pick a few lines and get a picture, or a short video with the song, to post or send.
 * Four styles, five colours, three sizes, a QR code that plays the song from the line quoted. Made on this
 * device; nothing is uploaded.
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
  const [style, setStyle] = useState<Style>('classic')
  const [paletteId, setPalette] = useState('song')
  const [format, setFormat] = useState<Format>('post')
  const [media, setMedia] = useState<Media>('image')
  const [tab, setTab] = useState<Tab>('lines')
  const [cover, setCover] = useState<HTMLImageElement | null>(null)
  const [fontsReady, setFontsReady] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [video, setVideo] = useState<{ state: 'idle' | 'rec' | 'done'; k: number; blob?: Blob; url?: string }>({ state: 'idle', k: 0 })
  const songColor = useCoverColor(track.cover)
  const canvas = useRef<HTMLCanvasElement>(null)
  const thumbs = useRef<Partial<Record<Style, HTMLCanvasElement | null>>>({})
  const ready = useRef<{ key: string; blob: Blob } | null>(null)
  const recording = useRef<AbortController | null>(null)
  const palette = PALETTES.find((p) => p.id === paletteId) ?? PALETTES[0]
  const chosen = lines.filter((l) => picked.includes(l.i))
  const at = chosen[0]?.time
  const link = track.local ? pageLink('/') : trackLink(track.id, at ?? 0)
  const canVideo = lyrics.synced && !!track.src && canRoute(track.src) && !!videoType() && chosen.every((l) => l.time !== undefined)
  const key = JSON.stringify([picked, style, paletteId, format, songColor, !!cover])
  const showVideo = media === 'video' && !!video.url

  const input = (): CardInput => {
    // In a video, the last line lasts until the next one in the song.
    const last = chosen[chosen.length - 1]
    const after = last?.time !== undefined ? lines.find((l) => l.time !== undefined && l.time > last.time!)?.time : undefined
    return {
      track,
      artists: artistNames(track),
      lines: chosen.map((l) => ({ text: l.text, time: l.time })),
      style,
      palette,
      songColor,
      format,
      cover,
      link,
      end: after,
      labels: {
        scan: t('Quét để nghe'),
        moment: at !== undefined && at >= 1 ? t('từ {0} trên Spotifree', formatTime(at)) : t('trên Spotifree'),
        singing: t('đang hát'),
      },
    }
  }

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

  // Draw the card; a moment later, keep its picture ready so "Chia sẻ" can open at once.
  useEffect(() => {
    if (!canvas.current || !fontsReady || !chosen.length) return
    paint(canvas.current, input())
    ready.current = null
    const c = canvas.current
    const timer = setTimeout(
      () =>
        void toBlob(c)
          .then((blob) => blob && (ready.current = { key, blob }))
          .catch(() => {}),
      250,
    )
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontsReady, key, showVideo])

  // The style previews, when that tab is open.
  useEffect(() => {
    if (tab !== 'style' || !fontsReady || !chosen.length) return
    const base = input()
    for (const s of STYLES) {
      const c = thumbs.current[s.id]
      if (c) paint(c, { ...base, style: s.id }, undefined, 0.22)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, fontsReady, key])

  // A change makes the video out of date.
  useEffect(() => {
    recording.current?.abort()
    setVideo((v) => {
      if (v.url) URL.revokeObjectURL(v.url)
      return { state: 'idle', k: 0 }
    })
  }, [key, media])
  useEffect(() => () => recording.current?.abort(), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (sheet) setSheet(false)
      else onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, sheet])

  const toggle = (i: number) =>
    setPicked((p) => {
      if (p.includes(i)) return p.filter((x) => x !== i)
      if (p.length >= MAX_LINES) {
        toast(t('Tối đa {0} câu trên một thẻ', MAX_LINES))
        return p
      }
      return [...p, i].sort((a, b) => a - b)
    })

  const baseName = `${track.title} - ${t('lời bài hát')}`.replace(/[\\/:*?"<>|]/g, '')
  const picture = async () => {
    if (ready.current?.key === key) return ready.current.blob
    const c = canvas.current
    if (!c || !chosen.length) return null
    try {
      return await toBlob(c)
    } catch {
      // The cover's server didn't allow saving it inside a picture: make the card without it.
      setCover(null)
      paint(c, { ...input(), cover: null })
      return toBlob(c)
    }
  }
  /** The file to share: the video when there is one, else the picture. */
  const file = async () => {
    if (media === 'video') {
      if (!video.blob) return null
      const ext = video.blob.type.includes('mp4') ? 'mp4' : 'webm'
      return new File([video.blob], `${baseName}.${ext}`, { type: video.blob.type })
    }
    const blob = await picture()
    return blob ? new File([blob], `${baseName}.png`, { type: 'image/png' }) : null
  }
  const save = async () => {
    const f = await file()
    if (!f) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(f)
    a.download = f.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    toast(media === 'video' ? t('Đã lưu video') : t('Đã lưu ảnh'))
  }
  const canCopy = media === 'image' && typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
  const copyImage = async () => {
    const blob = await picture()
    if (!blob) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      toast(t('Đã sao chép ảnh, dán vào tin nhắn hoặc bài đăng'))
    } catch {
      toast(t('Không sao chép được'))
    }
  }
  const systemShare = async (f: File) => {
    try {
      await navigator.share({ files: [f], title: `${track.title} – ${artistNames(track)}`, text: link })
      return true
    } catch (e) {
      return (e as Error).name === 'AbortError'
    }
  }
  /** Phones: the system's share sheet straight away (Instagram, Zalo, Messenger…). Elsewhere: ours. */
  const share = async () => {
    if (touch() && typeof navigator.canShare === 'function') {
      const f = await file()
      if (f && navigator.canShare({ files: [f] }) && (await systemShare(f))) return
    }
    setSheet(true)
  }

  const makeVideo = async () => {
    if (!track.src || !canVideo) return
    const last = chosen[chosen.length - 1]
    const after = lines.find((l) => l.time !== undefined && l.time > last.time!)?.time
    const { from, to } = videoRange(chosen, after, track.duration ?? 0)
    const ctl = new AbortController()
    recording.current = ctl
    setVideo({ state: 'rec', k: 0 })
    try {
      const blob = await recordCard(input(), track.src, from, to, (k) => setVideo((v) => ({ ...v, k })), ctl.signal)
      setVideo({ state: 'done', k: 1, blob, url: URL.createObjectURL(blob) })
    } catch (e) {
      setVideo({ state: 'idle', k: 0 })
      if ((e as Error).name !== 'AbortError') toast(t('Không tạo được video, thử lại sau'))
    } finally {
      if (recording.current === ctl) recording.current = null
    }
  }

  const [W, H] = SIZES[format]
  const quote = chosen.map((l) => l.text).join(' / ')
  const empty = !chosen.length
  const busy = video.state === 'rec'

  const header = (cls: string) => (
    <div className={`items-center justify-between gap-3 ${cls}`}>
      <div className="min-w-0">
        <h2 className="text-xl leading-[1.25] font-extrabold tracking-[-0.01em]">{t('Thẻ lời bài hát')}</h2>
        <p className="truncate text-sm text-subdued">
          {track.title} • {artistNames(track)}
        </p>
      </div>
      <button
        aria-label={t('Đóng')}
        onClick={onClose}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-white/80 hover:bg-white/10 hover:text-white"
      >
        <X size={19} />
      </button>
    </div>
  )

  return createPortal(
    <div
      className="backdrop-in fixed inset-0 z-[70] flex items-stretch justify-center bg-black/75 backdrop-blur-md md:items-center md:p-6"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal
        aria-label={t('Thẻ lời bài hát')}
        onMouseDown={(e) => e.stopPropagation()}
        className="dialog-in relative flex h-[calc(100dvh/var(--zoom))] w-full flex-col overflow-hidden bg-[linear-gradient(180deg,#201f2a,#141319)] md:h-[min(800px,calc(100dvh/var(--zoom)-3rem))] md:max-w-[1100px] md:flex-row md:rounded-[30px] md:shadow-[0_40px_120px_-20px_rgba(0,0,0,0.9)] md:ring-1 md:ring-white/10"
      >
        {header('flex px-4 pt-[max(12px,env(safe-area-inset-top))] pb-2 md:hidden')}

        {/* ---- the card ---- */}
        <div className="relative min-h-0 flex-1 md:flex-[1.15] md:bg-black/25">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-60"
            style={{ background: `radial-gradient(60% 50% at 50% 45%, color-mix(in srgb, ${songColor} 40%, transparent), transparent)` }}
          />
          <div className="absolute inset-0 p-4 md:p-10">
            <div className="relative h-full w-full">
              {showVideo ? (
                <video
                  src={video.url}
                  autoPlay
                  loop
                  playsInline
                  controls
                  aria-label={t('Video thẻ lời')}
                  className="absolute inset-0 m-auto max-h-full max-w-full rounded-2xl shadow-[0_30px_80px_-16px_rgba(0,0,0,0.85)] ring-1 ring-white/10"
                />
              ) : (
                <canvas
                  ref={canvas}
                  width={W}
                  height={H}
                  aria-label={t('Xem trước thẻ')}
                  className={`absolute inset-0 m-auto max-h-full max-w-full rounded-2xl shadow-[0_30px_80px_-16px_rgba(0,0,0,0.85)] ring-1 ring-white/10 transition-opacity ${
                    empty ? 'opacity-30' : ''
                  }`}
                />
              )}
              {empty && (
                <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm font-semibold text-white/80">
                  {t('Chọn ít nhất một câu trong mục Lời')}
                </div>
              )}
              {busy && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-2xl bg-black/55 p-6 text-center backdrop-blur-sm">
                  <Loader2 size={30} className="animate-spin text-accent" />
                  <div className="font-bold">{t('Đang quay video có nhạc…')}</div>
                  <div className="h-1.5 w-48 overflow-hidden rounded-full bg-white/15">
                    <div className="bg-brand h-full rounded-full" style={{ width: `${Math.round(video.k * 100)}%` }} />
                  </div>
                  <button
                    onClick={() => recording.current?.abort()}
                    className="rounded-full px-4 py-1.5 text-sm font-semibold ring-1 ring-white/20 hover:bg-white/10"
                  >
                    {t('Hủy')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ---- choices ---- */}
        <div className="flex min-h-0 flex-col border-white/[0.07] md:flex-1 md:border-l">
          {header('hidden px-6 pt-6 pb-3 md:flex')}

          <div className="px-3 pt-2 md:px-6" role="tablist" aria-label={t('Tùy chỉnh thẻ')}>
            <div className="grid grid-cols-4 gap-1 rounded-2xl bg-white/[0.06] p-1">
              {(
                [
                  ['lines', t('Lời'), empty ? '' : `${chosen.length}`],
                  ['style', t('Kiểu'), ''],
                  ['color', t('Màu'), ''],
                  ['format', t('Khổ'), ''],
                ] as [Tab, string, string][]
              ).map(([id, name, n]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => setTab(id)}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-xl text-sm font-bold transition ${
                    tab === id ? 'bg-white text-black shadow' : 'text-white/70 hover:text-white'
                  }`}
                >
                  {name}
                  {n && (
                    <span className={`rounded-full px-1.5 text-[11px] ${tab === id ? 'bg-black/10' : 'bg-white/10'} tabular-nums`}>
                      {n}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          <div role="tabpanel" className="scroll-area h-[min(34dvh,290px)] overflow-y-auto px-3 py-3 md:h-auto md:flex-1 md:px-6">
            {tab === 'lines' && (
              <>
                <div className="mb-2 flex items-center justify-between px-1 text-xs text-subdued">
                  <span>{t('Chọn tối đa {0} câu', MAX_LINES)}</span>
                  {!empty && (
                    <button onClick={() => setPicked([])} className="font-semibold hover:text-white">
                      {t('Bỏ chọn')}
                    </button>
                  )}
                </div>
                <div className="space-y-1">
                  {lines.map((l) => {
                    const on = picked.includes(l.i)
                    return (
                      <button
                        key={l.i}
                        aria-pressed={on}
                        onClick={() => toggle(l.i)}
                        className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] leading-snug font-semibold transition ${
                          on ? 'bg-accent text-on-accent' : 'text-white/80 hover:bg-white/[0.07] hover:text-white'
                        }`}
                      >
                        {lyrics.synced && l.time !== undefined && (
                          <span className={`mt-0.5 w-9 shrink-0 text-xs tabular-nums ${on ? 'text-on-accent/70' : 'text-subdued'}`}>
                            {formatTime(l.time)}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">{l.text}</span>
                        {on && <Check size={16} className="mt-0.5 shrink-0" />}
                      </button>
                    )
                  })}
                </div>
              </>
            )}

            {tab === 'style' && (
              <div className="grid grid-cols-4 gap-2.5 md:grid-cols-2 md:gap-4">
                {STYLES.map((s) => (
                  <button
                    key={s.id}
                    role="radio"
                    aria-checked={style === s.id}
                    onClick={() => setStyle(s.id)}
                    className="group flex flex-col items-center gap-1.5"
                  >
                    <span
                      className={`relative flex w-full items-center justify-center overflow-hidden rounded-xl ring-2 transition ${
                        style === s.id ? 'ring-accent' : 'ring-white/10 group-hover:ring-white/30'
                      }`}
                      style={{ aspectRatio: `${W} / ${H}` }}
                    >
                      <canvas ref={(c) => void (thumbs.current[s.id] = c)} className="h-full w-full" />
                    </span>
                    <span className={`text-xs font-bold ${style === s.id ? 'text-white' : 'text-subdued'}`}>{t(s.name)}</span>
                  </button>
                ))}
              </div>
            )}

            {tab === 'color' && (
              <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label={t('Màu thẻ')}>
                {PALETTES.map((p) => {
                  const [a, b] = p.bg(songColor)
                  return (
                    <button
                      key={p.id}
                      role="radio"
                      aria-checked={paletteId === p.id}
                      onClick={() => setPalette(p.id)}
                      className="flex flex-col items-center gap-2 rounded-2xl py-2 transition hover:bg-white/[0.05]"
                    >
                      <span
                        className={`flex h-12 w-12 items-center justify-center rounded-full ring-2 transition md:h-14 md:w-14 ${
                          paletteId === p.id ? 'scale-105 ring-white' : 'ring-white/15'
                        }`}
                        style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}
                      >
                        {paletteId === p.id && <Check size={18} style={{ color: p.ink }} />}
                      </span>
                      <span className="text-center text-[11px] leading-tight font-semibold text-subdued">{t(p.name)}</span>
                    </button>
                  )
                })}
              </div>
            )}

            {tab === 'format' && (
              <div className="space-y-5">
                <Group title={t('Khổ ảnh')}>
                  <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('Khổ ảnh')}>
                    {FORMATS.map((f) => {
                      const [fw, fh] = SIZES[f.id]
                      return (
                        <button
                          key={f.id}
                          role="radio"
                          aria-checked={format === f.id}
                          onClick={() => setFormat(f.id)}
                          className={`flex flex-col items-center gap-2 rounded-2xl p-3 ring-1 transition ${
                            format === f.id ? 'bg-white/[0.1] ring-white/40' : 'ring-white/10 hover:bg-white/[0.05]'
                          }`}
                        >
                          <span className="flex h-12 items-center">
                            <span
                              className="block w-7 rounded-md border-2 border-current"
                              style={{ aspectRatio: `${fw} / ${fh}`, height: 'auto' }}
                            />
                          </span>
                          <span className="text-sm font-bold">{t(f.name)}</span>
                          <span className="text-[11px] text-subdued">{f.hint}</span>
                        </button>
                      )
                    })}
                  </div>
                </Group>
                <Group title={t('Loại')}>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('Loại')}>
                    <Choice on={media === 'image'} onClick={() => setMedia('image')} icon={<ImageIcon size={18} />} title={t('Ảnh')}>
                      {t('Đăng ở đâu cũng được')}
                    </Choice>
                    <Choice
                      on={media === 'video'}
                      disabled={!canVideo}
                      onClick={() => setMedia('video')}
                      icon={<Clapperboard size={18} />}
                      title={t('Video có nhạc')}
                    >
                      {canVideo ? t('Chữ sáng theo lời hát') : t('Cần lời có mốc thời gian')}
                    </Choice>
                  </div>
                </Group>
              </div>
            )}
          </div>

          {/* ---- actions ---- */}
          <div className="flex items-center gap-2 border-t border-white/[0.07] px-3 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] md:px-6 md:pb-6">
            {media === 'video' && video.state !== 'done' ? (
              <button
                onClick={() => void makeVideo()}
                disabled={empty || busy || !canVideo}
                className="bg-brand flex h-12 flex-1 items-center justify-center gap-2 rounded-full text-[15px] font-bold text-on-accent shadow-glow transition enabled:hover:brightness-110 disabled:opacity-50"
              >
                {busy ? <Loader2 size={18} className="animate-spin" /> : <Clapperboard size={18} />}
                {busy ? t('Đang quay…') : t('Tạo video có nhạc')}
              </button>
            ) : (
              <button
                onClick={() => void share()}
                disabled={empty}
                className="bg-brand flex h-12 flex-1 items-center justify-center gap-2 rounded-full text-[15px] font-bold text-on-accent shadow-glow transition enabled:hover:brightness-110 disabled:opacity-50"
              >
                <Share2 size={18} /> {t('Chia sẻ')}
              </button>
            )}
            <IconAction
              label={media === 'video' ? t('Tải video') : t('Tải ảnh')}
              disabled={empty || (media === 'video' && !video.blob)}
              onClick={() => void save()}
            >
              <Download size={19} />
            </IconAction>
            {canCopy && (
              <IconAction label={t('Sao chép ảnh')} disabled={empty} onClick={() => void copyImage()}>
                <Copy size={18} />
              </IconAction>
            )}
          </div>
        </div>

        {sheet && (
          <ShareSheet
            onClose={() => setSheet(false)}
            isVideo={media === 'video'}
            canSystem={typeof navigator.share === 'function'}
            canCopy={canCopy}
            onSystem={async () => {
              const f = await file()
              if (!f) return
              if (navigator.canShare?.({ files: [f] }) && (await systemShare(f))) return setSheet(false)
              toast(t('Trình duyệt này chưa chia sẻ được tệp, hãy tải về rồi đăng'))
            }}
            onSave={() => void save().then(() => setSheet(false))}
            onCopyImage={() => void copyImage().then(() => setSheet(false))}
            onCopyLink={() =>
              void copyText(link).then((ok) => {
                toast(ok ? t('Đã sao chép link tới đoạn này') : t('Không sao chép được'))
                setSheet(false)
              })
            }
            onSite={(site) => {
              const text = `“${quote}” – ${track.title}, ${artistNames(track)}`
              const e = encodeURIComponent
              if (site === 'facebook') openSite(`https://www.facebook.com/sharer/sharer.php?u=${e(link)}`)
              else if (site === 'x') openSite(`https://x.com/intent/post?text=${e(text)}&url=${e(link)}`)
              else openSite(`https://www.threads.net/intent/post?text=${e(`${text} ${link}`)}`)
            }}
          />
        )}
      </div>
    </div>,
    document.body,
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 px-1 text-xs font-bold tracking-[0.12em] text-subdued uppercase">{title}</div>
      {children}
    </div>
  )
}

function Choice({
  on,
  disabled,
  onClick,
  icon,
  title,
  children,
}: {
  on: boolean
  disabled?: boolean
  onClick: () => void
  icon: ReactNode
  title: string
  children: ReactNode
}) {
  return (
    <button
      role="radio"
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      className={`flex items-start gap-3 rounded-2xl p-3 text-left ring-1 transition disabled:opacity-45 ${
        on ? 'bg-white/[0.1] ring-white/40' : 'ring-white/10 enabled:hover:bg-white/[0.05]'
      }`}
    >
      <span className={`mt-0.5 ${on ? 'text-accent' : 'text-subdued'}`}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-bold">{title}</span>
        <span className="block text-xs text-subdued">{children}</span>
      </span>
    </button>
  )
}

function IconAction({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white transition enabled:hover:bg-white/[0.14] disabled:opacity-40"
    >
      {children}
    </button>
  )
}

/** Where to send the card: the device's apps, the big sites (a link to the line), or the file itself. */
function ShareSheet({
  onClose,
  isVideo,
  canSystem,
  canCopy,
  onSystem,
  onSave,
  onCopyImage,
  onCopyLink,
  onSite,
}: {
  onClose: () => void
  isVideo: boolean
  canSystem: boolean
  canCopy: boolean
  onSystem: () => void
  onSave: () => void
  onCopyImage: () => void
  onCopyLink: () => void
  onSite: (site: 'facebook' | 'x' | 'threads') => void
}) {
  const item = (label: string, onClick: () => void, face: ReactNode, bg: string) => (
    <button
      key={label}
      onClick={onClick}
      className="group flex flex-col items-center gap-2 rounded-2xl p-2 transition hover:bg-white/[0.05]"
    >
      <span className={`flex h-14 w-14 items-center justify-center rounded-full text-white transition group-hover:scale-105 ${bg}`}>
        {face}
      </span>
      <span className="text-center text-xs leading-tight font-semibold text-white/85">{label}</span>
    </button>
  )
  const mark = (s: string) => <span className="text-xl font-black">{s}</span>
  return (
    <div
      className="absolute inset-0 z-10 flex items-end justify-center bg-black/50 backdrop-blur-[2px] md:items-center"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-label={t('Chia sẻ thẻ')}
        onMouseDown={(e) => e.stopPropagation()}
        className="dialog-in w-full max-w-[520px] rounded-t-[28px] bg-[#25242f] p-5 pb-[max(20px,env(safe-area-inset-bottom))] ring-1 ring-white/10 md:rounded-[28px]"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg leading-[1.25] font-extrabold tracking-[-0.01em]">{t('Chia sẻ thẻ')}</h3>
          <button
            aria-label={t('Đóng')}
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full text-subdued hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {item(isVideo ? t('Tải video') : t('Tải ảnh'), onSave, <Download size={22} />, 'bg-brand !text-on-accent')}
          {canCopy && item(t('Sao chép ảnh'), onCopyImage, <Copy size={21} />, 'bg-white/[0.1]')}
          {item(t('Sao chép link'), onCopyLink, <Link2 size={22} />, 'bg-white/[0.1]')}
          {canSystem && item(t('Ứng dụng khác'), onSystem, <Share2 size={21} />, 'bg-white/[0.1]')}
          {item('Facebook', () => onSite('facebook'), mark('f'), 'bg-[#1877f2]')}
          {item('X', () => onSite('x'), mark('𝕏'), 'bg-black ring-1 ring-white/20')}
          {item('Threads', () => onSite('threads'), mark('@'), 'bg-black ring-1 ring-white/20')}
        </div>
        <p className="mt-4 rounded-2xl bg-white/[0.04] px-4 py-3 text-xs leading-relaxed text-subdued">
          {isVideo
            ? t(
                'Mẹo: tải video về rồi đăng Story Instagram, Facebook, TikTok hay gửi Zalo. Facebook, X và Threads nhận link tới đúng đoạn này.',
              )
            : t('Mẹo: tải ảnh về rồi đăng Story Instagram, Facebook hay gửi Zalo. Facebook, X và Threads nhận link tới đúng đoạn này.')}
        </p>
      </div>
    </div>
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
