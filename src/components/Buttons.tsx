import { Heart, Pause, Play } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { useLibrary } from '../store/library'
import { toast } from '../store/ui'
import { t } from '../lib/i18n'

export function PlayButton({
  playing,
  onClick,
  size = 'md',
  className = '',
}: {
  playing: boolean
  onClick: () => void
  size?: 'sm' | 'md' | 'lg'
  className?: string
}) {
  const dims = { sm: 'h-10 w-10', md: 'h-12 w-12', lg: 'h-14 w-14' }[size]
  const icon = { sm: 18, md: 22, lg: 26 }[size]
  return (
    <button
      aria-label={playing ? t('Tạm dừng') : t('Phát')}
      onClick={(e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        onClick()
      }}
      className={`bg-brand flex shrink-0 items-center justify-center rounded-full text-on-accent shadow-glow transition hover:scale-[1.06] hover:brightness-110 active:scale-95 ${dims} ${className}`}
    >
      {playing ? <Pause size={icon} fill="currentColor" /> : <Play size={icon} fill="currentColor" className="ml-0.5" />}
    </button>
  )
}

export function LikeButton({ trackId, size = 16, hideUntilHover = false }: { trackId: string; size?: number; hideUntilHover?: boolean }) {
  const liked = useLibrary((s) => s.liked.some((l) => l.id === trackId))
  const toggleLike = useLibrary((s) => s.toggleLike)
  return (
    <button
      aria-label={liked ? t('Xóa khỏi Bài hát đã thích') : t('Lưu vào Bài hát đã thích')}
      onClick={(e) => {
        e.stopPropagation()
        const now = toggleLike(trackId)
        toast(now ? t('Đã thêm vào Bài hát đã thích') : t('Đã xóa khỏi Bài hát đã thích'))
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
      className="glass-soft shrink-0 rounded-full px-4 py-2 text-sm font-bold whitespace-nowrap transition sm:px-5 hover:scale-[1.03] hover:bg-white/10"
    >
      {children}
    </button>
  )
}

/** Round glass button for secondary actions next to the play button. */
export function GlassIconButton({
  label,
  onClick,
  active = false,
  children,
}: {
  label: string
  onClick: () => void
  active?: boolean
  children: ReactNode
}) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`glass-soft flex h-11 w-11 items-center justify-center rounded-full transition hover:scale-105 hover:bg-white/10 ${
        active ? 'text-accent' : 'text-white/80 hover:text-white'
      }`}
    >
      {children}
    </button>
  )
}
