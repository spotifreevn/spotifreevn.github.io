import {
  ListMusic,
  PanelRight,
  Pause,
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
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useCoverColor } from '../lib/color'
import { formatTime } from '../lib/format'
import { canSetVolume } from '../lib/platform'
import { usePlayer, useProgress } from '../store/player'
import { useDuration, useTrack } from '../store/tracks'
import { useUi } from '../store/ui'
import { LikeButton } from './Buttons'
import { Cover } from './Cover'
import { RangeSlider } from './RangeSlider'
import { SpotifyIcon } from './Spotify'
import { spotifySupported, useSpotify } from '../lib/spotify'

export function PlayerBar() {
  const currentId = usePlayer((s) => s.currentId)
  const track = useTrack(currentId)
  const color = useCoverColor(track?.cover)

  return (
    <footer
      className="grid h-[76px] shrink-0 grid-cols-[minmax(180px,1fr)_minmax(320px,2fr)_minmax(180px,1fr)] items-center gap-4 rounded-xl px-3 transition-colors duration-700"
      style={{
        background: track
          ? `linear-gradient(90deg, color-mix(in srgb, ${color} 38%, #0c0c0c), #0c0c0c 55%)`
          : '#0c0c0c',
      }}
    >
      <div className="flex min-w-0 items-center gap-3">
        {!track && <span className="text-sm text-subdued">Chọn một bài hát để bắt đầu nghe</span>}
        {track && (
          <>
            <Cover spec={track.cover} eager className="h-14 w-14 rounded-lg shadow-lg" />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">
                {track.albumId ? (
                  <Link to={`/album/${track.albumId}`} className="hover:underline">
                    {track.title}
                  </Link>
                ) : (
                  track.title
                )}
              </div>
              <div className="truncate text-xs text-subdued">
                {track.artistId ? (
                  <Link to={`/artist/${track.artistId}`} className="hover:text-white hover:underline">
                    {track.artistName}
                  </Link>
                ) : (
                  track.artistName
                )}
              </div>
            </div>
            <div className="ml-2 flex items-center gap-2">
              <LikeButton trackId={track.id} />
              <SourceBadge />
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
    <div className={`flex flex-col items-center gap-1 ${disabled ? 'pointer-events-none opacity-40' : ''}`}>
      <div className="flex items-center gap-5">
        <IconButton label={shuffle ? 'Tắt trộn bài' : 'Bật trộn bài'} active={shuffle} onClick={toggleShuffle}>
          <Shuffle size={16} />
        </IconButton>
        <IconButton label="Trước" onClick={prev}>
          <SkipBack size={18} fill="currentColor" />
        </IconButton>
        <button
          aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
          onClick={toggle}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black transition hover:scale-105"
        >
          {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" className="ml-0.5" />}
        </button>
        <IconButton label="Tiếp" onClick={() => next()}>
          <SkipForward size={18} fill="currentColor" />
        </IconButton>
        <IconButton
          label={repeat === 'off' ? 'Bật lặp lại' : repeat === 'all' ? 'Lặp lại một bài' : 'Tắt lặp lại'}
          active={repeat !== 'off'}
          onClick={cycleRepeat}
        >
          {repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
        </IconButton>
      </div>
      <div className="flex w-full max-w-[720px] items-center gap-2 text-xs text-subdued tabular-nums">
        <span className="w-10 text-right">{formatTime(currentTime)}</span>
        <RangeSlider label="Tiến trình" value={currentTime} max={duration} onCommit={seek} className="flex-1" />
        <span className="w-10">{formatTime(duration || undefined)}</span>
      </div>
    </div>
  )
}

function RightControls() {
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const { setVolume, toggleMute } = usePlayer.getState()
  const showNowPlaying = useUi((s) => s.showNowPlaying)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const v = muted ? 0 : volume
  const VolumeIcon = v === 0 ? VolumeX : v < 0.5 ? Volume1 : Volume2

  return (
    <div className="flex items-center justify-end gap-3 pr-2">
      <IconButton
        label="Chế độ xem Đang phát"
        active={showNowPlaying}
        onClick={() => useUi.setState({ showNowPlaying: !showNowPlaying })}
        className="hidden xl:block"
      >
        <PanelRight size={16} />
      </IconButton>
      <IconButton
        label="Danh sách chờ"
        active={pathname === '/queue'}
        onClick={() => (pathname === '/queue' ? navigate(-1) : navigate('/queue'))}
      >
        <ListMusic size={16} />
      </IconButton>
      {canSetVolume && (
        <>
          <IconButton label={muted ? 'Bật tiếng' : 'Tắt tiếng'} onClick={toggleMute}>
            <VolumeIcon size={16} />
          </IconButton>
          <RangeSlider label="Âm lượng" value={v} max={1} step={0.01} onInput={setVolume} className="w-24" />
        </>
      )}
    </div>
  )
}

function IconButton({
  label,
  onClick,
  active,
  children,
  className = '',
}: {
  label: string
  onClick: () => void
  active?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`relative transition hover:scale-105 ${active ? 'text-accent' : 'text-subdued hover:text-white'} ${className}`}
    >
      {children}
      {active && (
        <span className="absolute -bottom-2 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-accent" aria-hidden />
      )}
    </button>
  )
}

/** Shows whether the song is a 30-second preview or the full song from Spotify. */
function SourceBadge() {
  const source = useProgress((s) => s.source)
  if (source === 'spotify') {
    return (
      <span title="Đang phát trọn bài qua Spotify">
        <SpotifyIcon size={16} />
      </span>
    )
  }
  if (source !== 'preview') return null
  return (
    <button
      onClick={() => spotifySupported && useSpotify.setState({ dialogOpen: true })}
      title={spotifySupported ? 'Đoạn nghe thử 30 giây — bấm để nghe trọn bài với Spotify' : 'Đoạn nghe thử 30 giây'}
      className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-subdued transition hover:bg-white/20 hover:text-white"
    >
      Nghe thử 30s
    </button>
  )
}
