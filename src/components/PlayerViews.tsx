import { Minimize2, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from 'lucide-react'
import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { useCoverColor } from '../lib/color'
import { usePlayer, useProgress } from '../store/player'
import { isElectron } from '../lib/platform'
import { useDuration, useTrack } from '../store/tracks'
import { toast, useUi } from '../store/ui'
import { ArtistLinks, artistNames } from './ArtistLinks'
import { LikeButton } from './Buttons'
import { Cover } from './Cover'
import { AdNotice } from './PlayerBar'
import { WaveProgress } from './WaveProgress'
import { MixBadge, MixCover, useMixInto } from './MixTransition'
import { VideoSlot } from './Video'

/** Current track, progress and the actions used by both views. */
function useNowPlaying() {
  const currentId = usePlayer((s) => s.currentId)
  const track = useTrack(currentId)
  const isPlaying = useProgress((s) => s.isPlaying)
  const currentTime = useProgress((s) => s.currentTime)
  const liveDuration = useProgress((s) => s.duration)
  const source = useProgress((s) => s.source)
  const waiting = useProgress((s) => s.waitingForYouTube)
  const cached = useDuration(currentId ?? '')
  return { track, isPlaying, currentTime, duration: liveDuration || cached || 0, source, waiting }
}

// ---------- Full screen ----------

export function enterFullscreen() {
  useUi.setState({ fullscreen: true })
  // The whole page goes full screen (not just the view), so the YouTube player stays visible on top.
  document.documentElement.requestFullscreen?.().catch(() => {})
}

function exitFullscreen() {
  useUi.setState({ fullscreen: false })
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
}

/** Spotify-style full-screen view: big artwork, title and controls. */
export function FullscreenView() {
  const open = useUi((s) => s.fullscreen)
  const { track, isPlaying, currentTime, duration, source, waiting } = useNowPlaying()
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)
  const { toggle, next, prev, toggleShuffle, cycleRepeat, seek } = usePlayer.getState()
  const color = useCoverColor(track?.cover)
  const mixing = !!useMixInto(track?.id)

  // Leaving browser full screen (Esc, F11) closes the view too.
  useEffect(() => {
    const onChange = () => !document.fullscreenElement && useUi.setState({ fullscreen: false })
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && exitFullscreen()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  if (!open || !track) return null
  const showVideo = !!track.youtubeId && source === 'youtube'

  return (
    <div
      className="grain fixed inset-0 z-[60] flex flex-col p-8 md:p-12"
      style={{ background: `linear-gradient(160deg, ${color}, #0a0a0a 75%)` }}
    >
      {track.cover.image && (
        <img
          src={track.cover.image}
          alt=""
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 h-full w-full scale-110 object-cover opacity-25 blur-3xl"
        />
      )}
      <div className="flex justify-end">
        <button
          aria-label="Thoát chế độ toàn màn hình"
          title="Thoát chế độ toàn màn hình"
          onClick={exitFullscreen}
          className="glass-btn rounded-full bg-black/40 p-3 text-white/80 transition hover:scale-105 hover:text-white"
        >
          <Minimize2 size={22} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 items-end gap-10 pb-10">
        <MixCover
          track={track}
          className="aspect-square h-auto w-[min(42vh,36vw)] shrink-0 rounded-xl shadow-[0_24px_80px_rgba(0,0,0,0.6)]"
        />
        <div className="min-w-0 flex-1 pb-2">
          {mixing ? (
            <MixBadge trackId={track.id} className="text-sm" />
          ) : (
            <div className="text-sm font-bold tracking-widest text-white/70 uppercase">Đang phát</div>
          )}
          <h1 className="mt-3 line-clamp-2 text-5xl leading-[1.25] font-extrabold tracking-[-0.01em] text-balance xl:text-7xl">
            {track.title}
          </h1>
          <div className="mt-3 text-2xl text-white/80">
            <ArtistLinks track={track} className="hover:text-white hover:underline" />
          </div>
          {waiting && <AdNotice className="mt-3 text-sm" />}
        </div>
        {showVideo && (
          // YouTube requires its player to stay visible, so it comes along, small.
          <VideoSlot z={65} className="h-[200px] w-[200px] shrink-0 rounded-lg" />
        )}
      </div>

      <div>
        <WaveProgress seed={track.id} currentTime={currentTime} duration={duration} onSeek={seek} playing={isPlaying} />
        <div className="mt-4 flex items-center justify-center gap-10">
          <button aria-label="Trộn bài" onClick={toggleShuffle} className={shuffle ? 'text-accent' : 'text-white/80 hover:text-white'}>
            <Shuffle size={26} />
          </button>
          <button aria-label="Trước" onClick={prev} className="text-white/90 hover:text-white">
            <SkipBack size={34} fill="currentColor" />
          </button>
          <button
            aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
            onClick={toggle}
            className="flex h-20 w-20 items-center justify-center rounded-full bg-white text-black transition hover:scale-105"
          >
            {isPlaying ? <Pause size={34} fill="currentColor" /> : <Play size={34} fill="currentColor" className="ml-1" />}
          </button>
          <button aria-label="Tiếp" onClick={() => next()} className="text-white/90 hover:text-white">
            <SkipForward size={34} fill="currentColor" />
          </button>
          <button
            aria-label="Lặp lại"
            onClick={cycleRepeat}
            className={repeat !== 'off' ? 'text-accent' : 'text-white/80 hover:text-white'}
          >
            {repeat === 'one' ? <Repeat1 size={26} /> : <Repeat size={26} />}
          </button>
        </div>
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
  if (!api) return toast('Trình duyệt này chưa hỗ trợ trình phát thu nhỏ (cần Chrome hoặc Edge mới)')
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
  const { track, isPlaying, currentTime, duration, waiting } = useNowPlaying()
  const { toggle, next, prev, seek } = usePlayer.getState()
  const color = useCoverColor(track?.cover)
  if (!track) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-subdued">Chọn một bài hát trong Spotifree</div>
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
          {waiting ? <AdNotice /> : <div className="truncate text-sm text-white/70">{artistNames(track)}</div>}
        </div>
        <LikeButton trackId={track.id} size={20} />
      </div>
      <div>
        <WaveProgress seed={track.id} currentTime={currentTime} duration={duration} onSeek={seek} playing={isPlaying} />
      </div>
      <div className="flex items-center justify-center gap-6">
        <button aria-label="Trước" onClick={prev}>
          <SkipBack size={22} fill="currentColor" />
        </button>
        <button
          aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
          onClick={toggle}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black"
        >
          {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
        </button>
        <button aria-label="Tiếp" onClick={() => next()}>
          <SkipForward size={22} fill="currentColor" />
        </button>
      </div>
    </div>
  )
}
