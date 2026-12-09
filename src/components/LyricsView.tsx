import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react'
import { activeBlock, fetchLyrics, lyricBlocks, parseLyrics, type LyricBlock, type Lyrics } from '../lib/lyrics'
import { currentTime, usePlayer, useProgress } from '../store/player'
import type { Track } from '../types'
import { t } from '../lib/i18n'

/** How long after the last scroll by hand the lyrics go back to the line being sung. */
const BACK_AFTER = 3000

/** Lines that tilt by where they are in the box (scroll-driven animations): the drum of the full-screen lyrics. */
export const drumSupported = typeof CSS !== 'undefined' && CSS.supports('animation-timeline', 'view()')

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
  // A touch ahead, so a line lights up as it's sung rather than just after.
  const active = activeBlock(blocks, time + 0.1)
  const listRef = useRef<HTMLDivElement>(null)
  /**
   * Reading by hand (wheel, finger, Page Up/Down…): every line comes into full focus and the view stays
   * where it's put. A moment after the last scroll it glides back to the line being sung.
   */
  const [browsing, setBrowsing] = useState(false)
  const shown = useRef(false)
  const drum = big && !!scroller && drumSupported

  useEffect(() => {
    let timer = 0
    const mark = () => {
      setBrowsing(true)
      clearTimeout(timer)
      timer = window.setTimeout(() => setBrowsing(false), BACK_AFTER)
    }
    const keys = new Set(['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End'])
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (keys.has(e.key) && !e.ctrlKey && !e.metaKey && !el?.closest('input, textarea, select, [contenteditable]')) mark()
    }
    window.addEventListener('wheel', mark, { passive: true })
    window.addEventListener('touchmove', mark, { passive: true })
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('wheel', mark)
      window.removeEventListener('touchmove', mark)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  /**
   * Follow the song: when the line changes, and when reading by hand stops. Runs before the browser draws,
   * so the jump of the view and the glide that hides it land in the same frame (no flicker).
   */
  useLayoutEffect(() => {
    if (active < 0 || browsing) return
    const list = listRef.current
    const el = list?.querySelector<HTMLElement>(`[data-line="${active}"]`)
    const box = scroller?.current
    if (!list || !el) return
    const first = !shown.current
    shown.current = true
    const calm = reducedMotion()
    // The drum (full-screen player): the view rolls smoothly to the line and the drum turns with it (each
    // line's tilt follows its place in the box, see .lyr-drum). Measured without the tilt, which moves lines.
    if (drum && box) {
      let y = el.offsetHeight / 2
      for (let n: HTMLElement | null = el; n && n !== box; n = n.offsetParent as HTMLElement | null) y += n.offsetTop
      box.scrollTo({ top: y - box.clientHeight / 2, behavior: first || calm ? 'auto' : 'smooth' })
      return
    }
    // How far the view has to move to put the line in the middle.
    const line = el.getBoundingClientRect()
    const top = box ? box.getBoundingClientRect().top : 0
    const height = box ? box.clientHeight : window.innerHeight
    const delta = line.top - top - (height - line.height) / 2
    // Far away (opening the player, back from reading by hand, a jump in the song): just glide the view there.
    if (first || calm || Math.abs(delta) > height * 0.6) {
      const behavior = first || calm ? 'auto' : 'smooth'
      if (box) box.scrollBy({ top: delta, behavior })
      else el.scrollIntoView({ block: 'center', behavior })
      return
    }
    // The next line: jump the view, then let each line nearby glide from where it was to its new place, the
    // line being sung first and the ones after it a moment later each, so the lyrics flow up like a ribbon
    // instead of moving as one block. Only `transform` moves (the graphics card does it).
    const near = [...list.querySelectorAll<HTMLElement>('[data-line]')].filter((x) => Math.abs(Number(x.dataset.line) - active) <= 6)
    const before = near.map((x) => x.getBoundingClientRect().top)
    // A glide still under way stops where it is (measured above), and the new one starts from there.
    list.getAnimations({ subtree: true }).forEach((a) => a.id === GLIDE && a.cancel())
    if (box) box.scrollBy({ top: delta, behavior: 'auto' })
    else el.scrollIntoView({ block: 'center', behavior: 'auto' })
    near.forEach((x, k) => {
      const dy = before[k] - x.getBoundingClientRect().top
      if (Math.abs(dy) < 1) return
      const glide = x.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], {
        duration: 900,
        delay: Math.max(0, Number(x.dataset.line) - active + 1) * 38,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        fill: 'backwards',
      })
      glide.id = GLIDE
    })
  }, [active, scroller, browsing, drum])

  const jump = useCallback((tk: number) => {
    setBrowsing(false)
    usePlayer.getState().seek(tk)
  }, [])

  return (
    <div ref={listRef} className={`lyr ${big ? 'relative space-y-3' : 'max-w-3xl space-y-2'}`} data-browsing={browsing || undefined}>
      {blocks.map((b, i) => {
        const on = i === active
        return b.kind === 'gap' ? (
          <Dots key={i} index={i} on={on} progress={on ? (time - b.start) / (b.end - b.start) : 0} block={b} jump={jump} />
        ) : (
          <Line
            key={i}
            index={i}
            block={b}
            // How far from the line being sung (−3…3): the further, the fainter (see .lyr-line).
            dist={Math.max(-3, Math.min(3, active < 0 ? i + 1 : i - active))}
            // Only the line being sung needs the time; the others then skip redrawing while it plays.
            time={on ? time : -1}
            playing={on && playing}
            big={big}
            jump={jump}
          />
        )
      })}
    </div>
  )
}

const GLIDE = 'lyr-glide'

type LineBlock = Extract<LyricBlock, { kind: 'line' }>
type GapBlock = Extract<LyricBlock, { kind: 'gap' }>

/**
 * One line. Being sung: lyrics timed word by word fill as each word is sung; other lines light up whole in
 * one quick sweep from left to right (an entrance, not a guess at when each word is sung), with a thin bar
 * under them running for as long as the line lasts.
 */
const Line = memo(function Line({
  index,
  block: b,
  dist,
  time,
  playing,
  big,
  jump,
}: {
  index: number
  block: LineBlock
  dist: number
  time: number
  playing: boolean
  big: boolean
  jump: (t: number) => void
}) {
  const on = dist === 0
  return (
    <button
      data-line={index}
      data-dist={dist}
      onClick={() => jump(b.start)}
      aria-current={on ? 'true' : undefined}
      className={`lyr-line relative block w-fit max-w-full pb-2.5 text-left leading-[1.35] font-bold tracking-[-0.01em] ${big ? 'text-3xl xl:text-[40px]' : 'text-2xl md:text-[32px]'}`}
    >
      {!on ? (
        b.text
      ) : b.timed ? (
        b.words.map((w, k) => (
          <Fragment key={k}>
            <Word text={w.text} progress={(time - w.start) / (w.end - w.start)} />
            {k < b.words.length - 1 && ' '}
          </Fragment>
        ))
      ) : (
        <span className="lyr-sheen">{b.text}</span>
      )}
      {on && <Thread start={b.start} end={b.end} time={time} playing={playing} />}
    </button>
  )
})

/** A word lighting up from left to right as it's sung, with a soft edge; the word being sung lifts a little. */
function Word({ text, progress }: { text: string; progress: number }) {
  const q = Math.min(1, Math.max(0, progress))
  const p = Math.round(q * 116 - 8)
  return (
    <span
      className="lyr-word bg-clip-text text-transparent"
      data-singing={q > 0 && q < 1 ? '' : undefined}
      style={{ backgroundImage: `linear-gradient(90deg, #fff ${p - 8}%, rgba(255,255,255,0.4) ${p + 8}%)` }}
    >
      {text}
    </span>
  )
}

/**
 * The thin bar under the line being sung: it fills for as long as the line lasts. The graphics card runs it
 * (one animation, not a redraw per frame); it's only put back in step when it drifts or the song jumps.
 */
function Thread({ start, end, time, playing }: { start: number; end: number; time: number; playing: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const run = useRef<Animation | null>(null)
  const length = Math.max(1, (end - start) * 1000)
  useEffect(() => {
    const el = ref.current
    if (!el || reducedMotion()) return
    const a = el.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: length, fill: 'both' })
    a.pause()
    run.current = a
    return () => {
      a.cancel()
      run.current = null
    }
  }, [length])
  useEffect(() => {
    const a = run.current
    if (!a) return
    const want = Math.min(length, Math.max(0, (time - start) * 1000))
    if (Math.abs(Number(a.currentTime ?? 0) - want) > 300) a.currentTime = want
    // play() at the end would start it over.
    if (playing && Number(a.currentTime ?? 0) < length - 1) a.play()
    else a.pause()
  }, [time, playing, start, length])
  return (
    <span className="lyr-thread" aria-hidden>
      <span ref={ref} className="lyr-thread-fill" />
    </span>
  )
}

/** Intro, dạo nhạc, outro: three dots that fill one after another until the singing starts again. */
const Dots = memo(function Dots({
  index,
  on,
  progress,
  block,
  jump,
}: {
  index: number
  on: boolean
  progress: number
  block: GapBlock
  jump: (t: number) => void
}) {
  const label = block.part === 'intro' ? t('Dạo đầu') : block.part === 'outro' ? t('Kết bài') : t('Dạo nhạc')
  const p = Math.min(1, Math.max(0, progress))
  return (
    <button
      data-line={index}
      data-on={on || undefined}
      onClick={() => jump(block.start)}
      aria-label={label}
      title={label}
      aria-current={on ? 'true' : undefined}
      className="lyr-gap flex items-center gap-3 py-3"
    >
      <span className="lyr-dots flex items-center gap-2">
        {[0, 1, 2].map((k) => (
          <span key={k} className="lyr-dot" style={{ '--fill': on ? Math.min(1, Math.max(0, p * 3 - k)) : 0 } as CSSProperties} />
        ))}
      </span>
      <span className="lyr-gap-label text-sm font-semibold">{label}</span>
    </button>
  )
})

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
