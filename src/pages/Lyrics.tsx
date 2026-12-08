import { MicVocal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { artistNames } from '../components/ArtistLinks'
import { useCoverColor } from '../lib/color'
import { activeBlock, fetchLyrics, lyricBlocks, parseLyrics, songUuid, type Lyrics } from '../lib/lyrics'
import { currentTime, usePlayer, useProgress } from '../store/player'
import { useTrack } from '../store/tracks'

const reducedMotion = () => document.documentElement.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches

type Loaded = { id: string; lyrics: Lyrics | null; error?: boolean }

/** "Lời bài hát": the playing song's lyrics; synced ones follow the song and a line jumps there. */
export default function LyricsPage() {
  const currentId = usePlayer((s) => s.currentId)
  const track = useTrack(currentId)
  const color = useCoverColor(track?.cover)
  const [loaded, setLoaded] = useState<Loaded | null>(null)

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

  const current = loaded?.id === track?.id ? loaded : null

  return (
    <div
      className="min-h-full px-6 pt-20 pb-16 md:px-10"
      style={{ background: `linear-gradient(to bottom, color-mix(in srgb, ${color} 55%, transparent), transparent 70%)` }}
    >
      {!track ? (
        <Empty title="Chưa phát bài nào" text="Chọn một bài hát, lời bài hát sẽ hiện ở đây." />
      ) : (
        <>
          <div className="mb-10">
            <div className="text-[13px] font-bold tracking-wide text-white/70 uppercase">Lời bài hát</div>
            <h1 className="mt-1 text-2xl leading-[1.25] font-extrabold tracking-[-0.01em] md:text-3xl">{track.title}</h1>
            <div className="mt-1 text-white/70">{artistNames(track)}</div>
          </div>
          {!current ? (
            songUuid(track) && <div className="text-white/60">Đang tải lời bài hát…</div>
          ) : current.error ? (
            <Empty title="Không tải được lời bài hát" text="Kiểm tra kết nối mạng rồi thử lại." />
          ) : !current.lyrics || !current.lyrics.lines.length ? (
            <Empty
              title="Bài này chưa có lời"
              text={track.local ? 'Bài từ máy bạn không có lời trong Spotifree.' : 'Lời bài hát được quản trị viên thêm trong Studio.'}
            />
          ) : current.lyrics.synced ? (
            <SyncedLyrics lyrics={current.lyrics} />
          ) : (
            <div className="max-w-3xl space-y-1 text-2xl leading-[1.35] font-bold tracking-[-0.01em] text-white/90 md:text-[28px]">
              {current.lyrics.lines.map((l, i) => (l.text ? <p key={i}>{l.text}</p> : <div key={i} className="h-6" aria-hidden />))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function SyncedLyrics({ lyrics }: { lyrics: Lyrics }) {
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
    el?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [active])

  const jump = (t: number) => {
    userScrolled.current = 0
    seek(t)
  }

  return (
    <div ref={listRef} className="max-w-3xl space-y-2">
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
            className={`block text-left text-2xl leading-[1.35] font-bold tracking-[-0.01em] transition-colors duration-300 hover:text-white md:text-[32px] ${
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
  const label = part === 'intro' ? 'Dạo đầu' : part === 'outro' ? 'Kết bài' : 'Dạo nhạc'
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
  const [t, setT] = useState(currentTime)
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
  return playing ? t : coarse
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="mt-16 flex flex-col items-center text-center">
      <MicVocal size={44} className="text-white/50" />
      <h2 className="mt-4 text-xl leading-[1.25] font-bold">{title}</h2>
      <p className="mt-2 max-w-sm text-subdued">{text}</p>
    </div>
  )
}
