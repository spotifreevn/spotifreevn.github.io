import { MicVocal, Minimize2, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from 'lucide-react'
import { useEffect, useRef, useState, type AnimationEvent, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { useCoverColor } from '../lib/color'
import { usePlayer, useProgress, useUpNext } from '../store/player'
import { isElectron } from '../lib/platform'
import { useDuration, useTrack } from '../store/tracks'
import { toast, useUi } from '../store/ui'
import { ArtistLinks, artistNames } from './ArtistLinks'
import { LikeButton } from './Buttons'
import { Cover } from './Cover'
import { WaveProgress } from './WaveProgress'
import { MixBadge, MixCover, useMixInto } from './MixTransition'
import { SyncedLyrics, useLyrics } from './LyricsView'
import type { Track } from '../types'
import { t } from '../lib/i18n'

/** Current track, progress and the actions used by both views. */
function useNowPlaying() {
  const currentId = usePlayer((s) => s.currentId)
  const track = useTrack(currentId)
  const isPlaying = useProgress((s) => s.isPlaying)
  const currentTime = useProgress((s) => s.currentTime)
  const liveDuration = useProgress((s) => s.duration)
  const cached = useDuration(currentId ?? '')
  return { track, isPlaying, currentTime, duration: liveDuration || cached || 0 }
}

// ---------- Full screen ----------

export function enterFullscreen() {
  // The browser goes full screen a moment later, behind the view (see FullscreenView).
  useUi.setState({ fullscreen: true })
}

/** Close the view; the browser leaves full screen first, behind it (see FullscreenView). */
function exitFullscreen() {
  useUi.setState({ fullscreen: false })
}

const reducedMotion = () => document.documentElement.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Going in or out of browser full screen makes the browser redraw the whole page at the new
 * size, which takes a moment: resolves once the window has stopped resizing (or right away
 * when there is nothing to wait for).
 */
function whenResized(change: () => Promise<void> | undefined, cancelled: () => boolean) {
  return new Promise<void>((done) => {
    let quiet: ReturnType<typeof setTimeout> | undefined
    const finish = () => {
      clearTimeout(quiet)
      clearTimeout(cap)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('fullscreenchange', onResize)
      if (!cancelled()) done()
    }
    const onResize = () => {
      clearTimeout(quiet)
      quiet = setTimeout(finish, 160)
    }
    const cap = setTimeout(finish, 900)
    window.addEventListener('resize', onResize)
    document.addEventListener('fullscreenchange', onResize)
    const req = change()
    // Nothing asked of the browser (already there, or it left by itself on Esc): still let it settle.
    if (req) req.catch(finish)
    else onResize()
  })
}

const LYRICS_KEY = 'spotifree-fs-lyrics'

/**
 * The song as a record: the artwork is the sleeve, the disc (with the artwork as its label) slides out
 * and turns while the song plays, and stops where it is on pause. `size`: the sleeve's width (CSS).
 */
function Record({ track, playing, size }: { track: Track; playing: boolean; size: string }) {
  return (
    <div className="fs-record relative shrink-0" data-playing={playing || undefined} style={{ '--s': size } as CSSProperties}>
      <div className="fs-disc" aria-hidden>
        <div className="fs-disc-spin">
          <Cover spec={track.cover} round eager className="h-[36%] w-[36%]" />
        </div>
      </div>
      <MixCover
        track={track}
        className="relative z-10 aspect-square h-auto w-[var(--s)] shrink-0 rounded-xl shadow-[0_24px_80px_rgba(0,0,0,0.6)]"
      />
    </div>
  )
}

/** Full-screen view: the record, title, the lyrics (when the song has them) and controls. */
export function FullscreenView() {
  const open = useUi((s) => s.fullscreen)
  const { track, isPlaying, currentTime, duration } = useNowPlaying()
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)
  const { toggle, next, prev, toggleShuffle, cycleRepeat, seek } = usePlayer.getState()
  const color = useCoverColor(track?.cover)
  const mixing = !!useMixInto(track?.id)
  const [lyricsOn, setLyricsOn] = useState(() => localStorage.getItem(LYRICS_KEY) !== '0')
  const showLyrics = lyricsOn && !!track?.hasLyrics
  const lyrics = useLyrics(showLyrics ? track : undefined)
  const scroller = useRef<HTMLDivElement>(null)
  const toggleLyrics = () => {
    localStorage.setItem(LYRICS_KEY, lyricsOn ? '0' : '1')
    setLyricsOn(!lyricsOn)
  }

  /*
   * Smooth opening. The browser redraws the whole page when it goes full screen, so nothing
   * moves while it does:
   *   veil  the view's background fades in over the app (still windowed);
   *   wait  the browser goes full screen behind that still background;
   *   in    once the window has settled, artwork, title and controls rise one after the other.
   * Closing is the same backwards: leave (back to a window, behind the still view), then out.
   */
  type Phase = 'veil' | 'wait' | 'in' | 'leave' | 'out'
  const [shown, setShown] = useState(open)
  const [phase, setPhase] = useState<Phase>('veil')
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setShown(true)
      setPhase(reducedMotion() ? 'wait' : 'veil')
    } else if (phase !== 'veil') setPhase('leave')
    else setShown(false)
  }

  // wait: full screen, then the rise once the browser has settled and the artwork is decoded.
  useEffect(() => {
    if (phase !== 'wait') return
    let cancelled = false
    const art = document.querySelector<HTMLImageElement>('.fs-view img')
    const decoded = art ? art.decode().catch(() => {}) : Promise.resolve()
    document.documentElement.dataset.fs = ''
    const enter = () => (document.fullscreenElement ? undefined : document.documentElement.requestFullscreen?.())
    void whenResized(enter, () => cancelled)
      .then(() => Promise.race([decoded, new Promise((r) => setTimeout(r, 300))]))
      .then(() => !cancelled && requestAnimationFrame(() => !cancelled && setPhase('in')))
    return () => {
      cancelled = true
    }
  }, [phase])

  // leave: back to a window behind the still view, then glide out.
  useEffect(() => {
    if (phase !== 'leave') return
    let cancelled = false
    delete document.documentElement.dataset.fs
    const leave = () => (document.fullscreenElement ? document.exitFullscreen() : undefined)
    void whenResized(leave, () => cancelled).then(() => {
      if (cancelled) return
      if (reducedMotion()) setShown(false)
      else requestAnimationFrame(() => !cancelled && setPhase('out'))
    })
    return () => {
      cancelled = true
    }
  }, [phase])

  useEffect(() => () => void delete document.documentElement.dataset.fs, [])

  const onAnimationEnd = (e: AnimationEvent) => {
    if (e.target !== e.currentTarget) return
    if (phase === 'veil') setPhase('wait')
    if (phase === 'out') setShown(false)
  }

  // Leaving browser full screen (Esc, F11) closes the view too.
  useEffect(() => {
    const onChange = () => !document.fullscreenElement && useUi.getState().fullscreen && useUi.setState({ fullscreen: false })
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && exitFullscreen()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  if (!shown || !track) return null
  const rise = (ms: number) => ({ className: 'fs-rise', style: { '--d': `${ms}ms` } as CSSProperties })

  return (
    <div
      data-phase={phase}
      onAnimationEnd={onAnimationEnd}
      className="fs-view grain fixed inset-0 z-[60] flex flex-col p-8 md:p-12"
      style={{ background: `linear-gradient(160deg, ${color}, #0a0a0a 75%)` }}
    >
      {track.cover.image && (
        // A small copy of the artwork, blurred, then scaled up: the same soft glow for a fraction of the work.
        <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden>
          <img src={track.cover.image} alt="" className="fs-bg" />
        </div>
      )}
      <div className="fs-rise flex justify-end gap-3" style={rise(0).style}>
        <button
          aria-label={!track.hasLyrics ? t('Bài này chưa có lời') : lyricsOn ? t('Ẩn lời bài hát') : t('Hiện lời bài hát')}
          title={!track.hasLyrics ? t('Bài này chưa có lời') : lyricsOn ? t('Ẩn lời bài hát') : t('Hiện lời bài hát')}
          aria-pressed={showLyrics}
          disabled={!track.hasLyrics}
          onClick={toggleLyrics}
          className={`glass-btn rounded-full bg-black/40 p-3 transition enabled:hover:scale-105 disabled:opacity-30 ${showLyrics ? 'text-accent' : 'text-white/80 enabled:hover:text-white'}`}
        >
          <MicVocal size={22} />
        </button>
        <button
          aria-label={t('Thoát chế độ toàn màn hình')}
          title={t('Thoát chế độ toàn màn hình')}
          onClick={exitFullscreen}
          className="glass-btn rounded-full bg-black/40 p-3 text-white/80 transition hover:scale-105 hover:text-white"
        >
          <Minimize2 size={22} />
        </button>
      </div>

      {showLyrics ? (
        <div className="flex min-h-0 flex-1 gap-12 pb-8">
          <div className="flex w-[38%] min-w-0 shrink-0 flex-col justify-center gap-8">
            <div className="fs-rise" style={rise(60).style}>
              <Record track={track} playing={isPlaying} size="min(34vh, 22vw)" />
            </div>
            <div className={`min-w-0 ${rise(140).className}`} style={rise(140).style}>
              {mixing ? (
                <MixBadge trackId={track.id} className="text-sm" />
              ) : (
                <div className="text-sm font-bold tracking-widest text-white/70 uppercase">{t('Đang phát')}</div>
              )}
              <h1 className="mt-2 line-clamp-2 text-4xl leading-[1.25] font-extrabold tracking-[-0.01em] text-balance xl:text-5xl">
                {track.title}
              </h1>
              <div className="mt-2 text-xl text-white/80">
                <ArtistLinks track={track} className="hover:text-white hover:underline" />
              </div>
            </div>
          </div>
          <div
            ref={scroller}
            className={`fs-lyrics lyr-drum relative min-h-0 min-w-0 flex-1 overflow-y-auto ${rise(180).className}`}
            style={rise(180).style}
            aria-label={t('Lời bài hát')}
          >
            <div className="py-[28vh]">
              {!lyrics ? (
                <p className="text-2xl font-bold text-white/50">{t('Đang tải lời bài hát…')}</p>
              ) : lyrics.error ? (
                <p className="text-2xl font-bold text-white/50">{t('Không tải được lời bài hát. Kiểm tra kết nối mạng.')}</p>
              ) : !lyrics.lyrics?.lines.length ? (
                <p className="text-2xl font-bold text-white/50">{t('Bài hát này chưa có lời. Lời bài hát sẽ được cập nhật sau…')}</p>
              ) : lyrics.lyrics.synced ? (
                <SyncedLyrics lyrics={lyrics.lyrics} big scroller={scroller} />
              ) : (
                <div className="space-y-2 text-3xl leading-[1.35] font-bold tracking-[-0.01em] text-white/90">
                  {lyrics.lyrics.lines.map((l, i) => (l.text ? <p key={i}>{l.text}</p> : <div key={i} className="h-6" aria-hidden />))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 items-end gap-10 pb-10">
          <div className="fs-rise shrink-0" style={rise(60).style}>
            <Record track={track} playing={isPlaying} size="min(42vh, 32vw)" />
          </div>
          <div className={`min-w-0 flex-1 pb-2 ${rise(140).className}`} style={rise(140).style}>
            {mixing ? (
              <MixBadge trackId={track.id} className="text-sm" />
            ) : (
              <div className="text-sm font-bold tracking-widest text-white/70 uppercase">{t('Đang phát')}</div>
            )}
            <h1 className="mt-3 line-clamp-2 text-5xl leading-[1.25] font-extrabold tracking-[-0.01em] text-balance xl:text-7xl">
              {track.title}
            </h1>
            <div className="mt-3 text-2xl text-white/80">
              <ArtistLinks track={track} className="hover:text-white hover:underline" />
            </div>
          </div>
        </div>
      )}

      <div {...rise(220)}>
        <WaveProgress seed={track.id} currentTime={currentTime} duration={duration} onSeek={seek} playing={isPlaying} />
        {/* Controls in the middle; what plays next on the right, on wide screens. */}
        <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-6">
          <div />
          <div className="flex items-center justify-center gap-10">
            <button
              aria-label={t('Trộn bài')}
              onClick={toggleShuffle}
              className={shuffle ? 'text-accent' : 'text-white/80 hover:text-white'}
            >
              <Shuffle size={26} />
            </button>
            <button aria-label={t('Trước')} onClick={prev} className="text-white/90 hover:text-white">
              <SkipBack size={34} fill="currentColor" />
            </button>
            <button
              aria-label={isPlaying ? t('Tạm dừng') : t('Phát')}
              onClick={toggle}
              className="flex h-20 w-20 items-center justify-center rounded-full bg-white text-black transition hover:scale-105"
            >
              {isPlaying ? <Pause size={34} fill="currentColor" /> : <Play size={34} fill="currentColor" className="ml-1" />}
            </button>
            <button aria-label={t('Tiếp')} onClick={() => next()} className="text-white/90 hover:text-white">
              <SkipForward size={34} fill="currentColor" />
            </button>
            <button
              aria-label={t('Lặp lại')}
              onClick={cycleRepeat}
              className={repeat !== 'off' ? 'text-accent' : 'text-white/80 hover:text-white'}
            >
              {repeat === 'one' ? <Repeat1 size={26} /> : <Repeat size={26} />}
            </button>
          </div>
          <UpNextCard />
        </div>
      </div>
    </div>
  )
}

/** "Tiếp theo" in the full-screen view: the song after this one, so the next track never comes as a surprise. */
function UpNextCard() {
  const next = useTrack(useUpNext())
  if (!next) return <div />
  return (
    <div className="glass-soft hidden max-w-[300px] min-w-0 items-center gap-3 justify-self-end rounded-2xl bg-black/25 p-2 pr-4 lg:flex">
      <Cover spec={next.cover} className="h-11 w-11 shrink-0 rounded-lg" />
      <div className="min-w-0 text-left">
        <div className="text-[11px] font-bold tracking-[0.14em] text-white/55 uppercase">{t('Tiếp theo')}</div>
        <div className="truncate text-sm font-semibold">{next.title}</div>
        <div className="truncate text-xs text-white/60">{artistNames(next)}</div>
      </div>
    </div>
  )
}

// ---------- Mini player (Document Picture-in-Picture) ----------

interface DocumentPiP {
  requestWindow(opts: { width: number; height: number }): Promise<Window>
  window: Window | null
}
const pipApi = () => (window as unknown as { documentPictureInPicture?: DocumentPiP }).documentPictureInPicture

/**
 * The browser can open an always-on-top mini player window (Chrome / Edge 116+).
 * Not in the Windows app: Electron closes the window right after opening it.
 */
export const miniPlayerSupported = !!pipApi() && !isElectron

/**
 * The app's styles, copied into the mini player window. The rules themselves are
 * copied, not the stylesheet links: after a new version goes online, the old
 * stylesheet files are gone, and a page opened before that would give the window
 * a link to nothing (an unstyled window). Relative urls (fonts) are made absolute.
 * The theme, text size and contrast settings come along too.
 */
function copyStyles(target: Document) {
  for (const sheet of [...document.styleSheets]) {
    try {
      const base = sheet.href ?? document.baseURI
      const css = [...sheet.cssRules]
        .map((r) => r.cssText)
        .join('\n')
        .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, _q, url: string) =>
          /^(data:|blob:|https?:|#)/.test(url) ? m : `url("${new URL(url, base).href}")`,
        )
      const style = target.createElement('style')
      style.textContent = css
      target.head.appendChild(style)
    } catch {
      // A stylesheet from another site can't be read: link it instead.
      if (!sheet.href) continue
      const link = target.createElement('link')
      link.rel = 'stylesheet'
      link.href = sheet.href
      target.head.appendChild(link)
    }
  }
  for (const { name, value } of [...document.documentElement.attributes]) {
    if (name.startsWith('data-') || name === 'style' || name === 'lang') target.documentElement.setAttribute(name, value)
  }
}

export async function openMiniPlayer() {
  const api = pipApi()
  if (!api) return toast(t('Trình duyệt này chưa hỗ trợ trình phát thu nhỏ (cần Chrome hoặc Edge mới)'))
  if (api.window) return api.window.focus()
  const pip = await api.requestWindow({ width: 320, height: 420 })

  copyStyles(pip.document)
  pip.document.title = 'Spotifree'
  pip.document.body.className = 'm-0 h-full bg-black text-white'
  pip.document.documentElement.className = 'h-full'
  const host = pip.document.createElement('div')
  host.className = 'h-full'
  pip.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(<MiniPlayerWindow />)
  pip.addEventListener('pagehide', () => root.unmount())
}

function MiniPlayerWindow() {
  const { track, isPlaying, currentTime, duration } = useNowPlaying()
  const { toggle, next, prev, seek } = usePlayer.getState()
  const color = useCoverColor(track?.cover)
  if (!track) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-subdued">
        {t('Chọn một bài hát trong Spotifree')}
      </div>
    )
  }
  return (
    <div
      className="flex h-full flex-col gap-3 p-4 font-sans"
      style={{ background: `linear-gradient(to bottom, color-mix(in srgb, ${color} 70%, var(--color-canvas)), var(--color-canvas))` }}
    >
      <Cover spec={track.cover} eager className="mx-auto aspect-square min-h-0 w-full max-w-[260px] flex-1 rounded-lg shadow-xl" />
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-bold">{track.title}</div>
          <div className="truncate text-sm text-white/70">{artistNames(track)}</div>
        </div>
        <LikeButton trackId={track.id} size={20} />
      </div>
      <div>
        <WaveProgress seed={track.id} currentTime={currentTime} duration={duration} onSeek={seek} playing={isPlaying} />
      </div>
      <div className="flex items-center justify-center gap-6">
        <button aria-label={t('Trước')} onClick={prev}>
          <SkipBack size={22} fill="currentColor" />
        </button>
        <button
          aria-label={isPlaying ? t('Tạm dừng') : t('Phát')}
          onClick={toggle}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black"
        >
          {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
        </button>
        <button aria-label={t('Tiếp')} onClick={() => next()}>
          <SkipForward size={22} fill="currentColor" />
        </button>
      </div>
    </div>
  )
}
