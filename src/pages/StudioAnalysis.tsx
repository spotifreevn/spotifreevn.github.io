import { AudioWaveform, Check, Copy, Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { analyseAudio, camelotCode, keyName } from '../lib/analysis'
import { supabase, type DbSong } from '../lib/supabase'

/** One-time setup: the column songs.analysis (also in supabase/setup.sql). */
export const ANALYSIS_SQL = 'alter table public.songs add column if not exists analysis jsonb;'

/** Analyse an uploaded song and store the result with it. Quietly does nothing if that fails. */
export async function analyseAndStore(songId: string, source: string | Blob) {
  try {
    const analysis = await analyseAudio(source)
    const { error } = await supabase!.from('songs').update({ analysis }).eq('id', songId)
    return !error
  } catch {
    return false
  }
}

/**
 * Studio → Phân tích âm nhạc: tempo, key and energy of every song, for Hòa trộn
 * thông minh (smart crossfades and Tự động phát picks). New uploads are analysed
 * on their own; this card catches up the rest.
 */
export function AnalysisPanel({ songs, onDone }: { songs: DbSong[]; onDone: () => Promise<void> }) {
  const [run, setRun] = useState<{ i: number; n: number; title: string } | null>(null)
  const [failed, setFailed] = useState(0)
  const [copied, setCopied] = useState(false)
  const stop = useRef(false)
  if (!songs.length) return null
  // select('*') returns the column (null when empty) once it exists.
  const hasColumn = songs.some((s) => 'analysis' in s)
  // Songs analysed before loudness was measured are done again, for "Cân bằng âm lượng".
  const todo = songs.filter((s) => !s.analysis || (s.analysis as { db?: number }).db === undefined)
  const done = songs.length - todo.length
  const last = songs.find((s) => s.analysis && todo.indexOf(s) < 0) as (DbSong & { analysis: { bpm: number; key: number } }) | undefined

  const start = async () => {
    stop.current = false
    setFailed(0)
    let bad = 0
    for (let i = 0; i < todo.length && !stop.current; i++) {
      setRun({ i: i + 1, n: todo.length, title: todo[i].title })
      if (!(await analyseAndStore(todo[i].id, todo[i].audio_url))) bad++
    }
    setFailed(bad)
    setRun(null)
    await onDone()
  }

  return (
    <section className="mb-8 rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <span className="bg-brand flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-on-accent">
          <AudioWaveform size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold tracking-[-0.01em]">Phân tích âm nhạc</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-subdued">
            Nhận biết nhịp (BPM), tông và năng lượng của từng bài để Hòa trộn thông minh chọn bài hợp tông và chuyển bài mượt hơn. Bài mới
            tải lên được phân tích tự động.
          </p>
        </div>
        {hasColumn && (
          <div className="text-right text-sm">
            <div className="text-2xl font-black tabular-nums">
              {done}/{songs.length}
            </div>
            <div className="text-xs text-subdued">bài đã phân tích</div>
          </div>
        )}
      </div>

      {!hasColumn ? (
        <div className="mt-4 rounded-2xl bg-amber-300/[0.08] p-4 text-sm ring-1 ring-amber-300/25">
          <p className="font-semibold text-amber-200">Cần bật một lần trong Supabase</p>
          <p className="mt-1 leading-relaxed text-white/75">
            Mở Supabase → <b>SQL Editor</b> → dán dòng dưới đây → bấm <b>Run</b>. Sau đó bấm "Làm mới" ở trang này.
          </p>
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-black/40 p-2 pl-3 ring-1 ring-white/10">
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-white/90">{ANALYSIS_SQL}</code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(ANALYSIS_SQL)
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              }}
              className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-bold transition hover:bg-white/15"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Đã chép' : 'Chép'}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {run ? (
            <>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm">
                  <Loader2 size={15} className="animate-spin text-accent" />
                  <span className="truncate">
                    Đang phân tích {run.i}/{run.n}: <b>{run.title}</b>
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="bg-brand h-full rounded-full transition-[width] duration-500"
                    style={{ width: `${((run.i - 1) / run.n) * 100}%` }}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => (stop.current = true)}
                className="rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-white/15 transition hover:bg-white/10"
              >
                Dừng
              </button>
            </>
          ) : todo.length ? (
            <button
              type="button"
              onClick={() => void start()}
              className="bg-brand flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-on-accent shadow-glow transition hover:brightness-110"
            >
              <AudioWaveform size={16} /> Phân tích {todo.length} bài còn lại
            </button>
          ) : (
            <span className="flex items-center gap-2 text-sm font-semibold text-jade">
              <Check size={16} /> Tất cả bài hát đã được phân tích
              {last && (
                <span className="font-normal text-subdued">
                  (ví dụ: {last.title} · {keyName(last.analysis.key)} · {camelotCode(last.analysis.key)} · {last.analysis.bpm} BPM)
                </span>
              )}
            </span>
          )}
          {failed > 0 && !run && (
            <span className="text-sm text-amber-300">{failed} bài không phân tích được (file lỗi hoặc mạng chậm).</span>
          )}
        </div>
      )}
    </section>
  )
}
