import { Check, Copy, Loader2, Sparkles, Star, Tags, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { VN_GENRES } from '../data/catalog'
import { GENRES_SQL, GenresColumnMissing, classifyAndSave, songGenres, suggestGenres } from '../lib/genreAuto'
import type { GenrePick } from '../lib/genreRules'
import type { DbSong } from '../lib/supabase'
import { toast } from '../store/ui'

const inputCls =
  'h-11 w-full rounded-xl bg-white/[0.04] px-4 text-[15px] text-white ring-1 ring-white/10 outline-none transition placeholder:text-white/30 hover:bg-white/[0.06] hover:ring-white/20 focus:bg-white/[0.06] focus:ring-2 focus:ring-accent/80 disabled:opacity-50'

const genreName = new Map(VN_GENRES.map((g) => [g.id, g.name]))

/** Genres grouped under their headings, in list order. */
const SECTIONS = VN_GENRES.reduce<[string, typeof VN_GENRES][]>((acc, g) => {
  const name = g.section ?? 'Khác'
  const last = acc[acc.length - 1]
  if (last?.[0] === name) last[1].push(g)
  else acc.push([name, [g]])
  return acc
}, [])

/**
 * A song's genres: several can be chosen, the first one is the main genre (the star picks another). With
 * `songId`, "Gợi ý" adds the guessed genres, saying why (nothing is saved until the form is).
 */
export function GenresInput({ value, onChange, songId }: { value: string[]; onChange: (v: string[]) => void; songId?: string }) {
  const [asking, setAsking] = useState(false)
  const [suggested, setSuggested] = useState<GenrePick[]>([])
  const remove = (id: string) => onChange(value.filter((g) => g !== id))
  const makeMain = (id: string) => onChange([id, ...value.filter((g) => g !== id)])
  const shownWhy = suggested.filter((p) => value.includes(p.id))
  const suggest = async () => {
    if (!songId) return
    setAsking(true)
    try {
      // Beyond what's in the form now (also after clearing it), not what was saved.
      const added = (await suggestGenres(songId, value)).filter((p) => !value.includes(p.id))
      setSuggested(added)
      if (added.length) onChange([...value, ...added.map((p) => p.id)])
      toast(
        added.length
          ? `Đã gợi ý ${added.length} thể loại${value.length ? '' : `, ${genreName.get(added[0].id) ?? added[0].id} là thể loại chính`}. Bấm Lưu để giữ.`
          : 'Chưa đoán được thể loại nào: bài chưa có trên Apple Music, chưa có lời hay chưa phân tích âm nhạc, và các bài khác của nghệ sĩ chưa có thể loại. Hãy chọn tay.',
        undefined,
        added.length ? 4000 : 7000,
      )
    } catch (err) {
      toast((err as Error).message, undefined, 6000)
    } finally {
      setAsking(false)
    }
  }
  return (
    <div>
      {value.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {value.map((id, i) => (
            <span
              key={id}
              className={`flex items-center gap-1 rounded-full py-1 pr-1 pl-1.5 text-[13px] font-semibold ring-1 ${
                i === 0 ? 'bg-accent/15 text-white ring-accent/40' : 'bg-white/[0.06] ring-white/10'
              }`}
            >
              <button
                type="button"
                onClick={() => i > 0 && makeMain(id)}
                aria-label={i === 0 ? `${genreName.get(id) ?? id} là thể loại chính` : `Đặt ${genreName.get(id) ?? id} làm thể loại chính`}
                title={i === 0 ? 'Thể loại chính' : 'Đặt làm thể loại chính'}
                aria-pressed={i === 0}
                className={`flex h-6 w-6 items-center justify-center rounded-full transition ${
                  i === 0 ? 'cursor-default text-accent' : 'text-white/40 hover:bg-white/10 hover:text-accent'
                }`}
              >
                <Star size={13} fill={i === 0 ? 'currentColor' : 'none'} />
              </button>
              <span>{genreName.get(id) ?? id}</span>
              {i === 0 && <span className="text-[11px] font-bold text-accent">chính</span>}
              {suggested.some((p) => p.id === id) && <Sparkles size={12} className="text-accent" aria-label="Được gợi ý" />}
              <button
                type="button"
                onClick={() => remove(id)}
                aria-label={`Bỏ ${genreName.get(id) ?? id}`}
                className="flex h-6 w-6 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <select
          value=""
          onChange={(e) => e.target.value && onChange([...value, e.target.value])}
          className={inputCls}
          aria-label="Thêm thể loại"
        >
          <option value="">{value.length ? '+ Thêm' : '— Chọn thể loại —'}</option>
          {SECTIONS.map(([section, list]) => (
            <optgroup key={section} label={section}>
              {list
                .filter((g) => !value.includes(g.id))
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        {songId && (
          <button
            type="button"
            onClick={() => void suggest()}
            disabled={asking}
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-white/[0.06] px-3.5 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/10 disabled:opacity-60"
          >
            {asking ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} className="text-accent" />} Gợi ý
          </button>
        )}
      </div>
      {shownWhy.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-white/55">
          {shownWhy.map((p) => (
            <li key={p.id} className="flex gap-1.5">
              <Sparkles size={11} className="mt-0.5 shrink-0 text-accent" />
              <span>
                <b className="font-semibold text-white/80">{genreName.get(p.id) ?? p.id}</b>: {p.why}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="mt-3 flex items-center gap-2 rounded-xl bg-black/40 p-2 pl-3 ring-1 ring-white/10">
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-white/90">{text}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
        className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-bold transition hover:bg-white/15"
      >
        {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Đã chép' : 'Chép'}
      </button>
    </div>
  )
}

/**
 * Studio → Tự xếp thể loại: every song sorted into its genres (several each), free (Apple Music's genre +
 * rules, see genreRules.ts). New uploads are sorted on their own; this card catches up the rest. Genres an
 * admin chose are kept.
 */
export function GenreAutoPanel({ songs, onDone }: { songs: DbSong[]; onDone: () => Promise<void> }) {
  const [run, setRun] = useState<{ i: number; n: number } | null>(null)
  const [noColumn, setNoColumn] = useState(false)
  const [result, setResult] = useState<{ changed: number; error?: string } | null>(null)
  const stop = useRef(false)
  if (!songs.length) return null
  // select('*') returns the columns (null when empty) once they exist.
  const hasColumn = !noColumn && songs.some((s) => 'genres' in s)
  const todo = songs.filter((s) => !s.genres_ai_at)
  const done = songs.length - todo.length
  const multi = songs.filter((s) => songGenres(s).length > 1).length

  const start = async () => {
    stop.current = false
    setResult(null)
    let changed = 0
    let error: string | undefined
    let i = 0
    setRun({ i, n: todo.length })
    // 20 at a time: each group is read from the database in one go, then looked at song by song.
    for (let from = 0; from < todo.length && !stop.current; from += 20) {
      try {
        changed += await classifyAndSave(
          todo.slice(from, from + 20).map((s) => s.id),
          () => setRun({ i: ++i, n: todo.length }),
          () => stop.current,
        )
      } catch (err) {
        if (err instanceof GenresColumnMissing) setNoColumn(true)
        else error = (err as Error).message
        break
      }
    }
    setRun(null)
    setResult({ changed, error })
    await onDone()
  }

  return (
    <section className="mb-8 rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <span className="bg-brand flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-on-accent">
          <Tags size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-[1.3] font-extrabold tracking-[-0.01em]">Tự xếp thể loại</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-subdued">
            Miễn phí, không cần khóa: dựa vào thể loại Apple Music ghi cho bài, tên bài, lời bài hát, năm phát hành và nhịp/năng lượng của
            bài để xếp mỗi bài vào một hay nhiều thể loại. Thể loại bạn đã chọn được giữ nguyên, chỉ thêm. Bài mới tải lên được xếp tự động.
          </p>
        </div>
        {hasColumn && (
          <div className="text-right text-sm">
            <div className="text-2xl font-black tabular-nums">
              {done}/{songs.length}
            </div>
            <div className="text-xs text-subdued">bài đã xếp</div>
          </div>
        )}
      </div>

      {!hasColumn ? (
        <div className="mt-4 rounded-2xl bg-amber-300/[0.08] p-4 text-sm ring-1 ring-amber-300/25">
          <p className="font-semibold text-amber-200">Cần bật một lần trong Supabase</p>
          <p className="mt-1 leading-relaxed text-white/75">
            Mở Supabase → <b>SQL Editor</b> → dán dòng dưới đây → bấm <b>Run</b>. Lệnh chỉ thêm cột mới, không đụng dữ liệu cũ. Sau đó bấm
            "Làm mới" ở trang này.
          </p>
          <CopyLine text={GENRES_SQL} />
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {run ? (
              <>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm">
                    <Loader2 size={15} className="animate-spin text-accent" />
                    <span>
                      Đang xếp thể loại: {run.i}/{run.n} bài (vài giây một bài)
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="bg-brand h-full rounded-full transition-[width] duration-500"
                      style={{ width: `${(run.i / run.n) * 100}%` }}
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
                <Sparkles size={16} /> Xếp thể loại cho {todo.length} bài
              </button>
            ) : (
              <span className="flex items-center gap-2 text-sm font-semibold text-jade">
                <Check size={16} /> Đã xếp thể loại cho tất cả bài hát
                <span className="font-normal text-subdued">({multi} bài có nhiều thể loại)</span>
              </span>
            )}
            {result && !run && !result.error && result.changed > 0 && (
              <span className="text-sm text-subdued">Đã thêm thể loại cho {result.changed} bài. Tải lại trang nghe nhạc (F5) để thấy.</span>
            )}
            {result?.error && !run && <span className="text-sm text-amber-300">{result.error}</span>}
          </div>
        </>
      )}
    </section>
  )
}
