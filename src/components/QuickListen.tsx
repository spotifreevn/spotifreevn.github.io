import { AudioLines, ChevronDown, ChevronUp, ListPlus, Pause, Play, RotateCcw, Share2, Volume2, VolumeX, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { albumById, genreById } from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { formatTime } from '../lib/format'
import { canSetVolume } from '../lib/platform'
import { supabase } from '../lib/supabase'
import { useAuth } from '../store/auth'
import { askToSignUp, usePlayer, useProgress } from '../store/player'
import { toast } from '../store/ui'
import type { PlayContext, Track } from '../types'
import { ArtistLinks } from './ArtistLinks'
import { LikeButton } from './Buttons'
import { Cover } from './Cover'
import { pageLink, shareLink } from './LibraryMenu'
import { Equalizer } from './TrackList'
import { t } from '../lib/i18n'

/** Seconds of each song played while browsing. */
const SNIPPET = 15

/**
 * "Lướt nghe": a pill next to the big play button. Opens a full-screen feed where
 * each song plays its best-guess highlight for 15 seconds, then moves on by itself.
 */
export function QuickListenButton({ tracks, context, title }: { tracks: Track[]; context: PlayContext; title: string }) {
  const [open, setOpen] = useState(false)
  const playable = tracks.filter((tk) => tk.src)
  if (playable.length < 2) return null
  return (
    <>
      <button
        onClick={() => {
          if (supabase && !useAuth.getState().user) return askToSignUp()
          setOpen(true)
        }}
        title={t('Lướt nghe: {0} giây đoạn hay nhất của từng bài', SNIPPET)}
        aria-label={t('Lướt nghe')}
        // Narrow phones: only the round icon, so the row of actions fits.
        className="group flex h-10 shrink-0 items-center gap-2 rounded-full bg-white/[0.08] pr-1.5 pl-1.5 min-[440px]:pr-4 text-sm font-bold ring-1 ring-white/10 transition hover:scale-[1.03] hover:bg-white/[0.14]"
      >
        <span className="bg-brand flex h-7 w-7 items-center justify-center rounded-full text-on-accent">
          <AudioLines size={15} strokeWidth={2.5} />
        </span>
        <span className="hidden min-[440px]:inline">{t('Lướt nghe')}</span>
      </button>
      {open && <QuickListen tracks={playable} context={context} title={title} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Where the highlight starts: about a third in, where the chorus usually is. */
function snippetStart(duration: number) {
  if (!isFinite(duration) || duration <= SNIPPET + 4) return 0
  return Math.min(duration - SNIPPET - 2, Math.max(0, duration * 0.33))
}

function QuickListen({ tracks, context, title, onClose }: { tracks: Track[]; context: PlayContext; title: string; onClose: () => void }) {
  const [index, setIndex] = useState(0)
  const [progress, setProgress] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [finished, setFinished] = useState(false)
  const audioRef = useRef<HTMLAudioElement>(null)
  const feedRef = useRef<HTMLDivElement>(null)
  const startRef = useRef(0)
  const fadeRef = useRef<ReturnType<typeof setInterval>>(undefined)
  // The main player was playing when this opened: it picks up again on close.
  const resumeRef = useRef(false)
  // While the feed glides to a song picked with a button, songs passed on the way don't start.
  const glideUntil = useRef(0)
  const track = tracks[index]
  const color = useCoverColor(track.cover)

  const go = useCallback(
    (i: number) => {
      const next = Math.max(0, Math.min(tracks.length - 1, i))
      setFinished(false)
      glideUntil.current = performance.now() + 800
      // Scroll only the feed (scrollIntoView would also shift the dialog around it).
      const feed = feedRef.current
      const card = feed?.children[next] as HTMLElement | undefined
      if (feed && card) feed.scrollTo({ top: card.offsetTop, behavior: 'smooth' })
      setIndex(next)
    },
    [tracks.length],
  )

  const close = useCallback(
    (resume = true) => {
      audioRef.current?.pause()
      if (resume && resumeRef.current) usePlayer.getState().toggle()
      onClose()
    },
    [onClose],
  )

  // Opening: pause the main player; closing: stop the snippet.
  useEffect(() => {
    if (useProgress.getState().isPlaying) {
      resumeRef.current = true
      usePlayer.getState().toggle()
    }
    return () => clearInterval(fadeRef.current)
  }, [])

  // Each song: jump to its highlight and fade in.
  useEffect(() => {
    const a = audioRef.current
    if (!a) return
    setProgress(0)
    a.src = track.src
    a.volume = canSetVolume ? 0 : 1
    const onMeta = () => {
      startRef.current = snippetStart(a.duration)
      a.currentTime = startRef.current
      a.play().catch(() => setPlaying(false))
      if (!canSetVolume) return
      const target = usePlayer.getState().volume || 0.7
      const t0 = performance.now()
      clearInterval(fadeRef.current)
      fadeRef.current = setInterval(() => {
        const p = Math.min(1, (performance.now() - t0) / 700)
        a.volume = target * p
        if (p >= 1) clearInterval(fadeRef.current)
      }, 40)
    }
    a.addEventListener('loadedmetadata', onMeta, { once: true })
    return () => a.removeEventListener('loadedmetadata', onMeta)
  }, [track.src])

  // Keyboard: ↑ ↓ to move, Space to pause, M to mute, Esc to close. Runs before the app's own shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const keys = ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' ', 'Escape', 'm', 'M', 'ArrowLeft', 'ArrowRight']
      if (!keys.includes(e.key)) return
      e.stopPropagation()
      if (e.key !== 'Escape') e.preventDefault()
      const a = audioRef.current
      if (e.key === 'ArrowDown' || e.key === 'PageDown') go(index + 1)
      else if (e.key === 'ArrowUp' || e.key === 'PageUp') go(index - 1)
      else if (e.key === 'Escape') close()
      else if (e.key === ' ' && a) void (a.paused ? a.play() : a.pause())
      else if (e.key === 'm' || e.key === 'M') setMuted((m) => !m)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [go, close, index])

  // Scrolling the feed by hand (wheel, swipe): the card in view becomes the current song.
  useEffect(() => {
    const feed = feedRef.current
    if (!feed) return
    const io = new IntersectionObserver(
      (entries) => {
        if (performance.now() < glideUntil.current) return
        for (const e of entries) if (e.isIntersecting && e.intersectionRatio > 0.6) setIndex(Number((e.target as HTMLElement).dataset.i))
      },
      { root: feed, threshold: [0.6] },
    )
    for (const el of feed.children) io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (audioRef.current) audioRef.current.muted = muted
  }, [muted])

  const playFull = () => {
    audioRef.current?.pause()
    usePlayer.getState().playContext(
      tracks.map((tk) => tk.id),
      index,
      context,
    )
    close(false)
  }

  const next = tracks[index + 1]
  const genre = track.albumId ? genreById[albumById[track.albumId]?.genre ?? '']?.name : undefined
  const year = track.albumId ? albumById[track.albumId]?.year : undefined

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Lướt nghe {0}', title)}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-md md:p-6"
      style={{ animation: 'backdrop-in .2s ease-out' }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <audio
        ref={audioRef}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => {
          const p = (e.currentTarget.currentTime - startRef.current) / SNIPPET
          setProgress(Math.max(0, Math.min(1, p)))
          if (p < 1) return
          // Highlight over: on to the next song, or the end card after the last one.
          if (index < tracks.length - 1) go(index + 1)
          else {
            e.currentTarget.pause()
            setFinished(true)
          }
        }}
        onEnded={() => (index < tracks.length - 1 ? go(index + 1) : setFinished(true))}
      />

      <div className="dialog-in relative flex h-full w-full flex-col overflow-hidden bg-canvas md:h-[min(760px,calc(92dvh/var(--zoom)))] md:max-w-[1080px] md:rounded-[32px] md:ring-1 md:ring-white/10">
        {/* Backdrop: the song's own artwork, blurred, tinted by its colour. */}
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          {track.cover.image && (
            <img
              key={track.cover.image}
              src={track.cover.image}
              alt=""
              className="absolute inset-0 h-full w-full scale-125 object-cover opacity-40 blur-3xl transition-opacity duration-700"
            />
          )}
          <div
            className="absolute inset-0 transition-[background] duration-700"
            style={{
              background: `radial-gradient(90% 70% at 70% 40%, color-mix(in srgb, ${color} 55%, transparent), transparent 70%), linear-gradient(to bottom, color-mix(in srgb, var(--color-canvas) 30%, transparent), var(--color-canvas) 92%)`,
            }}
          />
        </div>

        <header className="relative z-10 flex shrink-0 items-center gap-3 px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-2 md:px-8 md:pt-6">
          <span className="bg-brand flex h-9 w-9 items-center justify-center rounded-xl text-on-accent">
            <AudioLines size={18} strokeWidth={2.5} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold tracking-[0.16em] text-white/60 uppercase">
              {t('Lướt nghe')}
              <span className="hidden sm:inline"> {t('• {0} giây mỗi bài', SNIPPET)}</span>
            </div>
            <div className="truncate font-extrabold">{title}</div>
          </div>
          <button
            aria-label={muted ? t('Bật tiếng') : t('Tắt tiếng')}
            title={muted ? t('Bật tiếng (M)') : t('Tắt tiếng (M)')}
            onClick={() => setMuted(!muted)}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.08] transition hover:bg-white/[0.16]"
          >
            {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
          </button>
          <button
            aria-label={t('Đóng')}
            title={t('Đóng (Esc)')}
            onClick={() => close()}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.08] transition hover:bg-white/[0.16]"
          >
            <X size={20} />
          </button>
        </header>

        <div className="relative z-10 flex min-h-0 flex-1">
          {/* The feed: one full-height card per song, snapping as you scroll. */}
          <div
            ref={feedRef}
            className="scroll-area relative min-h-0 flex-1 snap-y snap-mandatory overflow-y-auto overscroll-contain"
            style={{ scrollbarWidth: 'none' }}
          >
            {tracks.map((tk, i) => (
              <section key={tk.id} data-i={i} className="flex h-full snap-start items-center px-5 md:px-10" aria-current={i === index}>
                <Card
                  track={tk}
                  n={i + 1}
                  total={tracks.length}
                  active={i === index}
                  playing={i === index && playing}
                  progress={i === index ? progress : 0}
                  genre={i === index ? genre : undefined}
                  year={i === index ? year : undefined}
                  onToggle={() => {
                    const a = audioRef.current
                    if (i !== index) return go(i)
                    if (a) void (a.paused ? a.play() : a.pause())
                  }}
                  onPlayFull={playFull}
                />
              </section>
            ))}
          </div>

          {/* Mini-map: every song as a dot; jump straight to one. */}
          <nav aria-label={t('Các bài')} className="hidden w-14 shrink-0 flex-col items-center justify-center gap-1.5 md:flex">
            <button
              aria-label={t('Bài trước')}
              onClick={() => go(index - 1)}
              disabled={index === 0}
              className="mb-2 rounded-full p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white disabled:opacity-25"
            >
              <ChevronUp size={20} />
            </button>
            {tracks.map((tk, i) => (
              <button
                key={tk.id}
                onClick={() => go(i)}
                aria-label={`${i + 1}. ${tk.title}`}
                title={tk.title}
                className={`rounded-full transition-all ${i === index ? 'bg-brand h-6 w-1.5' : 'h-1.5 w-1.5 bg-white/30 hover:bg-white/70'}`}
              />
            ))}
            <button
              aria-label={t('Bài sau')}
              onClick={() => go(index + 1)}
              disabled={index === tracks.length - 1}
              className="mt-2 rounded-full p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white disabled:opacity-25"
            >
              <ChevronDown size={20} />
            </button>
          </nav>
        </div>

        {next && !finished && (
          <button
            onClick={() => go(index + 1)}
            className="absolute right-5 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-20 flex max-w-[70%] items-center gap-2.5 rounded-full bg-white py-2 pr-4 pl-2 text-sm font-bold text-black shadow-[0_12px_30px_-8px_rgba(0,0,0,.7)] transition hover:scale-[1.03] md:right-20 md:bottom-7"
          >
            <Cover spec={next.cover} className="h-8 w-8 rounded-full" />
            <span className="min-w-0 truncate">
              <span className="font-semibold text-black/55">{t('Tiếp:')} </span>
              {next.title}
            </span>
            <ChevronDown size={18} className="shrink-0" />
          </button>
        )}

        {finished && (
          <div className="absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-3 bg-gradient-to-t from-canvas via-canvas/95 to-transparent px-6 pt-16 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center">
            <div className="text-lg font-extrabold">{t('Bạn đã lướt hết {0} bài', tracks.length)}</div>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                onClick={() => {
                  audioRef.current?.pause()
                  usePlayer.getState().playContext(
                    tracks.map((tk) => tk.id),
                    0,
                    context,
                  )
                  close(false)
                }}
                className="bg-brand flex h-11 items-center gap-2 rounded-full px-6 font-extrabold text-on-accent transition hover:scale-[1.03]"
              >
                <Play size={17} fill="currentColor" /> {t('Phát toàn bộ')}
              </button>
              <button
                onClick={() => go(0)}
                className="flex h-11 items-center gap-2 rounded-full bg-white/10 px-5 font-bold ring-1 ring-white/15 transition hover:bg-white/[0.16]"
              >
                <RotateCcw size={16} /> {t('Lướt lại từ đầu')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

function Card({
  track,
  n,
  total,
  active,
  playing,
  progress,
  genre,
  year,
  onToggle,
  onPlayFull,
}: {
  track: Track
  n: number
  total: number
  active: boolean
  playing: boolean
  progress: number
  genre?: string
  year?: number
  onToggle: () => void
  onPlayFull: () => void
}) {
  return (
    <div
      className={`mx-auto grid w-full max-w-[920px] items-center gap-6 transition duration-500 md:grid-cols-[1fr_auto] md:gap-12 ${active ? 'opacity-100' : 'scale-[0.96] opacity-40'}`}
    >
      {/* Artwork with a record sliding out behind it, spinning while the song plays. */}
      <button
        onClick={onToggle}
        aria-label={playing ? t('Tạm dừng') : t('Nghe thử {0}', track.title)}
        className="group relative order-1 mx-auto aspect-square w-[min(62vw,40vh)] md:order-2 md:mr-24 md:w-[min(340px,44vh)]"
      >
        <span
          aria-hidden
          className={`absolute inset-[4%] rounded-full shadow-[0_20px_50px_-10px_rgba(0,0,0,.8)] transition-transform duration-700 ease-out ${active ? 'translate-x-[28%]' : ''}`}
          style={{
            background:
              'radial-gradient(circle, var(--color-canvas) 0 7%, var(--color-accent) 7.5% 9%, #18181d 9.5% 30%, transparent 30.5%), repeating-radial-gradient(circle, #141418 0 2px, #1d1d23 2px 3px)',
            animation: playing ? 'spin 4s linear infinite' : undefined,
          }}
        />
        <Cover spec={track.cover} eager className="relative h-full w-full rounded-2xl shadow-[0_30px_60px_-12px_rgba(0,0,0,.85)]" />
        <span className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/0 transition group-hover:bg-black/30">
          <span className="flex h-16 w-16 scale-90 items-center justify-center rounded-full bg-white/90 text-black opacity-0 shadow-xl transition group-hover:scale-100 group-hover:opacity-100">
            {playing ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" className="ml-1" />}
          </span>
        </span>
      </button>

      <div className="order-2 min-w-0 text-center md:order-1 md:text-left">
        <div className="flex items-center justify-center gap-2 text-xs font-bold tracking-[0.18em] text-white/55 uppercase md:justify-start">
          {playing && <Equalizer />}
          {t('Bài {0} / {1}', n, total)}
        </div>
        <h2 className="mt-2 text-[clamp(1.9rem,4.6vw,3.6rem)] leading-[1.3] font-black tracking-[-0.01em] break-words">{track.title}</h2>
        <div className="mt-2 text-lg text-white/75">
          <ArtistLinks track={track} />
        </div>
        <div className="mt-4 flex flex-wrap justify-center gap-1.5 md:justify-start">
          {[track.albumTitle, genre && `#${genre}`, year, track.duration ? formatTime(track.duration) : null].filter(Boolean).map((x) => (
            <span
              key={String(x)}
              className="rounded-full bg-white/[0.09] px-3 py-1 text-xs font-semibold text-white/80 ring-1 ring-white/10"
            >
              {x}
            </span>
          ))}
        </div>

        {/* The snippet's own progress: a ring of light that fills over 15 seconds. */}
        <div className="mx-auto mt-6 flex max-w-sm items-center gap-3 md:mx-0">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
            <div
              className="bg-brand h-full rounded-full transition-[width] duration-200 ease-linear"
              style={{ width: `${progress * 100}%` } as CSSProperties}
            />
          </div>
          <span className="w-12 text-right text-xs font-semibold text-white/60 tabular-nums">
            0:{String(Math.round(progress * SNIPPET)).padStart(2, '0')}
          </span>
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 md:justify-start">
          <button
            onClick={onPlayFull}
            tabIndex={active ? 0 : -1}
            className="bg-brand flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold text-on-accent shadow-[0_10px_26px_-10px_color-mix(in_srgb,var(--color-accent)_70%,transparent)] transition hover:scale-[1.03]"
          >
            <Play size={16} fill="currentColor" /> {t('Nghe cả bài')}
          </button>
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.08] ring-1 ring-white/10 [&>button]:opacity-100">
            <LikeButton trackId={track.id} size={19} />
          </span>
          <button
            aria-label={t('Thêm vào hàng đợi')}
            title={t('Thêm vào hàng đợi')}
            tabIndex={active ? 0 : -1}
            onClick={() => {
              usePlayer.getState().addToQueue(track.id)
              toast(t('Đã thêm “{0}” vào hàng đợi', track.title))
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.08] ring-1 ring-white/10 transition hover:bg-white/[0.16]"
          >
            <ListPlus size={19} />
          </button>
          <button
            aria-label={t('Chia sẻ')}
            title={t('Chia sẻ bài hát')}
            tabIndex={active ? 0 : -1}
            onClick={() =>
              void shareLink(
                track.albumId ? pageLink(`/album/${track.albumId}?song=${encodeURIComponent(track.id)}`) : location.href,
                `${track.title} – ${track.artistName}`,
              )
            }
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.08] ring-1 ring-white/10 transition hover:bg-white/[0.16]"
          >
            <Share2 size={18} />
          </button>
        </div>
      </div>
    </div>
  )
}
