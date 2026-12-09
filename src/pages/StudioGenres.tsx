import { Check, Copy, KeyRound, Loader2, Sparkles, Tags, X } from 'lucide-react'
import { useRef, useState } from 'react'
import functionCode from '../../supabase/functions/genre-ai/index.ts?raw'
import { VN_GENRES } from '../data/catalog'
import { GENRE_BATCH, GENRES_SQL, GenreAiNotReady, GenresColumnMissing, classifyAndSave, songGenres, suggestGenres } from '../lib/genreAi'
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
 * A song's genres: several can be chosen, the first one is the main genre. With `songId`, "AI gợi ý"
 * adds the AI's picks (nothing is saved until the form is).
 */
export function GenresInput({
  value,
  onChange,
  songId,
  aiReady = true,
}: {
  value: string[]
  onChange: (v: string[]) => void
  songId?: string
  aiReady?: boolean
}) {
  const [asking, setAsking] = useState(false)
  const [suggested, setSuggested] = useState<string[]>([])
  const remove = (id: string) => onChange(value.filter((g) => g !== id))
  const makeMain = (id: string) => onChange([id, ...value.filter((g) => g !== id)])
  const suggest = async () => {
    if (!songId) return
    setAsking(true)
    try {
      const picks = await suggestGenres(songId)
      const added = picks.filter((g) => !value.includes(g))
      setSuggested(added)
      if (added.length) onChange([...value, ...added])
      toast(added.length ? `AI thêm ${added.length} thể loại. Bấm Lưu để giữ.` : 'AI không thấy thêm thể loại nào phù hợp.')
    } catch (err) {
      toast(
        err instanceof GenreAiNotReady ? 'AI thể loại chưa bật: xem mục "Thể loại bằng AI" ở đầu Studio.' : (err as Error).message,
        undefined,
        6000,
      )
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
              className={`flex items-center gap-1 rounded-full py-1 pr-1 pl-3 text-[13px] font-semibold ring-1 ${
                i === 0 ? 'bg-accent/15 text-white ring-accent/40' : 'bg-white/[0.06] ring-white/10'
              }`}
            >
              {i > 0 ? (
                <button type="button" onClick={() => makeMain(id)} title="Đặt làm thể loại chính" className="hover:underline">
                  {genreName.get(id) ?? id}
                </button>
              ) : (
                <span>{genreName.get(id) ?? id}</span>
              )}
              {i === 0 && <span className="text-[11px] font-bold text-accent">chính</span>}
              {suggested.includes(id) && <Sparkles size={12} className="text-accent" aria-label="AI gợi ý" />}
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
        {songId && aiReady && (
          <button
            type="button"
            onClick={() => void suggest()}
            disabled={asking}
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-white/[0.06] px-3.5 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/10 disabled:opacity-60"
          >
            {asking ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} className="text-accent" />} AI gợi ý
          </button>
        )}
      </div>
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

function SetupSteps({ missing }: { missing: string[] }) {
  const notDeployed = missing.includes('genre-ai')
  const link = 'font-semibold text-accent underline-offset-2 hover:underline'
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(functionCode)
      toast('Đã sao chép mã hàm genre-ai')
    } catch {
      toast('Không sao chép được, mở file trên GitHub để chép')
    }
  }
  return (
    <div className="mt-4 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/[0.08]">
      <p className="flex items-center gap-2 text-sm font-bold">
        <KeyRound size={16} className="text-accent" /> Cần bật một lần: AI Claude
      </p>
      <p className="mt-1 text-xs leading-relaxed text-subdued">
        {notDeployed
          ? 'Studio hỏi AI qua hàm genre-ai trên Supabase. Hàm này chưa có.'
          : 'Hàm genre-ai đã chạy nhưng còn thiếu khóa ANTHROPIC_API_KEY.'}{' '}
        Khóa chỉ nằm trong Supabase, ứng dụng và người nghe không thấy được.
      </p>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed">
        <li>
          Vào{' '}
          <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className={link}>
            console.anthropic.com
          </a>{' '}
          → đăng nhập → <b>Billing</b>: nạp ít tiền (vài USD là đủ cho hàng nghìn bài) → <b>API Keys</b> → <b>Create Key</b> → chép khóa.
        </li>
        <li>
          <b>Supabase</b> → Edge Functions → Secrets: thêm <code>ANTHROPIC_API_KEY</code> với khóa vừa chép.
        </li>
        <li>
          <b>Supabase</b> → Edge Functions → Deploy a new function → Via Editor → đặt tên <code>genre-ai</code>, dán mã hàm → Deploy.
        </li>
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void copy()}
          className="flex items-center gap-2 rounded-full bg-white/[0.06] px-4 py-2 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/10"
        >
          <Copy size={15} /> Sao chép mã hàm
        </button>
        <a
          href="https://github.com/spotifreevn/spotifreevn.github.io/blob/main/supabase/functions/genre-ai/index.ts"
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-white/10 transition hover:bg-white/10"
        >
          Xem mã trên GitHub
        </a>
      </div>
    </div>
  )
}

/**
 * Studio → Thể loại bằng AI: every song sorted into its genres (several each). New uploads are sorted on
 * their own; this card catches up the rest. Genres an admin chose are kept.
 */
export function GenreAiPanel({ songs, onDone }: { songs: DbSong[]; onDone: () => Promise<void> }) {
  const [run, setRun] = useState<{ i: number; n: number } | null>(null)
  const [missing, setMissing] = useState<string[] | null>(null)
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
    setMissing(null)
    let changed = 0
    let error: string | undefined
    for (let i = 0; i < todo.length && !stop.current; i += GENRE_BATCH) {
      setRun({ i: Math.min(i + GENRE_BATCH, todo.length), n: todo.length })
      try {
        changed += await classifyAndSave(todo.slice(i, i + GENRE_BATCH).map((s) => s.id))
      } catch (err) {
        if (err instanceof GenreAiNotReady) setMissing(err.missing)
        else if (err instanceof GenresColumnMissing) setNoColumn(true)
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
          <h2 className="text-lg leading-[1.3] font-extrabold tracking-[-0.01em]">Thể loại bằng AI</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-subdued">
            AI Claude đọc tên bài, nghệ sĩ, album, lời bài hát và nhịp/năng lượng của bài rồi xếp mỗi bài vào một hay nhiều thể loại. Thể
            loại bạn đã chọn được giữ nguyên, AI chỉ thêm. Bài mới tải lên được xếp tự động.
          </p>
        </div>
        {hasColumn && (
          <div className="text-right text-sm">
            <div className="text-2xl font-black tabular-nums">
              {done}/{songs.length}
            </div>
            <div className="text-xs text-subdued">bài AI đã xếp</div>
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
                      AI đang xếp thể loại: {run.i}/{run.n} bài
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
                <Check size={16} /> AI đã xếp thể loại cho tất cả bài hát
                <span className="font-normal text-subdued">({multi} bài có nhiều thể loại)</span>
              </span>
            )}
            {result && !run && !result.error && result.changed > 0 && (
              <span className="text-sm text-subdued">Đã thêm thể loại cho {result.changed} bài. Tải lại trang nghe nhạc (F5) để thấy.</span>
            )}
            {result?.error && !run && <span className="text-sm text-amber-300">{result.error}</span>}
          </div>
          {missing && <SetupSteps missing={missing} />}
        </>
      )}
    </section>
  )
}
