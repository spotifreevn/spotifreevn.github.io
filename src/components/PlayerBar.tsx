import {
  ListMusic,
  Maximize2,
  MicVocal,
  Moon,
  PanelRight,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useCoverColor } from '../lib/color'
import { canSetVolume } from '../lib/platform'
import { usePlayer, useProgress, useSleep } from '../store/player'
import { ContextMenu } from './ContextMenu'
import { sleepMenu, useSleepLabel } from './SleepTimer'
import { useDuration, useTrack } from '../store/tracks'
import { useUi } from '../store/ui'
import { ArtistLinks } from './ArtistLinks'
import { LikeButton } from './Buttons'
import { Cover } from './Cover'
import { RangeSlider } from './RangeSlider'
import { WaveProgress } from './WaveProgress'
import { enterFullscreen, miniPlayerSupported, openMiniPlayer } from './PlayerViews'
import { toast } from '../store/ui'
import { viError } from '../lib/errors'
import { t } from '../lib/i18n'

export function PlayerBar() {
  const currentId = usePlayer((s) => s.currentId)
  const track = useTrack(currentId)
  const color = useCoverColor(track?.cover)

  return (
    // The "dock": a floating, rounded player.
    <footer
      aria-label={t('Trình phát nhạc')}
      data-bezel="22"
      className="dock lens relative mx-auto grid h-[92px] w-full max-w-[1240px] shrink-0 grid-cols-[minmax(220px,1fr)_auto_minmax(220px,1fr)] items-center gap-6 rounded-[30px] pr-3 pl-2.5 transition-colors duration-700"
      style={{
        backgroundImage: track ? `linear-gradient(90deg, color-mix(in srgb, ${color} 30%, transparent), transparent 40%)` : undefined,
      }}
    >
      <div className="flex min-w-0 items-center gap-3">
        {!track && <span className="pl-3 text-sm text-subdued">{t('Chọn một bài hát để bắt đầu nghe')}</span>}
        {track && (
          <>
            <Cover spec={track.cover} eager className="h-[56px] w-[56px] rounded-[22px] shadow-[0_6px_20px_rgba(0,0,0,0.5)]" />
            <div className="min-w-0">
              <div className="truncate text-[15px] font-semibold text-white">
                {!track.local ? (
                  <Link to={`/track/${encodeURIComponent(track.id)}`} className="hover:underline">
                    {track.title}
                  </Link>
                ) : (
                  track.title
                )}
              </div>
              <div className="truncate text-xs text-subdued">
                <ArtistLinks track={track} />
              </div>
            </div>
            <div className="ml-2">
              <LikeButton trackId={track.id} />
            </div>
          </>
        )}
      </div>

      <Controls disabled={!track} trackId={currentId} />

      <RightControls />
    </footer>
  )
}

function Controls({ disabled, trackId }: { disabled: boolean; trackId: string | null }) {
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)
  const { toggle, next, prev, toggleShuffle, cycleRepeat, seek } = usePlayer.getState()
  const isPlaying = useProgress((s) => s.isPlaying)
  const currentTime = useProgress((s) => s.currentTime)
  const liveDuration = useProgress((s) => s.duration)
  const cached = useDuration(trackId ?? '')
  const duration = liveDuration || cached || 0

  return (
    <div className={`flex w-[min(600px,40vw)] flex-col items-center gap-1 ${disabled ? 'pointer-events-none opacity-40' : ''}`}>
      <div className="flex items-center gap-2">
        <IconButton label={shuffle ? t('Tắt trộn bài') : t('Bật trộn bài')} active={shuffle} onClick={toggleShuffle}>
          <Shuffle size={18} />
        </IconButton>
        <IconButton label={t('Trước')} onClick={prev}>
          <SkipBack size={20} fill="currentColor" />
        </IconButton>
        <button
          aria-label={isPlaying ? t('Tạm dừng') : t('Phát')}
          onClick={toggle}
          className="bg-brand mx-1 flex h-11 w-11 items-center justify-center rounded-2xl text-on-accent shadow-glow transition hover:scale-[1.06] hover:brightness-110 active:scale-95"
        >
          {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
        </button>
        <IconButton label={t('Tiếp')} onClick={() => next()}>
          <SkipForward size={20} fill="currentColor" />
        </IconButton>
        <IconButton
          label={repeat === 'off' ? t('Bật lặp lại') : repeat === 'all' ? t('Lặp lại một bài') : t('Tắt lặp lại')}
          active={repeat !== 'off'}
          onClick={cycleRepeat}
        >
          {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
        </IconButton>
      </div>
      <WaveProgress
        seed={trackId ?? ''}
        currentTime={currentTime}
        duration={duration}
        onSeek={seek}
        playing={isPlaying}
        className="w-full"
      />
    </div>
  )
}

function RightControls() {
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const { setVolume, toggleMute } = usePlayer.getState()
  const showNowPlaying = useUi((s) => s.showNowPlaying)
  const currentId = usePlayer((s) => s.currentId)
  const hasTrack = !!currentId
  const hasLyrics = !!useTrack(currentId)?.hasLyrics
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const onLyrics = useUi((s) => s.lyricsOpen)
  const v = muted ? 0 : volume
  const VolumeIcon = v === 0 ? VolumeX : v < 0.5 ? Volume1 : Volume2

  return (
    <div className="flex items-center justify-end gap-1 pr-1">
      <IconButton
        label={t('Chế độ xem Đang phát')}
        active={showNowPlaying}
        onClick={() => useUi.setState({ showNowPlaying: !showNowPlaying })}
        className="hidden xl:block"
      >
        <PanelRight size={18} />
      </IconButton>
      {/* No lyrics for the song playing: nothing to open (still closable when open). */}
      <IconButton
        label={hasLyrics || onLyrics ? t('Lời bài hát') : currentId ? t('Bài này chưa có lời') : t('Lời bài hát')}
        active={onLyrics}
        disabled={!hasLyrics && !onLyrics}
        onClick={() => useUi.setState({ lyricsOpen: !onLyrics })}
      >
        <MicVocal size={18} />
      </IconButton>
      <IconButton
        label={t('Danh sách chờ')}
        active={pathname === '/queue' && !onLyrics}
        onClick={() => (pathname === '/queue' ? navigate(-1) : navigate('/queue'))}
      >
        <ListMusic size={18} />
      </IconButton>
      {canSetVolume && (
        <>
          <IconButton label={muted ? t('Bật tiếng') : t('Tắt tiếng')} onClick={toggleMute}>
            <VolumeIcon size={18} />
          </IconButton>
          <RangeSlider label={t('Âm lượng')} value={v} max={1} step={0.01} onInput={setVolume} className="mr-1 w-24" />
        </>
      )}
      <SleepButton />
      {miniPlayerSupported && (
        <IconButton
          label={t('Mở Trình phát thu nhỏ')}
          disabled={!hasTrack}
          onClick={() => openMiniPlayer().catch((e: Error) => toast(t('Không mở được trình phát thu nhỏ: {0}', viError(e))))}
        >
          <PictureInPicture2 size={18} />
        </IconButton>
      )}
      <IconButton label={t('Mở chế độ Toàn màn hình')} disabled={!hasTrack} onClick={enterFullscreen}>
        <Maximize2 size={18} />
      </IconButton>
    </div>
  )
}

/** Hẹn giờ tắt nhạc: a moon, lit while a timer is set (minutes left on hover). */
function SleepButton() {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const on = useSleep((s) => s.at !== null || s.endOfSong)
  const label = useSleepLabel()
  return (
    <>
      <IconButton
        label={label}
        active={on}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setMenu({ x: r.left, y: r.top - 8 })
        }}
      >
        <Moon size={17} />
      </IconButton>
      {menu && <ContextMenu x={menu.x} y={menu.y} title={t('Hẹn giờ tắt nhạc')} items={sleepMenu()} onClose={() => setMenu(null)} />}
    </>
  )
}

function IconButton({
  label,
  onClick,
  active,
  disabled,
  children,
  className = '',
}: {
  label: string
  onClick: (e: MouseEvent<HTMLButtonElement>) => void
  active?: boolean
  disabled?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`relative flex h-9 w-9 items-center justify-center rounded-full transition enabled:hover:bg-white/[0.08] disabled:opacity-30 ${active ? 'text-accent' : 'text-white/75 enabled:hover:text-white'} ${className}`}
    >
      {children}
      {active && <span className="absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-accent" aria-hidden />}
    </button>
  )
}
