import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { activeBlock, fetchLyrics, lyricBlocks, parseLyrics, type Lyrics } from '../lib/lyrics'
import { currentTime, usePlayer, useProgress } from '../store/player'
import type { Track } from '../types'
import { t } from '../lib/i18n'

const reducedMotion = () => document.documentElement.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches

export type LoadedLyrics = { id: string; lyrics: Lyrics | null; error?: boolean }

/** The track's lyrics once loaded (null while loading, or with no track). */
export function useLyrics(track: Track | undefined) {
  const [loaded, setLoaded] = useState<LoadedLyrics | null>(null)
  useEffect(() => {
    if (!track) return
    let live = true
    fetchLyrics(track)
      .then((text) => live && setLoaded({ id: track.id, lyrics: text ? parseLyrics(text) : null }))
      .catch(() => live && setLoaded({ id: track.id, lyrics: null, error: true }))
    return () => {
      live = false
    }
  }, [track])
  return loaded?.id === track?.id ? loaded : null
}

/**
 * Synced lyrics: the line being sung lights up (word by word when the lyrics time each word), the view
 * follows it, and a line jumps the song there. `big`: the full-screen player's size; `scroller`: the box
 * that scrolls (the page otherwise).
 */
export function SyncedLyrics({
  lyrics,
  big = false,
  scroller,
}: {
  lyrics: Lyrics
  big?: boolean
  scroller?: RefObject<HTMLElement | null>
}) {
  const duration = useProgress((s) => s.duration)
  const blocks = useMemo(() => lyricBlocks(lyrics, duration || undefined), [lyrics, duration])
  const time = useSmoothTime()
  const { seek } = usePlayer.getState()
  // A touch ahead, so a line lights up as it's sung rather than just after.
  const active = activeBlock(blocks, time + 0.1)
  const listRef = useRef<HTMLDivElement>(null)
  /** Scrolled by hand recently: don't pull the view back to the song for a moment. */
  const userScrolled = useRef(0)

  useEffect(() => {
    const mark = () => (userScrolled.current = Date.now())
    window.addEventListener('wheel', mark, { passive: true })
    window.addEventListener('touchmove', mark, { passive: true })
    return () => {
      window.removeEventListener('wheel', mark)
      window.removeEventListener('touchmove', mark)
    }
  }, [])

  useEffect(() => {
    if (active < 0 || Date.now() - userScrolled.current < 4000) return
    const el = listRef.current?.querySelector<HTMLElement>(`[data-line="${active}"]`)
    const box = scroller?.current
    if (!el) return
    const behavior = reducedMotion() ? 'auto' : 'smooth'
    // In a box: only that box scrolls (scrollIntoView would move everything around it too).
    if (box) {
      const line = el.getBoundingClientRect()
      const view = box.getBoundingClientRect()
      box.scrollTo({ top: box.scrollTop + line.top - view.top - (box.clientHeight - line.height) / 2, behavior })
    } else el.scrollIntoView({ block: 'center', behavior })
  }, [active, scroller])

  const jump = (tk: number) => {
    userScrolled.current = 0
    seek(tk)
  }

  return (
    <div ref={listRef} className={big ? 'relative space-y-3' : 'max-w-3xl space-y-2'}>
      {blocks.map((b, i) =>
        b.kind === 'gap' ? (
          <Dots
            key={i}
            index={i}
            active={i === active}
            progress={(time - b.start) / (b.end - b.start)}
            part={b.part}
            onClick={() => jump(b.start)}
          />
        ) : (
          <button
            key={i}
            data-line={i}
            onClick={() => jump(b.start)}
            aria-current={i === active ? 'true' : undefined}
            className={`block text-left leading-[1.35] font-bold tracking-[-0.01em] transition-colors duration-300 hover:text-white ${big ? 'text-3xl xl:text-[40px]' : 'text-2xl md:text-[32px]'} ${
              i === active ? '' : i < active ? 'text-white/45' : 'text-white/30'
            }`}
          >
            {/* Only lines timed word by word fill as they're sung: a guess would run ahead of or behind the singer. */}
            {i === active && b.timed
              ? b.words.map((w, k) => (
                  <span key={k}>
                    <Word text={w.text} progress={(time - w.start) / (w.end - w.start)} />
                    {k < b.words.length - 1 && ' '}
                  </span>
                ))
              : b.text}
          </button>
        ),
      )}
    </div>
  )
}

/** A word lighting up from left to right as it's sung. */
function Word({ text, progress }: { text: string; progress: number }) {
  const p = Math.round(Math.min(1, Math.max(0, progress)) * 100)
  return (
    <span
      className="bg-clip-text text-transparent"
      style={{ backgroundImage: `linear-gradient(90deg, #fff ${p}%, rgba(255,255,255,0.38) ${p}%)` }}
    >
      {text}
    </span>
  )
}

/** Intro, dạo nhạc, outro: three dots that fill until the singing starts again. */
function Dots({
  index,
  active,
  progress,
  part,
  onClick,
}: {
  index: number
  active: boolean
  progress: number
  part: 'intro' | 'break' | 'outro'
  onClick: () => void
}) {
  const label = part === 'intro' ? t('Dạo đầu') : part === 'outro' ? t('Kết bài') : t('Dạo nhạc')
  const p = Math.min(1, Math.max(0, progress))
  return (
    <button
      data-line={index}
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-current={active ? 'true' : undefined}
      className={`flex items-center gap-2.5 py-2 transition-all duration-300 ${active ? 'scale-110' : 'opacity-40'}`}
    >
      {[0, 1, 2].map((k) => {
        const fill = active ? Math.min(1, Math.max(0, p * 3 - k)) : 0
        return (
          <span
            key={k}
            className="h-3.5 w-3.5 rounded-full md:h-4 md:w-4"
            style={{ background: `rgba(255,255,255,${0.3 + 0.7 * fill})`, transform: `scale(${0.85 + 0.25 * fill})` }}
          />
        )
      })}
      {active && <span className="ml-1 text-sm font-semibold text-white/60">{label}</span>}
    </button>
  )
}

/** The song's position, updated every frame while it plays (words fill smoothly). */
function useSmoothTime() {
  const coarse = useProgress((s) => s.currentTime)
  const playing = useProgress((s) => s.isPlaying)
  const [tk, setT] = useState(currentTime)
  useEffect(() => {
    if (!playing) return setT(currentTime())
    let raf = 0
    const tick = () => {
      setT(currentTime())
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, coarse])
  return playing ? tk : coarse
}
