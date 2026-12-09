import { Check, Loader2, Mic2, RotateCcw, ScanSearch, Sparkles, Undo2, Wand2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { artistDetails, fansLabel, imageFile, matchArtist, type Candidate } from '../lib/artistInfo'
import { viError } from '../lib/errors'
import { uploadFile } from '../lib/studio'
import { supabase, type DbArtist } from '../lib/supabase'

/**
 * Studio → Nghệ sĩ, filled in by itself: each artist is recognised (src/lib/artistInfo.ts) and gets a photo,
 * a wide photo for the top of their page, an "about" text and the verified tick. Only what's still empty is
 * filled: nothing typed or picked in Studio is replaced, and every change can be undone.
 */

const AUTO_KEY = 'spotifree-studio-auto'
const TRIED_KEY = 'spotifree-artist-tried'
/** Artists nothing was found for are looked up again after two weeks (or with "Tìm lại"). */
const AGAIN_AFTER = 14 * 864e5

function triedAt(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(TRIED_KEY) || '{}') as Record<string, number>
  } catch {
    return {}
  }
}
function markTried(id: string) {
  localStorage.setItem(TRIED_KEY, JSON.stringify({ ...triedAt(), [id]: Date.now() }))
}

const NAMESAKES = 'Có nhiều người cùng tên nên chưa điền để tránh nhầm. Bấm Sửa để tự chọn ảnh.'

/** No photo of their own, or nothing about them yet. */
export const incomplete = (a: DbArtist) => !a.image_url || !a.bio?.trim()

interface Undo {
  fields: ('image_url' | 'image_path' | 'banner_url' | 'banner_path' | 'bio' | 'verified')[]
  paths: string[]
}

type Step = 'wait' | 'busy' | 'done' | 'pick' | 'none' | 'error'
interface Row {
  id: string
  name: string
  step: Step
  msg?: string
  got?: string[]
  pic?: string | null
  cands?: Candidate[]
  undo?: Undo
}

/** Fills what this artist is missing from who they are on Deezer (`c`), Wikipedia and TheAudioDB. */
async function fillArtist(a: DbArtist, c: Candidate, titles: string[]) {
  const info = await artistDetails(a.name, c, titles)
  const fields: Partial<DbArtist> = {}
  const paths: string[] = []
  const got: string[] = []
  try {
    if (!a.image_url && info.picture) {
      const file = await imageFile(info.picture, a.name)
      if (file) {
        const up = await uploadFile('images', file)
        paths.push(up.path)
        Object.assign(fields, { image_url: up.url, image_path: up.path })
        got.push('Ảnh đại diện')
      }
    }
    if (!a.banner_url && info.banner) {
      const file = info.banner.copy ? await imageFile(info.banner.url, `${a.name} bia`) : null
      if (file) {
        const up = await uploadFile('images', file)
        paths.push(up.path)
        Object.assign(fields, { banner_url: up.url, banner_path: up.path })
      } else if (!info.banner.copy) Object.assign(fields, { banner_url: info.banner.url, banner_path: null })
      if (fields.banner_url) got.push('Ảnh bìa')
    }
    if (!a.bio?.trim() && info.bio) {
      fields.bio = info.bio
      got.push(info.bioFrom === 'wikipedia' ? 'Giới thiệu từ Wikipedia' : 'Giới thiệu')
    }
    if (!a.verified && got.length) {
      fields.verified = true
      got.push('Dấu xác minh')
    }
    if (got.length) {
      const { error } = await supabase!.from('artists').update(fields).eq('id', a.id)
      if (error) throw new Error(error.message)
    }
  } catch (err) {
    if (paths.length) await supabase!.storage.from('images').remove(paths)
    throw err
  }
  return {
    got,
    mixed: info.mixed,
    pic: (fields.image_url as string | undefined) ?? a.image_url ?? (info.mixed ? null : c.picture),
    undo: { fields: Object.keys(fields) as Undo['fields'], paths },
  }
}

export function ArtistAutoFill({
  artists,
  titlesOf,
  onSaved,
}: {
  artists: DbArtist[]
  /** Song titles of this artist on Spotifree, to tell namesakes apart. */
  titlesOf: (id: string) => string[]
  onSaved: () => Promise<void>
}) {
  const [rows, setRows] = useState<Row[]>([])
  const [running, setRunning] = useState(false)
  const [auto, setAuto] = useState(() => localStorage.getItem(AUTO_KEY) !== 'off')
  const stop = useRef(false)
  const latest = useRef(artists)
  latest.current = artists
  const started = useRef(false)

  const todo = artists.filter(incomplete)
  const update = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))

  const run = useCallback(
    async (list: DbArtist[]) => {
      if (!list.length) return
      stop.current = false
      setRunning(true)
      setRows((rs) => [
        ...list.map((a): Row => ({ id: a.id, name: a.name, step: 'wait', pic: a.image_url })),
        ...rs.filter((r) => !list.some((a) => a.id === r.id)),
      ])
      let changed = false
      for (const first of list) {
        if (stop.current) break
        const a = latest.current.find((x) => x.id === first.id) ?? first
        update(a.id, { step: 'busy' })
        try {
          const m = await matchArtist(a.name, titlesOf(a.id))
          markTried(a.id)
          if (m.sure) {
            const r = await fillArtist(a, m.sure, titlesOf(a.id))
            changed ||= r.got.length > 0
            update(
              a.id,
              r.got.length
                ? { step: 'done', ...r }
                : { step: 'none', pic: r.pic, msg: r.mixed ? NAMESAKES : 'Đã nhận ra, nhưng chưa có thêm gì để điền' },
            )
          } else if (m.candidates.length) update(a.id, { step: 'pick', cands: m.candidates })
          else update(a.id, { step: 'none', msg: 'Không tìm thấy nghệ sĩ này' })
        } catch (err) {
          update(a.id, { step: 'error', msg: viError(err) })
        }
      }
      setRows((rs) => rs.filter((r) => r.step !== 'wait'))
      setRunning(false)
      if (changed) await onSaved()
    },
    [titlesOf, onSaved],
  )

  // "Tự động hoàn toàn": artists added since the last visit (e.g. by Nhập hàng loạt) are filled on opening.
  useEffect(() => {
    if (started.current || !auto || !artists.length) return
    const tried = triedAt()
    const fresh = artists.filter((a) => incomplete(a) && !(Date.now() - (tried[a.id] ?? 0) < AGAIN_AFTER))
    if (!fresh.length) return
    const t = setTimeout(() => {
      started.current = true
      void run(fresh)
    }, 1200)
    return () => clearTimeout(t)
  }, [auto, artists, run])

  useEffect(() => () => void (stop.current = true), [])

  const pick = async (row: Row, c: Candidate) => {
    const a = latest.current.find((x) => x.id === row.id)
    if (!a) return
    update(row.id, { step: 'busy' })
    try {
      const r = await fillArtist(a, c, titlesOf(a.id))
      update(
        row.id,
        r.got.length
          ? { step: 'done', ...r }
          : { step: 'none', pic: r.pic, msg: r.mixed ? NAMESAKES : 'Nghệ sĩ đã có đủ, không có gì mới để điền' },
      )
      if (r.got.length) await onSaved()
    } catch (err) {
      update(row.id, { step: 'error', msg: viError(err) })
    }
  }

  const undo = async (row: Row) => {
    if (!row.undo) return
    update(row.id, { step: 'busy' })
    const back: Record<string, null | boolean> = {}
    for (const f of row.undo.fields) back[f] = f === 'verified' ? false : null
    const { error } = await supabase!.from('artists').update(back).eq('id', row.id)
    if (error) return update(row.id, { step: 'error', msg: viError(error.message) })
    if (row.undo.paths.length) await supabase!.storage.from('images').remove(row.undo.paths)
    update(row.id, { step: 'none', got: undefined, undo: undefined, pic: null, msg: 'Đã hoàn tác' })
    await onSaved()
  }

  const done = rows.filter((r) => r.step !== 'wait' && r.step !== 'busy').length
  const busy = rows.find((r) => r.step === 'busy')

  return (
    <section className="mb-6 rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <span className="bg-brand flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-on-accent">
          <Sparkles size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold tracking-[-0.01em]">Tự động hoàn thiện nghệ sĩ</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-subdued">
            Studio tự nhận ra từng nghệ sĩ, Việt Nam hay quốc tế, từ gạo cội đến Gen Z và người mới, dựa vào tên và các bài hát của họ, rồi
            điền ảnh đại diện, ảnh bìa, giới thiệu và dấu xác minh. Chỉ điền chỗ còn trống, không thay những gì bạn đã nhập.
          </p>
        </div>
        <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[0.04] py-2 pr-2 pl-3.5 ring-1 ring-white/[0.08]">
          <span className="text-sm leading-tight">
            <b className="block">Tự động hoàn toàn</b>
            <span className="text-xs text-subdued">Tự điền nghệ sĩ mới khi mở mục này</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={auto}
            onChange={(e) => {
              setAuto(e.target.checked)
              localStorage.setItem(AUTO_KEY, e.target.checked ? 'on' : 'off')
            }}
            className="peer sr-only"
          />
          <span
            aria-hidden
            className="relative h-6 w-11 shrink-0 rounded-full bg-white/15 transition peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-white after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5"
          />
        </label>
      </div>

      {running ? (
        <div className="mt-4 rounded-2xl bg-accent/[0.07] p-3.5 ring-1 ring-accent/20" role="status">
          <div className="flex items-center gap-2.5 text-sm">
            <ScanSearch size={17} className="shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate">
              <b>{busy ? `Đang tìm ${busy.name}` : 'Đang tìm'}</b>{' '}
              <span className="text-subdued tabular-nums">
                {done}/{rows.length}
              </span>
            </span>
            <button
              type="button"
              onClick={() => (stop.current = true)}
              className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold ring-1 ring-white/15 transition hover:bg-white/10"
            >
              Dừng
            </button>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="bg-brand h-full rounded-full transition-[width] duration-500"
              style={{ width: `${Math.round((done / Math.max(1, rows.length)) * 100)}%` }}
            />
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.03] p-3.5 ring-1 ring-white/[0.06]">
          <span className="min-w-[14rem] flex-1 text-sm">
            {todo.length ? (
              <>
                <b>{todo.length} nghệ sĩ</b> <span className="text-subdued">còn thiếu ảnh hoặc giới thiệu</span>
              </>
            ) : (
              <span className="flex items-center gap-2 text-subdued">
                <Check size={16} className="text-accent" /> Nghệ sĩ nào cũng đã có ảnh và giới thiệu
              </span>
            )}
          </span>
          {todo.length > 0 && (
            <button
              type="button"
              onClick={() => void run(todo)}
              className="bg-brand flex w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-on-accent shadow-glow transition hover:brightness-110 sm:w-auto"
            >
              <Wand2 size={16} /> Hoàn thiện {todo.length} nghệ sĩ
            </button>
          )}
        </div>
      )}

      {rows.length > 0 && (
        <ul className="mt-3 grid max-h-[30rem] gap-2 overflow-y-auto pr-1 lg:grid-cols-2">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start gap-3 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[0.06] text-subdued">
                {r.step === 'busy' ? (
                  <Loader2 size={18} className="animate-spin text-accent" />
                ) : r.pic ? (
                  <img src={r.pic} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Mic2 size={18} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <b className="min-w-0 flex-1 truncate text-sm">{r.name}</b>
                  {r.step === 'done' && r.undo && (
                    <button
                      type="button"
                      onClick={() => void undo(r)}
                      className="flex shrink-0 items-center gap-1 text-xs font-semibold text-subdued transition hover:text-white"
                    >
                      <Undo2 size={13} /> Hoàn tác
                    </button>
                  )}
                  {(r.step === 'none' || r.step === 'error') && !running && (
                    <button
                      type="button"
                      onClick={() => {
                        const a = latest.current.find((x) => x.id === r.id)
                        if (a) void run([a])
                      }}
                      className="flex shrink-0 items-center gap-1 text-xs font-semibold text-subdued transition hover:text-white"
                    >
                      <RotateCcw size={13} /> Tìm lại
                    </button>
                  )}
                </div>
                {r.step === 'wait' && <p className="text-xs text-subdued">Đang chờ</p>}
                {r.step === 'busy' && <p className="text-xs text-subdued">Đang tìm ảnh và giới thiệu…</p>}
                {r.step === 'done' && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {r.got?.map((g) => (
                      <span
                        key={g}
                        className="flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-semibold text-accent"
                      >
                        <Check size={11} /> {g}
                      </span>
                    ))}
                  </div>
                )}
                {(r.step === 'none' || r.step === 'error') && (
                  <p className={`text-xs ${r.step === 'error' ? 'text-red-300' : 'text-subdued'}`}>{r.msg}</p>
                )}
                {r.step === 'pick' && (
                  <>
                    <p className="text-xs text-subdued">Chưa chắc là ai. Chọn đúng người để điền:</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {r.cands?.map((c) => (
                        <CandidateButton key={c.id} c={c} onClick={() => void pick(r, c)} />
                      ))}
                      <button
                        type="button"
                        onClick={() => update(r.id, { step: 'none', msg: 'Đã bỏ qua' })}
                        className="rounded-full px-3 py-1 text-xs font-semibold text-subdued ring-1 ring-white/10 transition hover:bg-white/10 hover:text-white"
                      >
                        Không phải ai cả
                      </button>
                    </div>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function CandidateButton({ c, onClick, label }: { c: Candidate; onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex max-w-full items-center gap-2 rounded-full bg-white/[0.05] py-1 pr-3 pl-1 text-left ring-1 ring-white/10 transition hover:bg-white/10 hover:ring-accent/50"
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/10 text-subdued">
        {c.picture ? (
          <img src={c.picture.replace('1000x1000', '120x120')} alt="" className="h-full w-full object-cover" />
        ) : (
          <Mic2 size={13} />
        )}
      </span>
      <span className="min-w-0 text-xs leading-tight">
        <b className="block truncate">{c.name}</b>
        <span className="text-subdued">
          {fansLabel(c.fans)} người theo dõi{c.albums ? ` • ${c.albums} phát hành` : ''}
        </span>
      </span>
      {label && <span className="ml-1 shrink-0 text-xs font-bold text-accent">{label}</span>}
    </button>
  )
}

/** What the forms get from "Tự tìm": files to upload like ones picked by hand. */
export interface Looked {
  image: File | null
  banner: File | null
  bio: string | null
}

/**
 * Under the artist name in the forms. `live`: looks the name up as it's typed and offers who it might be
 * (adding an artist); otherwise a button looks them up (editing one). `onUse` fills the form and says
 * what it filled; nothing is saved until the form is.
 */
export function ArtistLookup({
  name,
  titles = [],
  live,
  onUse,
}: {
  name: string
  titles?: string[]
  live?: boolean
  onUse: (x: Looked) => string[]
}) {
  const [phase, setPhase] = useState<'idle' | 'looking' | 'pick' | 'filling' | 'done' | 'none'>('idle')
  const [cands, setCands] = useState<Candidate[]>([])
  const [msg, setMsg] = useState('')
  const asked = useRef(0)
  const trimmed = name.trim()

  const use = useCallback(
    async (c: Candidate) => {
      const n = ++asked.current
      setPhase('filling')
      const info = await artistDetails(trimmed, c, titles).catch(() => null)
      const [image, banner] = await Promise.all([
        info?.picture ? imageFile(info.picture, trimmed) : null,
        info?.banner?.copy ? imageFile(info.banner.url, `${trimmed} bia`) : null,
      ])
      if (n !== asked.current) return
      const got = onUse({ image, banner, bio: info?.bio ?? null })
      setMsg(
        got.length ? `Đã điền ${got.join(', ')} của ${trimmed}. Xem lại rồi lưu.` : `${trimmed} đã có đủ ảnh và giới thiệu, không thay gì.`,
      )
      setPhase('done')
    },
    [trimmed, onUse, titles],
  )

  const look = useCallback(async () => {
    const n = ++asked.current
    setPhase('looking')
    const m = await matchArtist(trimmed, titles).catch(() => null)
    if (n !== asked.current) return
    const list = m ? (m.sure ? [m.sure, ...m.candidates.filter((c) => c.id !== m.sure!.id)] : m.candidates).slice(0, 3) : []
    if (!live && m?.sure) return void use(m.sure)
    setCands(list)
    setPhase(list.length ? 'pick' : 'none')
  }, [trimmed, live, use, titles.join('|')])

  useEffect(() => {
    if (!live) return
    asked.current++
    if (trimmed.length < 2) return setPhase('idle')
    const t = setTimeout(() => void look(), 700)
    return () => clearTimeout(t)
  }, [live, trimmed])

  if (live && phase === 'idle') return null
  return (
    <div className="rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]" aria-live="polite">
      {!live && (phase === 'idle' || phase === 'none' || phase === 'done') && (
        <button
          type="button"
          disabled={!trimmed}
          onClick={() => void look()}
          className="flex items-center gap-2 rounded-full bg-white/[0.06] px-4 py-2 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/10 disabled:opacity-50"
        >
          <Wand2 size={15} className="text-accent" /> Tự tìm ảnh và giới thiệu
        </button>
      )}
      {(phase === 'looking' || phase === 'filling') && (
        <p className="flex items-center gap-2 text-sm text-subdued">
          <Loader2 size={15} className="animate-spin text-accent" />
          {phase === 'looking' ? `Đang tìm "${trimmed}"…` : 'Đang lấy ảnh và giới thiệu…'}
        </p>
      )}
      {phase === 'pick' && (
        <>
          <p className="mb-2 text-xs font-semibold text-subdued">Có phải nghệ sĩ này? Bấm để điền ảnh, ảnh bìa và giới thiệu:</p>
          <div className="flex flex-wrap gap-1.5">
            {cands.map((c) => (
              <CandidateButton key={c.id} c={c} label="Dùng" onClick={() => void use(c)} />
            ))}
          </div>
        </>
      )}
      {phase === 'none' && (
        <p className={`text-xs text-subdued ${live ? '' : 'mt-2'}`}>
          Không tìm thấy "{trimmed}". Bạn vẫn có thể chọn ảnh và nhập giới thiệu như bình thường.
        </p>
      )}
      {phase === 'done' && (
        <p className={`flex items-start gap-1.5 text-xs text-accent ${live ? '' : 'mt-2'}`}>
          <Check size={14} className="mt-px shrink-0" /> {msg}
        </p>
      )}
    </div>
  )
}
