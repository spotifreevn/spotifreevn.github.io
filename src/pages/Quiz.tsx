import { Check, Flame, Headphones, Play, RotateCcw, Share2, Trophy, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { Cover } from '../components/Cover'
import { pageLink } from '../components/LibraryMenu'
import { Equalizer } from '../components/TrackList'
import { featuredArtists, tracks as catalogTracks, tracksByArtist } from '../data/catalog'
import { copyText } from '../lib/clipboard'
import { useCoverColor } from '../lib/color'
import { formatNumber, normalize } from '../lib/format'
import { t } from '../lib/i18n'
import { supabase } from '../lib/supabase'
import { useAuth } from '../store/auth'
import { useLibrary } from '../store/library'
import { askToSignUp, usePlayer, useProgress } from '../store/player'
import { useSettings } from '../store/settings'
import { getTrack } from '../store/tracks'
import { toast } from '../store/ui'
import type { CoverSpec, Track } from '../types'
import { playTrack } from './Track'

/** Questions in a game, and seconds of music in each. */
const ROUNDS = 10
const LISTEN = 12
const BEST_KEY = 'spotifree-quiz-best'

interface Source {
  id: string
  name: string
  tracks: Track[]
  cover?: CoverSpec
}
interface Round {
  answer: Track
  options: Track[]
}
interface Result {
  track: Track
  right: boolean
  points: number
  seconds: number | null
}

const shuffle = <T,>(list: T[]) => {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Songs that can be a question: playable, allowed, one per title (no "which of these two versions?"). */
function playable(list: Track[]) {
  const explicitOk = useSettings.getState().explicit
  const seen = new Set<string>()
  return list.filter((tk) => {
    if (!tk.src || tk.local || (tk.explicit && !explicitOk)) return false
    const key = normalize(tk.title.replace(/\s*[([].*?[)\]]/g, ''))
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function makeRounds(pool: Track[]): Round[] {
  const songs = shuffle(pool)
  return songs.slice(0, ROUNDS).map((answer) => ({
    answer,
    options: shuffle([answer, ...shuffle(songs.filter((x) => x.id !== answer.id)).slice(0, 3)]),
  }))
}

/** A title without "(feat. …)": the guest's name would give the answer away. */
const bareTitle = (title: string) => title.replace(/\s*[([](feat|ft|với|cùng)\.?\s[^)\]]*[)\]]/gi, '').trim() || title

const readBest = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

/** Points for an answer: up to 1000 the faster it comes, plus 50 a song for a run of right answers (up to 250). */
const score = (seconds: number, streak: number) => Math.round(1000 - 800 * Math.min(1, seconds / LISTEN)) + Math.min(streak, 5) * 50

/**
 * "Đoán tên bài hát": twelve seconds from somewhere in a song, four titles, one is right. The quicker the
 * answer the more it scores; right answers in a row add a bonus. All Vietnamese music, liked songs or one artist.
 */
export default function QuizPage() {
  const liked = useLibrary((s) => s.liked)
  const sources = useMemo<Source[]>(() => {
    const vn = playable(catalogTracks.filter((tk) => tk.id.startsWith('db-')))
    const mine = playable(liked.map((l) => getTrack(l.id)).filter((x): x is Track => !!x))
    const list: Source[] = [{ id: 'vn', name: t('Nhạc Việt'), tracks: vn }]
    if (mine.length >= 4) list.push({ id: 'liked', name: t('Bài hát đã thích'), tracks: mine })
    for (const a of featuredArtists) {
      const songs = playable(tracksByArtist(a.id))
      if (songs.length >= 6) list.push({ id: `artist:${a.id}`, name: a.name, tracks: songs, cover: a.cover })
      if (list.length >= 10) break
    }
    return list.filter((s) => s.tracks.length >= 4)
  }, [liked])

  const [sourceId, setSourceId] = useState('vn')
  const source = sources.find((s) => s.id === sourceId) ?? sources[0]
  const [game, setGame] = useState<{ rounds: Round[]; source: Source; best: number } | null>(null)
  const [best, setBest] = useState(readBest)
  const resume = useRef(false)

  // The main player was playing: it pauses for the game and picks up again when you leave.
  useEffect(
    () => () => {
      if (resume.current && !useProgress.getState().isPlaying) usePlayer.getState().toggle()
    },
    [],
  )

  const start = (s: Source) => {
    if (supabase && !useAuth.getState().user) return askToSignUp()
    if (useProgress.getState().isPlaying) {
      resume.current = true
      usePlayer.getState().toggle()
    }
    setGame({ rounds: makeRounds(s.tracks), source: s, best: readBest()[s.id] ?? 0 })
  }

  const finish = (s: Source, total: number) => {
    const now = readBest()
    if (total > (now[s.id] ?? 0)) {
      now[s.id] = total
      localStorage.setItem(BEST_KEY, JSON.stringify(now))
    }
    setBest(now)
  }

  return (
    <div className="px-4 pt-20 pb-12 md:px-7">
      {!source ? (
        <p className="text-subdued">{t('Chưa đủ bài hát để chơi.')}</p>
      ) : game ? (
        <Game
          key={game.rounds.map((r) => r.answer.id).join()}
          source={game.source}
          rounds={game.rounds}
          best={game.best}
          onFinish={finish}
          onAgain={() => start(game.source)}
          onMenu={() => setGame(null)}
        />
      ) : (
        <Start sources={sources} source={source} best={best} onPick={setSourceId} onStart={() => start(source)} />
      )}
    </div>
  )
}

function Start({
  sources,
  source,
  best,
  onPick,
  onStart,
}: {
  sources: Source[]
  source: Source
  best: Record<string, number>
  onPick: (id: string) => void
  onStart: () => void
}) {
  return (
    <section className="lg-wash-card grain quiz-card relative isolate mx-auto max-w-3xl overflow-hidden rounded-[28px] p-6 ring-1 ring-white/[0.07] md:p-10">
      <div className="quiz-glow" aria-hidden />
      <div className="flex w-fit items-center gap-2 rounded-full bg-black/30 px-3 py-1 text-[11px] font-bold tracking-[0.16em] text-white/85 uppercase backdrop-blur">
        <Headphones size={13} className="text-accent" /> {t('Trò chơi')}
      </div>
      <h1 className="mt-4 text-[34px] leading-[1.25] font-black tracking-[-0.01em] text-balance md:text-5xl">
        {t('Đoán tên')} <span className="text-brand">{t('bài hát')}</span>
      </h1>
      <p className="mt-3 max-w-xl text-white/75">
        {t(
          'Nghe {0} giây một đoạn bất kỳ trong bài, chọn đúng tên trong 4 đáp án. Càng nhanh càng nhiều điểm, đúng liên tiếp được thưởng thêm.',
          LISTEN,
        )}
      </p>

      <h2 className="mt-8 mb-3 text-sm font-bold tracking-[0.14em] text-subdued uppercase">{t('Chơi với')}</h2>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('Chơi với')}>
        {sources.map((s) => (
          <button
            key={s.id}
            role="radio"
            aria-checked={s.id === source.id}
            onClick={() => onPick(s.id)}
            className={`flex h-11 items-center gap-2 rounded-full pr-4 text-sm font-bold whitespace-nowrap transition ${s.cover ? 'pl-1.5' : 'pl-4'} ${
              s.id === source.id ? 'bg-accent text-on-accent' : 'bg-white/[0.08] text-white/85 ring-1 ring-white/10 hover:bg-white/[0.14]'
            }`}
          >
            {s.cover && <Cover spec={s.cover} round className="h-8 w-8" />}
            {s.name}
          </button>
        ))}
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-4">
        <button
          onClick={onStart}
          className="bg-brand flex items-center gap-2 rounded-full py-3.5 pr-7 pl-6 text-base font-bold text-on-accent shadow-glow transition hover:scale-[1.04] hover:brightness-110 active:scale-95"
        >
          <Play size={20} fill="currentColor" /> {t('Bắt đầu')}
        </button>
        <span className="text-sm text-white/70">
          {t('{0} bài', source.tracks.length)}
          {!!best[source.id] && (
            <>
              {' • '}
              <Trophy size={14} className="-mt-0.5 inline text-accent" /> {t('Kỷ lục {0} điểm', formatNumber(best[source.id]))}
            </>
          )}
        </span>
      </div>
    </section>
  )
}

function Game({
  source,
  rounds,
  best,
  onFinish,
  onAgain,
  onMenu,
}: {
  source: Source
  rounds: Round[]
  best: number
  onFinish: (s: Source, total: number) => void
  onAgain: () => void
  onMenu: () => void
}) {
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<'loading' | 'listen' | 'reveal' | 'end'>('loading')
  const [picked, setPicked] = useState<string | null>(null)
  const [results, setResults] = useState<Result[]>([])
  const [streak, setStreak] = useState(0)
  const audio = useRef<HTMLAudioElement>(null)
  const startedAt = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const answerRef = useRef<(id: string | null) => void>(() => undefined)
  const round = rounds[index]
  const total = results.reduce((n, r) => n + r.points, 0)
  const color = useCoverColor(round?.answer.cover)

  // Each question: load the song, jump somewhere in its middle, and play.
  useEffect(() => {
    const a = audio.current
    if (!a || !round) return
    setPhase('loading')
    setPicked(null)
    const p = usePlayer.getState()
    a.volume = p.muted ? 0 : p.volume || 0.7
    a.src = round.answer.src
    const onMeta = () => {
      const d = isFinite(a.duration) ? a.duration : 0
      a.currentTime = d > LISTEN + 20 ? d * (0.22 + Math.random() * 0.43) : 0
      void a.play().catch(() => undefined)
    }
    const onPlaying = () => {
      if (startedAt.current) return
      startedAt.current = performance.now()
      setPhase('listen')
      timer.current = setTimeout(() => answerRef.current(null), LISTEN * 1000)
    }
    startedAt.current = 0
    a.addEventListener('loadedmetadata', onMeta, { once: true })
    a.addEventListener('playing', onPlaying)
    return () => {
      a.removeEventListener('loadedmetadata', onMeta)
      a.removeEventListener('playing', onPlaying)
      clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  useEffect(() => () => audio.current?.pause(), [])

  const answer = useCallback(
    (id: string | null) => {
      if (!round || !startedAt.current || picked !== null) return
      clearTimeout(timer.current)
      const seconds = (performance.now() - startedAt.current) / 1000
      const right = id === round.answer.id
      const points = right ? score(seconds, streak) : 0
      setPicked(id ?? '')
      setStreak(right ? streak + 1 : 0)
      setResults((r) => [...r, { track: round.answer, right, points, seconds: id ? seconds : null }])
      setPhase('reveal')
      // The song plays on a little while the answer shows, then fades out.
      const a = audio.current
      if (a && a.paused) void a.play().catch(() => undefined)
    },
    [round, picked, streak],
  )
  answerRef.current = answer

  const next = useCallback(() => {
    if (index + 1 >= rounds.length) {
      audio.current?.pause()
      setPhase('end')
      onFinish(
        source,
        results.reduce((n, r) => n + r.points, 0),
      )
    } else setIndex(index + 1)
  }, [index, rounds.length, onFinish, source, results])

  // Keys: 1–4 answer, Enter goes on. Space doesn't reach the main player (it would start the music under the game).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, textarea')) return
      if (e.code === 'Space') {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      const n = Number(e.key)
      if (phase === 'listen' && n >= 1 && n <= 4 && round) answer(round.options[n - 1].id)
      else if (phase === 'reveal' && e.key === 'Enter') {
        e.preventDefault()
        next()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [phase, round, answer, next])

  if (phase === 'end') return <End source={source} results={results} best={best} onAgain={onAgain} onMenu={onMenu} />

  const last = results[results.length - 1]
  const revealed = phase === 'reveal'
  return (
    <section
      className="lg-wash-card grain quiz-card relative isolate mx-auto max-w-3xl overflow-hidden rounded-[28px] p-5 ring-1 ring-white/[0.07] md:p-8"
      style={{ ['--wash' as string]: color, '--quiz': color } as CSSProperties}
    >
      <div className="quiz-glow" aria-hidden />
      <audio ref={audio} preload="auto" />
      <div className="flex items-center justify-between gap-3 text-sm font-bold">
        <span className="rounded-full bg-black/30 px-3 py-1 tabular-nums backdrop-blur">{t('Câu {0}/{1}', index + 1, rounds.length)}</span>
        <span className="flex items-center gap-3">
          {streak >= 2 && (
            <span key={streak} className="quiz-pop flex items-center gap-1 text-accent">
              <Flame size={16} /> {t('{0} câu liền', streak)}
            </span>
          )}
          <span className="tabular-nums">{t('{0} điểm', formatNumber(total))}</span>
        </span>
      </div>

      {/* ---- what's playing: a ring counting down, the cover once answered ---- */}
      <div className="my-7 flex flex-col items-center">
        <div className="relative h-44 w-44 md:h-52 md:w-52">
          <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden>
            <circle cx="50" cy="50" r="46" fill="none" stroke="white" strokeOpacity="0.1" strokeWidth="4" />
            <circle
              key={index}
              cx="50"
              cy="50"
              r="46"
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth="4"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="100"
              className="quiz-count"
              data-run={phase === 'listen' || undefined}
              style={{ animationDuration: `${LISTEN}s` }}
            />
          </svg>
          <div className="absolute inset-[10px] overflow-hidden rounded-full bg-black/35 ring-1 ring-white/10">
            {revealed ? (
              <Cover key={round.answer.id} spec={round.answer.cover} className="quiz-pop h-full w-full" />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-white/80">
                {phase === 'loading' ? (
                  <span className="text-sm">{t('Đang tải…')}</span>
                ) : (
                  <span className="scale-[2.2]">
                    <Equalizer />
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="mt-4 h-14 text-center" aria-live="polite">
          {revealed && last && (
            <div className="quiz-pop">
              <div className={`text-lg font-extrabold ${last.right ? 'text-accent' : 'text-[#ff7a7a]'}`}>
                {last.right ? t('Chính xác! +{0}', formatNumber(last.points)) : last.seconds === null ? t('Hết giờ!') : t('Chưa đúng rồi')}
              </div>
              <div className="text-sm text-white/75">
                {round.answer.title} • {round.answer.artistName}
              </div>
            </div>
          )}
          {phase === 'listen' && <div className="text-sm text-white/70">{t('Bài gì đây? Bấm hoặc nhấn phím 1–4')}</div>}
        </div>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        {round.options.map((o, i) => {
          const isAnswer = o.id === round.answer.id
          const chosen = picked === o.id
          return (
            <button
              key={o.id}
              disabled={phase !== 'listen'}
              onClick={() => answer(o.id)}
              className={`group flex min-h-14 items-center gap-3 rounded-2xl px-4 py-3 text-left font-bold ring-1 transition ${
                revealed && isAnswer
                  ? 'bg-accent text-on-accent ring-transparent'
                  : revealed && chosen
                    ? 'bg-[#ff5f5f]/25 text-white ring-[#ff7a7a]/60'
                    : revealed
                      ? 'bg-black/20 text-white/45 ring-white/[0.06]'
                      : 'bg-black/25 text-white ring-white/10 enabled:hover:bg-black/40 enabled:hover:ring-white/30 disabled:opacity-60'
              }`}
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs tabular-nums ${revealed && isAnswer ? 'bg-black/15' : 'bg-white/10'}`}
              >
                {revealed && isAnswer ? <Check size={15} /> : revealed && chosen ? <X size={15} /> : i + 1}
              </span>
              <span className="min-w-0 leading-snug">{bareTitle(o.title)}</span>
            </button>
          )
        })}
      </div>

      <div className="mt-6 flex min-h-11 items-center justify-between gap-3">
        <button onClick={onMenu} className="text-sm font-bold text-subdued transition hover:text-white">
          {t('Thoát')}
        </button>
        {revealed && (
          <button
            onClick={next}
            className="bg-brand quiz-pop rounded-full px-6 py-3 text-sm font-bold text-on-accent shadow-glow transition hover:brightness-110"
          >
            {index + 1 >= rounds.length ? t('Xem kết quả') : t('Câu tiếp')}
          </button>
        )}
      </div>
    </section>
  )
}

function End({
  source,
  results,
  best,
  onAgain,
  onMenu,
}: {
  source: Source
  results: Result[]
  best: number
  onAgain: () => void
  onMenu: () => void
}) {
  const total = results.reduce((n, r) => n + r.points, 0)
  const right = results.filter((r) => r.right).length
  const record = total > 0 && total > best
  const verdict =
    right === results.length
      ? t('Tai vàng! Không sót bài nào.')
      : right >= results.length * 0.7
        ? t('Fan cứng thật sự!')
        : right >= results.length * 0.4
          ? t('Khá lắm, nghe thêm chút nữa là thuộc hết.')
          : t('Nghe nhiều hơn rồi quay lại phục thù nhé!')

  const share = async () => {
    const text = t(
      'Mình được {0} điểm ({1}/{2} câu) trò Đoán tên bài hát "{3}" trên Spotifree. Thử xem bạn được bao nhiêu:',
      formatNumber(total),
      right,
      results.length,
      source.name,
    )
    toast((await copyText(`${text} ${pageLink('/quiz')}`)) ? t('Đã sao chép, dán để khoe bạn bè') : t('Không sao chép được'))
  }

  return (
    <section className="lg-wash-card grain quiz-card relative isolate mx-auto max-w-3xl overflow-hidden rounded-[28px] p-6 ring-1 ring-white/[0.07] md:p-10">
      <div className="quiz-glow" aria-hidden />
      <div className="text-center">
        <div className="flex justify-center">
          <span className="quiz-pop flex h-16 w-16 items-center justify-center rounded-full bg-accent text-on-accent shadow-glow">
            <Trophy size={30} />
          </span>
        </div>
        {record && <div className="quiz-pop mt-4 text-sm font-extrabold tracking-[0.14em] text-accent uppercase">{t('Kỷ lục mới!')}</div>}
        <div className="mt-2 text-6xl leading-[1.25] font-black tracking-[-0.01em] tabular-nums">{formatNumber(total)}</div>
        <div className="text-white/75">{t('điểm • {0}/{1} câu đúng • {2}', right, results.length, source.name)}</div>
        <p className="mt-2 font-bold">{verdict}</p>
      </div>

      <ol className="mt-7 space-y-1.5">
        {results.map((r, i) => (
          <li key={i}>
            <button
              onClick={() => playTrack(r.track)}
              title={t('Nghe cả bài')}
              className="group flex w-full items-center gap-3 rounded-2xl bg-black/20 p-2 pr-4 text-left ring-1 ring-white/[0.06] transition hover:bg-black/35"
            >
              <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                <Cover spec={r.track.cover} className="h-full w-full" />
                <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                  <Play size={14} fill="currentColor" />
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{r.track.title}</span>
                <span className="block truncate text-xs text-subdued">{r.track.artistName}</span>
              </span>
              <span className={`text-sm font-bold tabular-nums ${r.right ? 'text-accent' : 'text-white/40'}`}>
                {r.right ? `+${formatNumber(r.points)}` : r.seconds === null ? t('Hết giờ') : t('Sai')}
              </span>
            </button>
          </li>
        ))}
      </ol>

      <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
        <button
          onClick={onAgain}
          className="bg-brand flex items-center gap-2 rounded-full py-3 pr-6 pl-5 text-sm font-bold text-on-accent shadow-glow transition hover:brightness-110"
        >
          <RotateCcw size={17} /> {t('Chơi lại')}
        </button>
        <button
          onClick={() => void share()}
          className="flex items-center gap-2 rounded-full bg-white/[0.08] px-5 py-3 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/[0.14]"
        >
          <Share2 size={17} /> {t('Khoe điểm')}
        </button>
        <button onClick={onMenu} className="rounded-full px-4 py-3 text-sm font-bold text-subdued transition hover:text-white">
          {t('Chọn chủ đề khác')}
        </button>
      </div>
      <p className="mt-5 text-center text-xs text-subdued">
        <Link to="/" className="hover:text-white hover:underline">
          {t('Về Trang chủ')}
        </Link>
      </p>
    </section>
  )
}
