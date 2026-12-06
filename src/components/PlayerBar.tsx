import {
  ListMusic,
  Maximize2,
  MicVocal,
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
import { useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useCoverColor } from '../lib/color'
import { formatTime } from '../lib/format'
import { canSetVolume } from '../lib/platform'
import { usePlayer, useProgress } from '../store/player'
import { useDuration, useTrack } from '../store/tracks'
import { useUi } from '../store/ui'
import { ArtistLinks } from './ArtistLinks'
import { LikeButton } from './Buttons'
import { Cover } from './Cover'
import { RangeSlider } from './RangeSlider'
import { WaveProgress } from './WaveProgress'
import { enterFullscreen, miniPlayerSupported, openMiniPlayer } from './PlayerViews'
import { yt } from '../lib/youtube'
import { toast } from '../store/ui'

export function PlayerBar() {
  const currentId = usePlayer((s) => s.currentId)
  const track = useTrack(currentId)
  const color = useCoverColor(track?.cover)
  const waiting = useProgress((s) => s.waitingForYouTube)

  return (
    // The "dock": a floating, rounded player.
    <footer
      aria-label="Trình phát nhạc"
      className="dock relative mx-auto grid h-[92px] w-full max-w-[1240px] shrink-0 grid-cols-[minmax(220px,1fr)_auto_minmax(220px,1fr)] items-center gap-6 rounded-[30px] pr-3 pl-2.5 transition-colors duration-700"
      style={{
        backgroundImage: track ? `linear-gradient(90deg, color-mix(in srgb, ${color} 30%, transparent), transparent 40%)` : undefined,
      }}
    >
      <div className="flex min-w-0 items-center gap-3">
        {!track && <span className="pl-3 text-sm text-subdued">Chọn một bài hát để bắt đầu nghe</span>}
        {track && (
          <>
            <Cover spec={track.cover} eager className="h-[56px] w-[56px] rounded-[22px] shadow-[0_6px_20px_rgba(0,0,0,0.5)]" />
            <div className="min-w-0">
              <div className="truncate text-[15px] font-semibold text-white">
                {track.albumId ? (
                  <Link to={`/album/${track.albumId}`} className="hover:underline">
                    {track.title}
                  </Link>
                ) : (
                  track.title
                )}
              </div>
              {waiting ? (
                <AdNotice />
              ) : (
                <div className="truncate text-xs text-subdued">
                  <ArtistLinks track={track} />
                </div>
              )}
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
  const [previewTime, setPreviewTime] = useState<number | null>(null)

  return (
    <div className={`flex w-[min(600px,40vw)] flex-col items-center gap-1 ${disabled ? 'pointer-events-none opacity-40' : ''}`}>
      <div className="flex items-center gap-2">
        <IconButton label={shuffle ? 'Tắt trộn bài' : 'Bật trộn bài'} active={shuffle} onClick={toggleShuffle}>
          <Shuffle size={18} />
        </IconButton>
        <IconButton label="Trước" onClick={prev}>
          <SkipBack size={20} fill="currentColor" />
        </IconButton>
        <button
          aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
          onClick={toggle}
          className="bg-brand mx-1 flex h-11 w-11 items-center justify-center rounded-2xl text-on-accent shadow-glow transition hover:scale-[1.06] hover:brightness-110 active:scale-95"
        >
          {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
        </button>
        <IconButton label="Tiếp" onClick={() => next()}>
          <SkipForward size={20} fill="currentColor" />
        </IconButton>
        <IconButton
          label={repeat === 'off' ? 'Bật lặp lại' : repeat === 'all' ? 'Lặp lại một bài' : 'Tắt lặp lại'}
          active={repeat !== 'off'}
          onClick={cycleRepeat}
        >
          {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
        </IconButton>
      </div>
      {/* Song progress: times on both ends, and a dot that always shows where the song is. */}
      <div className="flex w-full items-center gap-3">
        {/* Elapsed time; while pointing at the wave, the time a click would jump to (in the accent colour). */}
        <span className={`w-10 text-right text-xs font-semibold tabular-nums ${previewTime !== null ? 'text-accent' : 'text-white/85'}`}>
          {formatTime(previewTime ?? currentTime)}
        </span>
        <WaveProgress
          seed={trackId ?? ''}
          currentTime={currentTime}
          duration={duration}
          onSeek={seek}
          onPreview={setPreviewTime}
          playing={isPlaying}
        />
        <span className="w-10 text-xs text-subdued tabular-nums">{formatTime(duration || undefined)}</span>
      </div>
    </div>
  )
}

function RightControls() {
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const { setVolume, toggleMute } = usePlayer.getState()
  const showNowPlaying = useUi((s) => s.showNowPlaying)
  const lyrics = useUi((s) => s.lyrics)
  const source = useProgress((s) => s.source)
  const hasTrack = usePlayer((s) => !!s.currentId)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const v = muted ? 0 : volume
  const VolumeIcon = v === 0 ? VolumeX : v < 0.5 ? Volume1 : Volume2

  return (
    <div className="flex items-center justify-end gap-1 pr-1">
      <IconButton
        label="Chế độ xem Đang phát"
        active={showNowPlaying}
        onClick={() => useUi.setState({ showNowPlaying: !showNowPlaying })}
        className="hidden xl:block"
      >
        <PanelRight size={18} />
      </IconButton>
      {source === 'youtube' && (
        <IconButton
          label={source === 'youtube' ? (lyrics ? 'Tắt lời bài hát' : 'Lời bài hát') : 'Lời bài hát (chỉ có với nhạc Việt từ YouTube)'}
          active={source === 'youtube' && lyrics}
          disabled={source !== 'youtube'}
          onClick={() => toggleLyrics(!lyrics)}
        >
          <MicVocal size={18} />
        </IconButton>
      )}
      <IconButton
        label="Danh sách chờ"
        active={pathname === '/queue'}
        onClick={() => (pathname === '/queue' ? navigate(-1) : navigate('/queue'))}
      >
        <ListMusic size={18} />
      </IconButton>
      {canSetVolume && (
        <>
          <IconButton label={muted ? 'Bật tiếng' : 'Tắt tiếng'} onClick={toggleMute}>
            <VolumeIcon size={18} />
          </IconButton>
          <RangeSlider label="Âm lượng" value={v} max={1} step={0.01} onInput={setVolume} className="mr-1 w-24" />
        </>
      )}
      {miniPlayerSupported && (
        <IconButton
          label="Mở Trình phát thu nhỏ"
          disabled={!hasTrack}
          onClick={() => openMiniPlayer().catch((e: Error) => toast(`Không mở được trình phát thu nhỏ: ${e.message}`))}
        >
          <PictureInPicture2 size={18} />
        </IconButton>
      )}
      <IconButton label="Mở chế độ Toàn màn hình" disabled={!hasTrack} onClick={enterFullscreen}>
        <Maximize2 size={18} />
      </IconButton>
    </div>
  )
}

/** Lyrics are the music video's captions: turn them on or off, and show the video when turning them on. */
function toggleLyrics(on: boolean) {
  useUi.setState({ lyrics: on })
  yt.setCaptions(on)
  if (!on) return
  useUi.setState({ showNowPlaying: true })
  setTimeout(() => {
    if (useUi.getState().lyrics && yt.captionTracks() === 0) toast('MV này không có phụ đề lời bài hát')
  }, 1500)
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
  onClick: () => void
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

/** Shown while YouTube plays an ad before the song (see waitingForYouTube in the player store). */
export function AdNotice({ className = '' }: { className?: string }) {
  return (
    <div
      title='YouTube đang phát quảng cáo trước bài hát. Bấm "Bỏ qua" trong khung video, bài hát sẽ tự phát tiếp.'
      className={`flex items-center gap-1.5 truncate text-xs font-semibold text-amber-300 ${className}`}
    >
      <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-amber-300" />
      <span className="truncate">Quảng cáo YouTube · bấm "Bỏ qua"</span>
    </div>
  )
}
