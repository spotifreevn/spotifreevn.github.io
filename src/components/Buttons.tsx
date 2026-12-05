import { Heart, Pause, Play } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { useLibrary } from '../store/library'
import { toast } from '../store/ui'
import { SpotifyIcon } from './ListenLinks'

export function PlayButton({
  playing,
  onClick,
  size = 'md',
  className = '',
  external = false,
}: {
  playing: boolean
  onClick: () => void
  size?: 'sm' | 'md' | 'lg'
  className?: string
  /** Vietnamese music: opens in Spotify instead of playing here. */
  external?: boolean
}) {
  const dims = { sm: 'h-10 w-10', md: 'h-12 w-12', lg: 'h-14 w-14' }[size]
  const icon = { sm: 18, md: 22, lg: 26 }[size]
  const click = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    onClick()
  }
  if (external && size === 'lg') {
    return (
      <button
        onClick={click}
        className={`flex h-14 shrink-0 items-center gap-2.5 rounded-full bg-[#1ed760] pr-6 pl-3 font-bold text-black transition hover:scale-105 active:scale-95 ${className}`}
      >
        <SpotifyIcon size={32} className="[&>circle]:fill-black [&>path]:stroke-[#1ed760]" />
        Nghe trên Spotify
      </button>
    )
  }
  if (external) {
    return (
      <button
        aria-label="Nghe trên Spotify"
        title="Nghe trọn bài trên Spotify"
        onClick={click}
        className={`flex shrink-0 items-center justify-center rounded-full bg-[#1ed760] transition hover:scale-105 active:scale-95 ${dims} ${className}`}
      >
        <SpotifyIcon size={icon + 4} className="[&>circle]:fill-black [&>path]:stroke-[#1ed760]" />
      </button>
    )
  }
  return (
    <button
      aria-label={playing ? 'Tạm dừng' : 'Phát'}
      onClick={(e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        onClick()
      }}
      className={`flex shrink-0 items-center justify-center rounded-full bg-accent text-black transition hover:scale-105 hover:bg-accent-hover active:scale-95 ${dims} ${className}`}
    >
      {playing ? <Pause size={icon} fill="currentColor" /> : <Play size={icon} fill="currentColor" className="ml-0.5" />}
    </button>
  )
}

export function LikeButton({
  trackId,
  size = 16,
  hideUntilHover = false,
}: {
  trackId: string
  size?: number
  hideUntilHover?: boolean
}) {
  const liked = useLibrary((s) => s.liked.some((l) => l.id === trackId))
  const toggleLike = useLibrary((s) => s.toggleLike)
  return (
    <button
      aria-label={liked ? 'Xóa khỏi Bài hát đã thích' : 'Lưu vào Bài hát đã thích'}
      onClick={(e) => {
        e.stopPropagation()
        const now = toggleLike(trackId)
        toast(now ? 'Đã thêm vào Bài hát đã thích' : 'Đã xóa khỏi Bài hát đã thích')
      }}
      className={`transition hover:scale-105 ${
        liked ? 'text-accent' : `text-subdued hover:text-white ${hideUntilHover ? 'opacity-0 group-hover:opacity-100' : ''}`
      }`}
    >
      <Heart size={size} fill={liked ? 'currentColor' : 'none'} />
    </button>
  )
}

export function OutlineButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="rounded-full border border-white/40 px-4 py-1.5 text-sm font-bold transition hover:scale-105 hover:border-white"
    >
      {children}
    </button>
  )
}
