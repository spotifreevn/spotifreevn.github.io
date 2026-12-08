import { MicVocal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { artistNames } from '../components/ArtistLinks'
import { useCoverColor } from '../lib/color'
import { activeLine, fetchLyrics, parseLyrics, songUuid, type Lyrics } from '../lib/lyrics'
import { usePlayer, useProgress } from '../store/player'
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
  const time = useProgress((s) => s.currentTime)
  const { seek } = usePlayer.getState()
  const lines = lyrics.lines
  // Slightly ahead: the progress updates a few times a second, the line should light up as it's sung.
  const active = useMemo(() => activeLine(lines, time + 0.3), [lines, time])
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

  return (
    <div ref={listRef} className="max-w-3xl space-y-2">
      {lines.map((l, i) => (
        <button
          key={i}
          data-line={i}
          onClick={() => {
            userScrolled.current = 0
            seek(l.time!)
          }}
          aria-current={i === active ? 'true' : undefined}
          className={`block text-left text-2xl leading-[1.35] font-bold tracking-[-0.01em] transition-colors duration-300 hover:text-white md:text-[32px] ${
            i === active ? 'text-white' : i < active ? 'text-white/45' : 'text-white/30'
          }`}
        >
          {l.text || '♪'}
        </button>
      ))}
    </div>
  )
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
