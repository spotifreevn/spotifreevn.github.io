import { FastForward, Gauge, Music, Pause, Play, Rewind, RotateCcw, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { activeBlock, lyricBlocks, parseLyrics, plainText, shiftLrc, stamp, toLrc, type LyricLine } from '../lib/lyrics'

type Mode = 'line' | 'word'
/** One press while syncing: a line / word got its time, or "hết lời" (the music plays on) was marked. */
type Step = { kind: 'tap'; target: number; time: number } | { kind: 'break'; time: number }

/**
 * "Canh nhịp lời": paste the words, play the song, press Space whenever the singer starts a line
 * (or each word). Enter marks where the singing stops for dạo nhạc / the ending. Backspace undoes.
 */
export function LyricsSync({
  audioUrl,
  initial,
  onDone,
  onClose,
}: {
  audioUrl: string
  initial: string
  onDone: (lrc: string) => void
  onClose: () => void
}) {
  const [phase, setPhase] = useState<'text' | 'sync' | 'review'>('text')
  const [text, setText] = useState(() => (initial.trim() ? plainText(initial) : ''))
  const [mode, setMode] = useState<Mode>('line')
  const [rate, setRate] = useState(1)
  /** People press a little after they hear the word: moves every time earlier by this much. */
  const [delay, setDelay] = useState(0.15)
  const [steps, setSteps] = useState<Step[]>([])
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const audio = useRef<HTMLAudioElement>(null)

  const lines = useMemo(
    () =>
      text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    [text],
  )
  /** What gets a time, in order: lines, or every word of every line. */
  const targets = useMemo(
    () =>
      mode === 'line'
        ? lines.map((_, i) => ({ line: i, word: -1 }))
        : lines.flatMap((l, i) => l.split(/\s+/).map((_, k) => ({ line: i, word: k }))),
    [lines, mode],
  )
  const taps = steps.filter((s) => s.kind === 'tap')
  const cursor = taps.length
  const done = cursor >= targets.length

  const result = useMemo(() => buildLines(lines, targets, steps, mode, delay), [lines, targets, steps, mode, delay])
  const blocks = useMemo(() => lyricBlocks({ synced: true, lines: result }, audio.current?.duration || undefined), [result])
  const previewAt = phase === 'review' ? activeBlock(blocks, time) : -1

  // The song's position, every frame while it plays.
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const tick = () => {
      setTime(audio.current?.currentTime ?? 0)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  useEffect(() => {
    if (audio.current) audio.current.playbackRate = rate
  }, [rate])

  const play = (from?: number) => {
    const a = audio.current
    if (!a) return
    if (from !== undefined) a.currentTime = Math.max(0, from)
    void a.play()
  }
  const toggle = () => (audio.current?.paused ? play() : audio.current?.pause())

  const tap = () => {
    const a = audio.current
    if (!a || done) return
    if (a.paused) return play()
    setSteps((s) => [...s, { kind: 'tap', target: cursor, time: a.currentTime }])
  }
  const markBreak = () => {
    const a = audio.current
    if (!a || !cursor || a.paused) return
    setSteps((s) => (s[s.length - 1]?.kind === 'break' ? s : [...s, { kind: 'break', time: a.currentTime }]))
  }
  const undo = () => {
    const last = steps[steps.length - 1]
    if (!last) return
    setSteps((s) => s.slice(0, -1))
    // Back a little to press it again, but not before the press that stays (times only go forward).
    const before = steps[steps.length - 2]?.time ?? 0
    play(Math.max(before + 0.05, last.time - 3))
  }

  // Keys while syncing. Captured first, so the Studio dialog underneath doesn't react (Esc closes only this).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        audio.current?.pause()
        return onClose()
      }
      if (phase !== 'sync' || e.repeat) return
      const act = { ' ': tap, Enter: markBreak, ArrowDown: markBreak, Backspace: undo, p: toggle, P: toggle }[e.key]
      if (!act) return
      e.preventDefault()
      e.stopImmediatePropagation()
      act()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const current = targets[cursor]
  const lineNow = current?.line ?? lines.length - 1

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-label="Canh nhịp lời"
    >
      <div className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-elevated ring-1 ring-white/10">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
          <h2 className="text-lg leading-[1.25] font-bold">Canh nhịp lời</h2>
          <button aria-label="Đóng" onClick={onClose} className="rounded-full p-2 text-subdued hover:text-white">
            <X size={20} />
          </button>
        </div>
        <audio
          ref={audio}
          src={audioUrl}
          preload="auto"
          onPlay={() => setPlaying(true)}
          onPause={() => {
            setPlaying(false)
            setTime(audio.current?.currentTime ?? 0)
          }}
          onEnded={() => setPlaying(false)}
        />

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {phase === 'text' && (
            <div className="space-y-4">
              <p className="text-sm text-subdued">
                Dán lời bài hát, mỗi câu một dòng (không cần mốc thời gian). Sau đó bài hát phát, bạn bấm <Key>Space</Key> ngay lúc ca sĩ
                bắt đầu hát câu tiếp theo (không phải lúc hát xong câu).
              </p>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={10}
                autoFocus
                className="w-full resize-y rounded-2xl bg-black/30 p-3 text-[15px] leading-relaxed ring-1 ring-white/10 outline-none focus:ring-white/30"
                placeholder={'Câu hát thứ nhất\nCâu hát thứ hai\n…'}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <Choice
                  active={mode === 'line'}
                  onClick={() => setMode('line')}
                  title="Theo câu"
                  text="Bấm 1 lần mỗi câu. lúc ca sĩ bắt đầu hát câu đó. Cả câu sáng lên cùng lúc."
                />
                <Choice
                  active={mode === 'word'}
                  onClick={() => setMode('word')}
                  title="Theo từng chữ"
                  text="Bấm mỗi chữ: đúng nhịp ca sĩ, chỗ ngân, chỗ ngắt hơi. Nên bật tốc độ 0.75×."
                />
              </div>
            </div>
          )}

          {phase === 'sync' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2 text-sm text-subdued">
                <span>
                  {mode === 'line' ? 'Câu' : 'Chữ'} {Math.min(cursor + 1, targets.length)}/{targets.length}
                </span>
                <span>•</span>
                <span className="tabular-nums">{stamp(time)}</span>
              </div>
              <div className="min-h-40 rounded-2xl bg-black/30 p-5">
                {lines[lineNow - 1] && <p className="mb-2 truncate text-white/30">{lines[lineNow - 1]}</p>}
                {!done && (
                  <p className="mb-1 text-xs font-bold tracking-wide text-accent uppercase">
                    Bấm Space ngay khi ca sĩ bắt đầu hát {mode === 'line' ? 'câu' : 'chữ'} này
                  </p>
                )}
                <p className="text-2xl leading-[1.35] font-bold md:text-3xl">
                  {done ? (
                    <span className="text-accent">Đã canh hết lời. Bấm Enter khi nhạc lời cuối dứt, rồi bấm Xong.</span>
                  ) : mode === 'line' ? (
                    <span>{lines[lineNow]}</span>
                  ) : (
                    lines[lineNow].split(/\s+/).map((w, k) => (
                      <span
                        key={k}
                        className={k < current!.word ? 'text-white' : k === current!.word ? 'text-accent underline' : 'text-white/40'}
                      >
                        {w}{' '}
                      </span>
                    ))
                  )}
                </p>
                {lines[lineNow + 1] && <p className="mt-2 truncate text-white/40">{lines[lineNow + 1]}</p>}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <BigButton onClick={tap} primary disabled={done}>
                  Nhịp <Key>Space</Key>
                </BigButton>
                <BigButton onClick={markBreak} disabled={!cursor}>
                  <Music size={16} /> Hết lời <Key>Enter</Key>
                </BigButton>
                <BigButton onClick={undo} disabled={!steps.length}>
                  <RotateCcw size={16} /> Lùi <Key>⌫</Key>
                </BigButton>
                <BigButton onClick={toggle}>
                  {playing ? <Pause size={16} /> : <Play size={16} />} {playing ? 'Tạm dừng' : 'Phát'} <Key>P</Key>
                </BigButton>
              </div>
              <p className="text-xs text-subdued">
                <b>Hết lời</b>: bấm khi ca sĩ ngừng hát để nhạc dạo (giữa bài, hoặc sau câu cuối). Đoạn dạo đầu, dạo giữa dài và kết bài
                cũng được tự nhận theo khoảng không có lời.
              </p>
            </div>
          )}

          {phase === 'review' && (
            <div className="space-y-4">
              <label className="flex flex-wrap items-center gap-3 text-sm">
                <Gauge size={16} className="text-subdued" />
                Bù độ trễ khi bấm: <b className="tabular-nums">{delay.toFixed(2)} giây</b>
                <input
                  type="range"
                  min={0}
                  max={0.5}
                  step={0.05}
                  value={delay}
                  onChange={(e) => setDelay(Number(e.target.value))}
                  className="w-40 accent-[var(--color-accent)]"
                />
              </label>
              <p className="text-xs text-subdued">Bấm một câu để nghe thử từ đó. Lời sáng lên đúng lúc thì bấm "Dùng lời này".</p>
              <ol className="space-y-1">
                {blocks.map((b, i) => (
                  <li key={i}>
                    <button
                      onClick={() => play(b.start - 1.5)}
                      className={`flex w-full gap-3 rounded-lg px-2 py-1 text-left hover:bg-white/[0.06] ${i === previewAt ? 'bg-white/10 text-accent' : ''}`}
                    >
                      <span className="w-16 shrink-0 text-subdued tabular-nums">{stamp(b.start)}</span>
                      <span className={b.kind === 'gap' ? 'text-subdued' : ''}>
                        {b.kind === 'gap' ? `♪ ${b.part === 'intro' ? 'Dạo đầu' : b.part === 'outro' ? 'Kết bài' : 'Dạo nhạc'}` : b.text}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-3">
          <label className="flex items-center gap-2 text-sm text-subdued">
            Tốc độ
            <select value={rate} onChange={(e) => setRate(Number(e.target.value))} className="rounded-lg bg-black/30 px-2 py-1 text-white">
              <option value={1}>1×</option>
              <option value={0.75}>0.75×</option>
              <option value={0.5}>0.5×</option>
            </select>
          </label>
          <div className="flex gap-2">
            {phase === 'text' && (
              <button
                disabled={!lines.length}
                onClick={() => {
                  setSteps([])
                  setPhase('sync')
                  play(0)
                }}
                className="bg-brand rounded-full px-5 py-2.5 font-bold text-on-accent disabled:opacity-40"
              >
                Bắt đầu canh nhịp
              </button>
            )}
            {phase === 'sync' && (
              <>
                <button onClick={() => setPhase('text')} className="rounded-full px-4 py-2.5 font-bold text-subdued hover:text-white">
                  Sửa lời
                </button>
                <button
                  disabled={!done}
                  onClick={() => {
                    audio.current?.pause()
                    setPhase('review')
                  }}
                  className="bg-brand rounded-full px-5 py-2.5 font-bold text-on-accent disabled:opacity-40"
                >
                  Xong
                </button>
              </>
            )}
            {phase === 'review' && (
              <>
                <button
                  onClick={() => {
                    audio.current?.pause()
                    setPhase('sync')
                  }}
                  className="rounded-full px-4 py-2.5 font-bold text-subdued hover:text-white"
                >
                  Quay lại
                </button>
                <button
                  onClick={() => {
                    audio.current?.pause()
                    onDone(toLrc(result))
                  }}
                  className="bg-brand rounded-full px-5 py-2.5 font-bold text-on-accent"
                >
                  Dùng lời này
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** The presses → timed lines (and empty lines where the singing stops). */
export function buildLines(
  lines: string[],
  targets: { line: number; word: number }[],
  steps: Step[],
  mode: Mode,
  delay: number,
): LyricLine[] {
  const at = (t: number) => Math.max(0, t - delay)
  const out: LyricLine[] = []
  let last = -1
  const lineTimes: number[] = []
  const words: { time: number; text: string }[][] = lines.map(() => [])
  for (const s of steps) {
    // Times only go forward (a press after "Lùi" can't land before the one it follows).
    const time = Math.max(at(s.time), last + 0.01)
    last = time
    if (s.kind === 'break') {
      out.push({ time, text: '' })
      continue
    }
    const t = targets[s.target]
    if (!t) continue
    if (mode === 'line') lineTimes[t.line] = time
    else {
      if (t.word === 0) lineTimes[t.line] = time
      words[t.line].push({ time, text: lines[t.line].split(/\s+/)[t.word] })
    }
  }
  lines.forEach((text, i) => {
    if (lineTimes[i] === undefined) return
    out.push({ time: lineTimes[i], text, ...(mode === 'word' ? { words: words[i] } : {}) })
  })
  return out.sort((a, b) => a.time! - b.time!)
}

function Choice({ active, onClick, title, text }: { active: boolean; onClick: () => void; title: string; text: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-2xl p-3 text-left ring-1 transition ${active ? 'bg-white/10 ring-[var(--color-accent)]' : 'ring-white/10 hover:bg-white/[0.05]'}`}
    >
      <span className="block font-bold">{title}</span>
      <span className="block text-xs text-subdued">{text}</span>
    </button>
  )
}

function BigButton({
  onClick,
  primary,
  disabled,
  children,
}: {
  onClick: () => void
  primary?: boolean
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex h-14 items-center justify-center gap-2 rounded-2xl font-bold transition disabled:opacity-40 ${
        primary ? 'bg-brand text-on-accent active:scale-95' : 'bg-white/[0.08] hover:bg-white/[0.14]'
      }`}
    >
      {children}
    </button>
  )
}

function Key({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md bg-black/30 px-1.5 py-0.5 text-[11px] font-semibold">{children}</kbd>
}

export function SmallButton({
  children,
  onClick,
  disabled,
  pressed,
}: {
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={pressed}
      className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold ring-1 ring-white/10 transition disabled:opacity-40 ${
        pressed ? 'bg-white/20' : 'bg-white/[0.08] hover:bg-white/15'
      }`}
    >
      {children}
    </button>
  )
}

export const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

/** Plays the song with the lyrics as they stand in the box, and moves them all earlier or later. */
export function LyricsPreview({
  audioUrl,
  value,
  onChange,
  onClose,
}: {
  audioUrl: string
  value: string
  onChange: (v: string) => void
  onClose: () => void
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [moved, setMoved] = useState(0)
  const [duration, setDuration] = useState<number>()
  const blocks = useMemo(() => lyricBlocks(parseLyrics(value), duration), [value, duration])
  const now = activeBlock(blocks, time + 0.1)

  useEffect(() => {
    if (!playing) return
    let raf = 0
    const tick = () => {
      setTime(audio.current?.currentTime ?? 0)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  const shift = (d: number) => {
    onChange(shiftLrc(value, d))
    setMoved((m) => Math.round((m + d) * 100) / 100)
  }
  const show = (i: number) => {
    const b = blocks[i]
    if (!b) return '\u00a0'
    if (b.kind === 'line') return b.text
    return b.part === 'intro' ? '♪ Dạo đầu' : b.part === 'outro' ? '♪ Kết bài' : '♪ Dạo nhạc'
  }
  const seconds = (d: number) => `${d > 0 ? '+' : ''}${d.toLocaleString('vi-VN')} giây`

  return (
    <div className="mt-3 space-y-3 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-bold">Nghe thử & chỉnh lệch</p>
        <button type="button" onClick={onClose} aria-label="Đóng" className="text-subdued hover:text-white">
          <X size={16} />
        </button>
      </div>
      <div className="rounded-xl bg-black/30 px-4 py-3" aria-live="off">
        <p className="truncate text-sm text-white/35">{now > 0 ? show(now - 1) : '\u00a0'}</p>
        <p className="line-clamp-2 text-xl leading-[1.35] font-bold" data-preview-line>
          {now >= 0 ? show(now) : '\u00a0'}
        </p>
        <p className="truncate text-sm text-white/35">{show(now + 1)}</p>
      </div>
      <audio
        ref={audio}
        src={audioUrl}
        controls
        preload="metadata"
        className="w-full"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onSeeked={() => setTime(audio.current?.currentTime ?? 0)}
        onLoadedMetadata={() => setDuration(audio.current?.duration || undefined)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <SmallButton onClick={() => shift(-1)}>
          <Rewind size={16} /> Sớm hơn 1 giây
        </SmallButton>
        <SmallButton onClick={() => shift(-0.2)}>Sớm hơn 0,2</SmallButton>
        <SmallButton onClick={() => shift(0.2)}>Trễ hơn 0,2</SmallButton>
        <SmallButton onClick={() => shift(1)}>
          Trễ hơn 1 giây <FastForward size={16} />
        </SmallButton>
        {moved !== 0 && <span className="text-sm text-subdued">Đã dời cả bài {seconds(moved)}</span>}
      </div>
      <p className="text-xs text-subdued">
        Lời hiện <b>trước</b> tiếng hát thì bấm <b>Trễ hơn</b>; hiện <b>sau</b> tiếng hát thì bấm <b>Sớm hơn</b>. Mọi câu dời cùng lúc. Lệch
        từng câu khác nhau thì bấm "Canh nhịp lại".
      </p>
    </div>
  )
}
