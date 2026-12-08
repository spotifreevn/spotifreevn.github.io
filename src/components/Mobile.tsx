import {
  ChevronDown,
  Compass,
  House,
  Library,
  ListMusic,
  MicVocal,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import { useCoverColor } from '../lib/color'
import { usePlayer, usePlayingFrom, useProgress, useSleep } from '../store/player'
import { useDuration, useTrack } from '../store/tracks'
import { useUi } from '../store/ui'
import { ArtistLinks, artistNames } from './ArtistLinks'
import { LikeButton } from './Buttons'
import { ContextMenu } from './ContextMenu'
import { Cover } from './Cover'
import { sleepMenu, useSleepLabel } from './SleepTimer'
import { MixBadge, MixCover } from './MixTransition'
import { WaveProgress } from './WaveProgress'
import { t } from '../lib/i18n'

const TABS = ['/', '/search', '/library']

/**
 * Bottom tab bar on phones. In Kính lỏng it floats over the page, a drop of
 * glass slides to the tab you pick, and it tucks in while you scroll down.
 */
export function MobileNav() {
  const { pathname } = useLocation()
  const index = TABS.indexOf(pathname)
  const [prev, setPrev] = useState(index)
  const [flip, setFlip] = useState(false)
  const [tucked, setTucked] = useState(false)
  // A new tab restarts the drop's stretch (two identical animations, swapped).
  if (index !== prev) {
    setPrev(index)
    setFlip(!flip)
  }

  useEffect(() => {
    const main = document.getElementById('main')
    if (!main) return
    let last = main.scrollTop
    const onScroll = () => {
      const y = main.scrollTop
      if (Math.abs(y - last) < 6) return
      setTucked(y > last && y > 120)
      last = y
    }
    main.addEventListener('scroll', onScroll, { passive: true })
    return () => main.removeEventListener('scroll', onScroll)
  }, [])
  useEffect(() => setTucked(false), [pathname])

  return (
    <nav
      data-tucked={tucked || undefined}
      className="mobile-nav lens relative grid shrink-0 grid-cols-3 border-t border-white/[0.06] bg-canvas/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-2xl"
    >
      {index >= 0 && <span className={`tab-drop ${flip ? 'drop-a' : 'drop-b'}`} style={{ '--i': index } as CSSProperties} aria-hidden />}
      <Tab to="/" icon={<House size={22} />} label={t('Trang chủ')} />
      <Tab to="/search" icon={<Compass size={22} />} label={t('Khám phá')} />
      <Tab to="/library" icon={<Library size={22} />} label={t('Thư viện')} />
    </nav>
  )
}

function Tab({ to, icon, label }: { to: string; icon: ReactNode; label: string }) {
  return (
    <NavLink
      to={to}
      end
      className={({ isActive }) =>
        `relative flex flex-col items-center gap-1 pt-2.5 pb-2 text-[11px] font-semibold ${isActive ? 'text-white' : 'text-subdued'}`
      }
    >
      {({ isActive }) => (
        <>
          <span className={isActive ? 'text-accent' : ''}>{icon}</span>
          <span className="tab-label">{label}</span>
          {isActive && <span className="tab-dot bg-brand absolute bottom-0.5 h-1 w-1 rounded-full" />}
        </>
      )}
    </NavLink>
  )
}

/** Compact player above the tab bar; tap to open the full-screen player. */
export function MiniPlayer() {
  const currentId = usePlayer((s) => s.currentId)
  const track = useTrack(currentId)
  const isPlaying = useProgress((s) => s.isPlaying)
  const currentTime = useProgress((s) => s.currentTime)
  const liveDuration = useProgress((s) => s.duration)
  const cached = useDuration(currentId ?? '')
  const duration = liveDuration || cached || 0
  const color = useCoverColor(track?.cover)
  if (!track) return null

  return (
    <div className="shrink-0 px-2 pb-1">
      <div
        onClick={() => useUi.setState({ fullPlayerOpen: true })}
        data-bezel="16"
        className="dock lens relative flex items-center gap-3 overflow-hidden rounded-[22px] p-2 transition-colors duration-700"
        style={{
          backgroundImage: `linear-gradient(90deg, color-mix(in srgb, ${color} 60%, transparent), color-mix(in srgb, ${color} 25%, transparent))`,
        }}
      >
        <Cover spec={track.cover} eager className="h-11 w-11 rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{track.title}</div>
          <div className="truncate text-xs text-white/70">{artistNames(track)}</div>
        </div>
        <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-4 pr-1">
          <LikeButton trackId={track.id} size={22} />
          <button
            aria-label={isPlaying ? t('Tạm dừng') : t('Phát')}
            onClick={() => usePlayer.getState().toggle()}
            className="bg-brand flex h-10 w-10 items-center justify-center rounded-[14px] text-on-accent active:scale-95"
          >
            {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
          </button>
        </div>
        <div className="absolute right-4 bottom-0 left-4 h-0.5 rounded bg-white/15">
          <div className="bg-brand h-full rounded" style={{ width: `${duration ? (currentTime / duration) * 100 : 0}%` }} />
        </div>
      </div>
    </div>
  )
}

/** Full-screen "now playing" view on phones. */
export function FullPlayer() {
  const open = useUi((s) => s.fullPlayerOpen)
  const currentId = usePlayer((s) => s.currentId)
  const from = usePlayingFrom()
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)
  const track = useTrack(currentId)
  const isPlaying = useProgress((s) => s.isPlaying)
  const currentTime = useProgress((s) => s.currentTime)
  const liveDuration = useProgress((s) => s.duration)
  const cached = useDuration(currentId ?? '')
  const duration = liveDuration || cached || 0
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { toggle, next, prev, toggleShuffle, cycleRepeat, seek } = usePlayer.getState()

  const color = useCoverColor(track?.cover)
  const [sleepOpen, setSleepOpen] = useState<{ x: number; y: number } | null>(null)
  const sleepOn = useSleep((s) => s.at !== null || s.endOfSong)
  const sleepLabel = useSleepLabel()

  // Close when navigating away (e.g. tapping the artist name).
  useEffect(() => useUi.setState({ fullPlayerOpen: false }), [pathname])

  if (!open || !track) return null
  const close = () => useUi.setState({ fullPlayerOpen: false })

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col px-6 pt-[calc(env(safe-area-inset-top)+12px)] pb-[calc(env(safe-area-inset-bottom)+20px)]"
      style={{ background: `linear-gradient(to bottom, ${color}, var(--color-canvas) 85%)` }}
    >
      <div className="flex items-center justify-between">
        <button aria-label={t('Thu nhỏ')} onClick={close} className="-ml-2 p-2">
          <ChevronDown size={28} />
        </button>
        <div className="min-w-0 text-center">
          <div className="text-[11px] tracking-widest text-white/70 uppercase">{from.label}</div>
          <div className="truncate text-sm font-bold">{from.name}</div>
        </div>
        <div className="w-10" />
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 py-4">
        <div className="w-full max-w-[420px]">
          <MixCover track={track} className="aspect-square w-full rounded-xl shadow-[0_20px_60px_rgba(0,0,0,0.6)]" />
        </div>
        <MixBadge trackId={track.id} />
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="truncate text-2xl font-bold">{track.title}</div>
          <div className="truncate text-white/70">
            <ArtistLinks track={track} className="" />
          </div>
        </div>
        <LikeButton trackId={track.id} size={26} />
      </div>

      <WaveProgress seed={track.id} currentTime={currentTime} duration={duration} onSeek={seek} playing={isPlaying} className="mt-5" />

      <div className="mt-3 flex items-center justify-between">
        <button aria-label={t('Trộn bài')} onClick={toggleShuffle} className={shuffle ? 'text-accent' : 'text-white'}>
          <Shuffle size={24} />
        </button>
        <button aria-label={t('Trước')} onClick={prev}>
          <SkipBack size={34} fill="currentColor" />
        </button>
        <button
          aria-label={isPlaying ? t('Tạm dừng') : t('Phát')}
          onClick={toggle}
          className="bg-brand flex h-16 w-16 items-center justify-center rounded-full text-on-accent shadow-glow active:scale-95"
        >
          {isPlaying ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" className="ml-1" />}
        </button>
        <button aria-label={t('Tiếp')} onClick={() => next()}>
          <SkipForward size={34} fill="currentColor" />
        </button>
        <button aria-label={t('Lặp lại')} onClick={cycleRepeat} className={repeat !== 'off' ? 'text-accent' : 'text-white'}>
          {repeat === 'one' ? <Repeat1 size={24} /> : <Repeat size={24} />}
        </button>
      </div>

      <div className="mt-6 flex items-center justify-between">
        <button
          aria-label={track?.hasLyrics ? t('Lời bài hát') : t('Bài này chưa có lời')}
          title={track?.hasLyrics ? undefined : t('Bài này chưa có lời')}
          disabled={!track?.hasLyrics}
          onClick={() => useUi.setState({ lyricsOpen: true, fullPlayerOpen: false })}
          className="text-white/80 disabled:opacity-30"
        >
          <MicVocal size={22} />
        </button>
        <button
          aria-label={sleepLabel}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setSleepOpen({ x: r.left, y: r.top })
          }}
          className={sleepOn ? 'text-accent' : 'text-white/80'}
        >
          <Moon size={22} />
        </button>
        <button aria-label={t('Danh sách chờ')} onClick={() => navigate('/queue')} className="text-white/80">
          <ListMusic size={22} />
        </button>
      </div>
      {sleepOpen && (
        <ContextMenu x={sleepOpen.x} y={sleepOpen.y} title={sleepLabel} items={sleepMenu()} onClose={() => setSleepOpen(null)} />
      )}
    </div>
  )
}
