import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { activeBlock, fetchLyrics, lyricBlocks, parseLyrics, type LyricBlock, type Lyrics } from '../lib/lyrics'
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
  const playing = useProgress((s) => s.isPlaying)
  const blocks = useMemo(() => lyricBlocks(lyrics, duration || undefined), [lyrics, duration])
  const time = useLyricsTime(blocks)
  const { seek } = usePlayer.getState()
  // A touch ahead, so a line lights up as it's sung rather than just after.
  const active = activeBlock(blocks, time + 0.1)
  const listRef = useRef<HTMLDivElement>(null)
  /** Scrolled by hand recently: don't pull the view back to the song for a moment. */
  const userScrolled = useRef(0)
  /** Reading by hand: every line comes into focus until the view follows the song again. */
  const [browsing, setBrowsing] = useState(false)

  useEffect(() => {
    let timer = 0
    const mark = () => {
      userScrolled.current = Date.now()
      setBrowsing(true)
      clearTimeout(timer)
      timer = window.setTimeout(() => setBrowsing(false), 4000)
    }
    window.addEventListener('wheel', mark, { passive: true })
    window.addEventListener('touchmove', mark, { passive: true })
    return () => {
      clearTimeout(timer)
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
    setBrowsing(false)
    seek(tk)
  }

  return (
    <div ref={listRef} className={`lyr ${big ? 'relative space-y-3' : 'max-w-3xl space-y-2'}`} data-browsing={browsing || undefined}>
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
            // How far from the line being sung (−3…3): the further, the smaller and softer (see .lyr-line).
            data-dist={Math.max(-3, Math.min(3, active < 0 ? i + 1 : i - active))}
            onClick={() => jump(b.start)}
            aria-current={i === active ? 'true' : undefined}
            className={`lyr-line relative block w-fit max-w-full pb-1.5 text-left leading-[1.35] font-bold tracking-[-0.01em] ${big ? 'text-3xl xl:text-[40px]' : 'text-2xl md:text-[32px]'}`}
          >
            {i !== active ? (
              b.text
            ) : (
              <>
                {/* Only lines timed word by word fill as they're sung: a guess would run ahead of or behind the singer.
                    Other lines light up whole, their words rising in one after another. */}
                {b.words.map((w, k) => (
                  <span key={k}>
                    {b.timed ? (
                      <Word text={w.text} progress={(time - w.start) / (w.end - w.start)} delay={k} />
                    ) : (
                      <span className="lyr-in" style={{ animationDelay: `${k * 45}ms` }}>
                        {w.text}
                      </span>
                    )}
                    {k < b.words.length - 1 && ' '}
                  </span>
                ))}
                {/* Time left on this line: it runs out as the next one begins (both times are in the lyrics). A CSS
                    animation set to where the song is, so the graphics card runs it and the page isn't redrawn. */}
                <span
                  aria-hidden
                  className="lyr-bar bg-brand"
                  style={{
                    animationDuration: `${Math.max(0.1, (blocks[i + 1]?.start ?? b.end) - b.start)}s`,
                    animationDelay: `${-(time - b.start)}s`,
                    animationPlayState: playing ? 'running' : 'paused',
                  }}
                />
              </>
            )}
          </button>
        ),
      )}
    </div>
  )
}

/** A word lighting up from left to right as it's sung, with a soft edge; the word being sung lifts a little. */
function Word({ text, progress, delay }: { text: string; progress: number; delay: number }) {
  const q = Math.min(1, Math.max(0, progress))
  const p = Math.round(q * 116 - 8)
  return (
    <span className="lyr-in" style={{ animationDelay: `${delay * 45}ms` }}>
      <span
        className="lyr-word bg-clip-text text-transparent"
        data-singing={q > 0 && q < 1 ? '' : undefined}
        style={{ backgroundImage: `linear-gradient(90deg, #fff ${p - 8}%, rgba(255,255,255,0.38) ${p + 8}%)` }}
      >
        {text}
      </span>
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

/**
 * The song's position for the lyrics. Read every frame while the song plays, but the view only redraws
 * when something shows it: every frame while words fill or the dots of a break count down, otherwise when
 * the line changes (and twice a second, to keep the line's time bar in step). Redrawing on every frame
 * for nothing kept the browser busy and made the app slow to answer clicks.
 */
function useLyricsTime(blocks: LyricBlock[]) {
  const coarse = useProgress((s) => s.currentTime)
  const playing = useProgress((s) => s.isPlaying)
  const [tk, setT] = useState(currentTime)
  useEffect(() => {
    if (!playing) return setT(currentTime())
    let raf = 0
    const tick = () => {
      const now = currentTime()
      setT((prev) => {
        const at = activeBlock(blocks, now + 0.1)
        const b = blocks[at]
        const fine = !!b && (b.kind === 'gap' || b.timed)
        return fine || at !== activeBlock(blocks, prev + 0.1) || Math.abs(now - prev) > 0.5 ? now : prev
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, coarse, blocks])
  return playing ? tk : coarse
}
