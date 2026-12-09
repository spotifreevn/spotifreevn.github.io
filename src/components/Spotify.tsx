import { AlertCircle, ExternalLink, Loader2, Play, RotateCw, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { create } from 'zustand'
import { formatTime } from '../lib/format'
import { pickImage, spotifyErrorText, type SpImage, type SpRef, type SpTrack } from '../lib/spotify'
import { usePlayer, useProgress } from '../store/player'
import type { CoverSpec } from '../types'
import { Cover } from './Cover'

export type EmbedKind = 'track' | 'album' | 'artist' | 'playlist'

/** What Spotify's player at the bottom of the page is showing (or nothing). */
export const useSpotifyDock = create<{ kind: EmbedKind | null; id: string | null; title: string }>(() => ({
  kind: null,
  id: null,
  title: '',
}))

/** Spotify's player plays on its own: Spotifree's song stops, so two songs never play at once. */
export function pauseSpotifree() {
  if (useProgress.getState().isPlaying) usePlayer.getState().toggle()
}

export function openInDock(kind: EmbedKind, id: string, title: string) {
  pauseSpotifree()
  useSpotifyDock.setState({ kind, id, title })
}

/** A steady fallback colour for a Spotify picture while it loads (or when there is none). */
export function spCover(id: string, image?: string): CoverSpec {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360
  return { hue: h, hue2: (h + 40) % 360, shape: h % 4, image }
}

/**
 * Spotify's official embed player. Listeners signed in to Spotify (Premium) hear whole songs; others
 * hear what Spotify allows (usually a short preview) and can open the song on Spotify.
 */
export function SpotifyEmbed({ kind, id, height, title }: { kind: EmbedKind; id: string; height: number; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null)
  // Pressing play inside the embed moves the focus into it: Spotifree's own song stops then.
  useEffect(() => {
    const onBlur = () => {
      if (document.activeElement === ref.current) pauseSpotifree()
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [])
  return (
    <iframe
      ref={ref}
      title={`Spotify: ${title}`}
      src={`https://open.spotify.com/embed/${kind}/${id}?utm_source=generator&theme=0`}
      width="100%"
      height={height}
      loading="lazy"
      allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
      className="block w-full rounded-xl border-0 bg-[#282828]"
      style={{ colorScheme: 'normal' }}
    />
  )
}

/** Spotify's player floating at the bottom of the page while browsing, until it's closed. */
export function SpotifyDock() {
  const { kind, id, title } = useSpotifyDock()
  const lift = useFloatingDockHeight(!!kind)
  if (!kind || !id) return null
  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-3"
      style={lift ? { bottom: lift + 12 } : undefined}
    >
      <div className="liquid-pop pointer-events-auto relative w-full max-w-[560px] rounded-2xl bg-[#1b1a24]/90 p-1.5 shadow-[0_16px_40px_-10px_rgba(0,0,0,0.8)] ring-1 ring-white/10 backdrop-blur-xl">
        <SpotifyEmbed key={`${kind}:${id}`} kind={kind} id={id} height={80} title={title} />
        <button
          onClick={() => useSpotifyDock.setState({ kind: null, id: null, title: '' })}
          aria-label="Đóng trình phát Spotify"
          className="absolute -top-2.5 -right-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-[#2b2a35] text-white/80 ring-1 ring-white/15 transition hover:bg-[#3a3946] hover:text-white"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  )
}

/**
 * On phones the mini player and the tab bar float over the bottom of the page (glass look): how tall
 * they are, so Spotify's player sits just above them. 0 when they don't float.
 */
function useFloatingDockHeight(active: boolean) {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    if (!active) return
    const dock = document.querySelector<HTMLElement>('.mobile-dock')
    if (!dock) return void setHeight(0)
    const measure = () => setHeight(getComputedStyle(dock).position === 'absolute' ? dock.offsetHeight : 0)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(dock)
    return () => ro.disconnect()
  }, [active])
  return height
}

/** "Nghe trên Spotify": every Spotify item links back to Spotify. */
export function OpenOnSpotify({ url, compact = false }: { url: string; compact?: boolean }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className={`flex shrink-0 items-center gap-1.5 rounded-full font-bold ring-1 ring-white/15 transition hover:bg-white/10 ${
        compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2.5 text-sm'
      }`}
    >
      <ExternalLink size={compact ? 13 : 16} /> Nghe trên Spotify
    </a>
  )
}

/** Where the information comes from, under every Spotify section. */
export function SpotifyCredit({ className = '' }: { className?: string }) {
  return (
    <p className={`text-xs leading-relaxed text-subdued ${className}`}>
      Thông tin, ảnh bìa và trình phát do Spotify cung cấp. Nghe trọn bài cần đăng nhập tài khoản Spotify Premium.
    </p>
  )
}

/** Artist names, each linking to their Spotify page here. */
export function SpArtistLinks({ list, className = '' }: { list: SpRef[]; className?: string }) {
  return (
    <>
      {list.map((a, i) => (
        <span key={a.id}>
          {i > 0 && ', '}
          <Link to={`/sp/artist/${a.id}`} className={className} onClick={(e) => e.stopPropagation()}>
            {a.name}
          </Link>
        </span>
      ))}
    </>
  )
}

/** Card for a Spotify artist, album or playlist (same look as Spotifree's cards). */
export function SpCard({
  id,
  to,
  images,
  title,
  subtitle,
  round = false,
  onPlay,
  state,
}: {
  id: string
  to: string
  /** Passed to the page opened (e.g. a playlist's name). */
  state?: unknown
  images: SpImage[]
  title: string
  subtitle: ReactNode
  round?: boolean
  onPlay?: () => void
}) {
  const shape = round ? 'rounded-full' : 'rounded-xl'
  return (
    <Link
      to={to}
      state={state}
      className="group lift w-[42vw] max-w-[196px] shrink-0 snap-start rounded-2xl p-2.5 hover:bg-white/[0.06] md:w-[180px] md:p-3"
    >
      <div className="relative mb-3">
        <Cover spec={spCover(id, pickImage(images, 300))} round={round} className={`aspect-square w-full shadow-card ${shape}`} />
        <div className={`pointer-events-none absolute inset-0 ring-1 ring-white/10 ring-inset ${shape}`} />
        {onPlay && (
          <button
            aria-label={`Phát ${title} trên Spotify`}
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              onPlay()
            }}
            className="bg-brand absolute right-2 bottom-2 flex h-12 w-12 translate-y-3 items-center justify-center rounded-full text-on-accent opacity-0 shadow-glow transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100 hover:scale-[1.06] focus-visible:translate-y-0 focus-visible:opacity-100"
          >
            <Play size={22} fill="currentColor" className="ml-0.5" />
          </button>
        )}
      </div>
      <div className={`truncate text-[15px] font-semibold ${round ? 'text-center' : ''}`}>{title}</div>
      <div className={`mt-0.5 line-clamp-2 text-[13px] leading-snug text-subdued ${round ? 'text-center' : ''}`}>{subtitle}</div>
    </Link>
  )
}

/** Spotify tracks as rows: pressing one plays it in Spotify's player at the bottom. */
export function SpTrackList({
  tracks,
  showAlbum = true,
  showCover = true,
  numbered = false,
}: {
  tracks: SpTrack[]
  showAlbum?: boolean
  showCover?: boolean
  /** Album order (track numbers) instead of covers. */
  numbered?: boolean
}) {
  const current = useSpotifyDock((s) => (s.kind === 'track' ? s.id : null))
  return (
    <div className="px-2 md:px-4">
      {tracks.map((tk, i) => {
        const on = current === tk.id
        return (
          <div
            key={`${tk.id}:${i}`}
            role="button"
            tabIndex={0}
            onClick={() => openInDock('track', tk.id, tk.name)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                openInDock('track', tk.id, tk.name)
              }
            }}
            className={`group grid cursor-pointer items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-white/[0.06] md:px-3 ${
              showAlbum
                ? 'grid-cols-[auto_minmax(0,1fr)_auto] md:grid-cols-[auto_minmax(0,3fr)_minmax(0,2fr)_auto]'
                : 'grid-cols-[auto_minmax(0,1fr)_auto]'
            } ${tk.playable ? '' : 'opacity-50'}`}
          >
            <div className="relative flex w-10 items-center justify-center">
              {numbered ? (
                <span className={`text-sm tabular-nums ${on ? 'text-accent' : 'text-subdued'} group-hover:opacity-0`}>
                  {tk.track_number ?? i + 1}
                </span>
              ) : (
                showCover && <Cover spec={spCover(tk.id, pickImage(tk.images, 64))} className="h-10 w-10 rounded-md" />
              )}
              <Play
                size={16}
                fill="currentColor"
                className={`absolute opacity-0 transition group-hover:opacity-100 ${numbered ? '' : 'drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]'}`}
              />
            </div>
            <div className="min-w-0">
              <div className={`truncate text-[15px] font-semibold ${on ? 'text-accent' : ''}`}>
                <Link to={`/sp/track/${tk.id}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
                  {tk.name}
                </Link>
              </div>
              <div className="flex min-w-0 items-center gap-1.5 text-[13px] text-subdued">
                {tk.explicit && (
                  <span
                    className="shrink-0 rounded-[3px] bg-white/60 px-1 text-[10px] leading-[15px] font-bold text-black"
                    title="Nội dung người lớn"
                  >
                    E
                  </span>
                )}
                <span className="truncate">
                  <SpArtistLinks list={tk.artists} className="hover:text-white hover:underline" />
                </span>
              </div>
            </div>
            {showAlbum && (
              <div className="hidden min-w-0 truncate text-[13px] text-subdued md:block">
                {tk.album && (
                  <Link to={`/sp/album/${tk.album.id}`} onClick={(e) => e.stopPropagation()} className="hover:text-white hover:underline">
                    {tk.album.name}
                  </Link>
                )}
              </div>
            )}
            <div className="text-[13px] text-subdued tabular-nums">{formatTime(tk.duration_ms / 1000)}</div>
          </div>
        )
      })}
    </div>
  )
}

/** Grey shapes where cards will be, so the page doesn't jump when they arrive. */
export function CardsSkeleton({ round = false, count = 6 }: { round?: boolean; count?: number }) {
  return (
    <div className="no-scrollbar flex gap-1 overflow-hidden px-2 pt-1 pb-2 md:gap-2 md:px-4" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="w-[42vw] max-w-[196px] shrink-0 p-2.5 md:w-[180px] md:p-3">
          <div className={`aspect-square w-full animate-pulse bg-white/[0.07] ${round ? 'rounded-full' : 'rounded-xl'}`} />
          <div className="mt-3 h-3.5 w-3/4 animate-pulse rounded bg-white/[0.07]" />
          <div className="mt-2 h-3 w-1/2 animate-pulse rounded bg-white/[0.05]" />
        </div>
      ))}
    </div>
  )
}

export function RowsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className="px-2 md:px-4" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-2 py-2 md:px-3">
          <div className="h-10 w-10 shrink-0 animate-pulse rounded-md bg-white/[0.07]" />
          <div className="min-w-0 flex-1">
            <div className="h-3.5 w-2/5 animate-pulse rounded bg-white/[0.07]" />
            <div className="mt-2 h-3 w-1/4 animate-pulse rounded bg-white/[0.05]" />
          </div>
          <div className="h-3 w-9 animate-pulse rounded bg-white/[0.05]" />
        </div>
      ))}
    </div>
  )
}

export function SpotifyErrorState({ error, onRetry, className = '' }: { error: unknown; onRetry: () => void; className?: string }) {
  return (
    <div
      className={`mx-4 flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.04] px-4 py-3.5 ring-1 ring-white/[0.08] md:mx-7 ${className}`}
    >
      <AlertCircle size={18} className="shrink-0 text-subdued" />
      <span className="min-w-0 flex-1 text-sm text-white/85">{spotifyErrorText(error)}</span>
      <button
        onClick={onRetry}
        className="flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-bold ring-1 ring-white/15 transition hover:bg-white/10"
      >
        <RotateCw size={14} /> Thử lại
      </button>
    </div>
  )
}

export function LoadMore({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  return (
    <div className="flex justify-center py-4">
      <button
        onClick={onClick}
        disabled={loading}
        className="flex items-center gap-2 rounded-full px-5 py-2 text-sm font-bold ring-1 ring-white/15 transition enabled:hover:bg-white/10 disabled:opacity-60"
      >
        {loading && <Loader2 size={15} className="animate-spin" />}
        {loading ? 'Đang tải…' : 'Tải thêm'}
      </button>
    </div>
  )
}
