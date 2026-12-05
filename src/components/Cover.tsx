import { Folder, Heart, Music } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTracks } from '../store/tracks'
import type { CoverSpec, Playlist } from '../types'

const shapes: ReactNode[] = [
  <g fill="white" key="0">
    <circle cx="72" cy="28" r="22" opacity=".28" />
    <circle cx="28" cy="78" r="36" opacity=".12" />
  </g>,
  <g stroke="white" fill="none" strokeWidth="2" opacity=".32" key="1">
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <path key={i} d={`M-5 ${32 + i * 10} Q25 ${20 + i * 10} 50 ${32 + i * 10} T105 ${32 + i * 10}`} />
    ))}
  </g>,
  <g fill="white" opacity=".2" key="2">
    {Array.from({ length: 25 }, (_, i) => (
      <circle key={i} cx={10 + (i % 5) * 20} cy={10 + Math.floor(i / 5) * 20} r={2 + ((i * 7) % 5)} />
    ))}
  </g>,
  <g key="3">
    <circle cx="50" cy="58" r="30" fill="white" opacity=".3" />
    {[0, 1, 2, 3].map((i) => (
      <rect key={i} x="0" y={62 + i * 7} width="100" height={2 + i} fill="black" opacity=".25" />
    ))}
  </g>,
]

export function Cover({
  spec,
  className = '',
  round = false,
  label,
}: {
  spec: CoverSpec
  className?: string
  round?: boolean
  label?: string
}) {
  const background = `linear-gradient(135deg, hsl(${spec.hue} 70% 52%), hsl(${spec.hue2} 75% 22%))`
  return (
    <div
      className={`@container relative shrink-0 overflow-hidden ${round ? 'rounded-full' : 'rounded'} ${className}`}
      style={{ background }}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        {shapes[spec.shape % shapes.length]}
      </svg>
      {label && (
        <span className="absolute right-[8%] bottom-[7%] left-[8%] text-[11cqw] leading-none font-black tracking-tight text-white/90">
          {label}
        </span>
      )}
    </div>
  )
}

export function LikedCover({ className = '' }: { className?: string }) {
  return (
    <div
      className={`@container flex shrink-0 items-center justify-center rounded ${className}`}
      style={{ background: 'linear-gradient(135deg, #0f5c4b, var(--color-accent))' }}
    >
      <Heart className="h-[38cqw] w-[38cqw] text-white" fill="currentColor" />
    </div>
  )
}

export function LocalCover({ className = '' }: { className?: string }) {
  return (
    <div
      className={`@container flex shrink-0 items-center justify-center rounded ${className}`}
      style={{ background: 'linear-gradient(135deg, #3a3f8f, #b3486f)' }}
    >
      <Folder className="h-[38cqw] w-[38cqw] text-white" fill="currentColor" />
    </div>
  )
}

export function PlaylistCover({ playlist, className = '' }: { playlist: Playlist; className?: string }) {
  const tracks = useTracks(playlist.tracks.map((t) => t.id))
  const distinct = [...new Map(tracks.map((t) => [t.albumId ?? t.id, t])).values()]

  if (!tracks.length) {
    return (
      <div className={`@container flex shrink-0 items-center justify-center rounded bg-[#282828] ${className}`}>
        <Music className="h-[36cqw] w-[36cqw] text-subdued" />
      </div>
    )
  }
  if (distinct.length >= 4) {
    return (
      <div className={`grid shrink-0 grid-cols-2 overflow-hidden rounded ${className}`}>
        {distinct.slice(0, 4).map((t) => (
          <Cover key={t.id} spec={t.cover} className="h-full w-full rounded-none" />
        ))}
      </div>
    )
  }
  return <Cover spec={tracks[0].cover} className={className} />
}
