import {
  ArrowRight,
  BadgeCheck,
  Check,
  Copy,
  ExternalLink,
  Images,
  KeyRound,
  Loader2,
  Mic2,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import functionCode from '../../supabase/functions/artist-info/index.ts?raw'
import {
  fansLabel,
  hashDistance,
  imageFile,
  lookupArtist,
  NotReady,
  pictureHash,
  whyNothing,
  type Candidate,
  type Lookup,
} from '../lib/artistInfo'
import { viError } from '../lib/errors'
import { uploadFile } from '../lib/studio'
import { supabase, type DbArtist } from '../lib/supabase'
import { toast } from '../store/ui'

/**
 * Studio → Nghệ sĩ, filled in by itself: each artist is recognised on Spotify by one of their songs on Spotifree
 * (src/lib/artistInfo.ts) and gets their Spotify photo, and from their YouTube channel the wide banner and the
 * "about" text. The verified tick is never set here: Spotify's API doesn't say who is "Do Spotify xác minh", so it is
 * checked by hand (VerifyCheck). Artists it isn't sure about are only offered, never filled. Only what's
 * still empty is filled: nothing typed or picked in Studio is replaced, and every change can be undone.
 */

const AUTO_KEY = 'spotifree-studio-auto'
const TRIED_KEY = 'spotifree-artist-tried-2'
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

/** What YouTube said last time (it is the only source of "about" texts: Spotify's API has none). */
type YtState = 'ok' | 'off' | 'quota' | 'key'
const YT_KEY = 'spotifree-artist-youtube'
const ytState = () => localStorage.getItem(YT_KEY) as YtState | null
/**
 * Artists looked up while YouTube worked who have no "about" there: an "about" is optional, so they are left alone.
 * Only the function's version 3 and later counts (earlier ones missed featured artists' channels).
 */
const NOBIO_KEY = 'spotifree-artist-nobio-3'
/** The artist-info version this Studio needs: older ones are asked to be updated. */
const FN_VERSION = 4
function noBio(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(NOBIO_KEY) || '{}') as Record<string, number>
  } catch {
    return {}
  }
}

/**
 * Still worth looking up: no photo, or no "about" while YouTube may have one. Artists with no "about" anywhere
 * (or while there's no YouTube key) are fine as they are.
 */
export const incomplete = (a: DbArtist, yt = ytState(), none = noBio()) => !a.image_url || (!a.bio?.trim() && yt !== 'off' && !none[a.id])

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
  /** Their Spotify page, when they still have no "about": to read it there and copy it by hand. */
  spotify?: string
}

/** Their Spotify page, when the artist still has no "about" after the lookup. */
const spotifyPage = (a: DbArtist, look: Lookup, gotBio: boolean) =>
  !a.bio?.trim() && !gotBio && look.sure?.source === 'spotify' ? look.sure.url : undefined

/** Fills what this artist is missing from who they are (`look.sure`) on Spotify and YouTube. */
async function fillArtist(a: DbArtist, look: Lookup) {
  const who = look.sure!
  const yt = look.youtube
  const fields: Partial<DbArtist> = {}
  const paths: string[] = []
  const got: string[] = []
  const put = async (url: string, label: string) => {
    const file = await imageFile(url, label)
    if (!file) return null
    const up = await uploadFile('images', file)
    paths.push(up.path)
    return up
  }
  try {
    if (!a.image_url) {
      const from = who.picture ? (who.source === 'youtube' ? 'YouTube' : 'Spotify') : yt?.picture ? 'YouTube' : ''
      const up = from ? await put((who.picture ?? yt?.picture)!, a.name) : null
      if (up) {
        Object.assign(fields, { image_url: up.url, image_path: up.path })
        got.push(`Ảnh từ ${from}`)
      }
    }
    if (!a.banner_url && yt?.banner) {
      const up = await put(yt.banner, `${a.name} bia`)
      if (up) {
        Object.assign(fields, { banner_url: up.url, banner_path: up.path })
        got.push('Ảnh bìa từ YouTube')
      }
    }
    if (!a.bio?.trim() && yt?.bio) {
      fields.bio = yt.bio
      got.push('Giới thiệu từ YouTube')
    }
    if (Object.keys(fields).length) {
      const { error } = await supabase!.from('artists').update(fields).eq('id', a.id)
      if (error) throw new Error(error.message)
    }
  } catch (err) {
    if (paths.length) await supabase!.storage.from('images').remove(paths)
    throw err
  }
  return {
    got,
    pic: (fields.image_url as string | undefined) ?? a.image_url ?? who.picture,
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
  const [setup, setSetup] = useState<string[] | null>(null)
  /** The function on Supabase is the first version, which doesn't say why YouTube gave nothing. */
  const [oldFn, setOldFn] = useState(false)
  const [auto, setAuto] = useState(() => localStorage.getItem(AUTO_KEY) !== 'off')
  const stop = useRef(false)
  const latest = useRef(artists)
  latest.current = artists
  const started = useRef(false)

  const [yt, setYt] = useState(ytState)
  const todo = artists.filter((a) => incomplete(a, yt))
  const withoutBio = artists.filter((a) => a.image_url && !a.bio?.trim()).length
  /** Remembers what YouTube said (only when it was asked: the artist was recognised) and who has no "about". */
  const noteYouTube = (a: DbArtist, look: Lookup, gotBio: boolean) => {
    if (!look.sure || look.v === undefined) return
    const st: YtState = look.youtubeIssue ?? 'ok'
    localStorage.setItem(YT_KEY, st)
    setYt(st)
    if (st === 'ok' && (look.v ?? 0) >= FN_VERSION && !gotBio && !a.bio?.trim())
      localStorage.setItem(NOBIO_KEY, JSON.stringify({ ...noBio(), [a.id]: Date.now() }))
  }
  const update = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))

  /** One run at a time: artists asked for meanwhile wait their turn (the opening run and the "about" search may overlap). */
  const runBusy = useRef(false)
  const queue = useRef<DbArtist[]>([])
  const run = useCallback(
    async (asked: DbArtist[]) => {
      if (!asked.length) return
      if (runBusy.current) {
        queue.current.push(...asked.filter((a) => !queue.current.some((q) => q.id === a.id)))
        return
      }
      runBusy.current = true
      stop.current = false
      setRunning(true)
      let changed = false
      const seen = new Set<string>()
      for (let list = asked; list.length && !stop.current;) {
        list.forEach((a) => seen.add(a.id))
        setRows((rs) => [
          ...list.map((a): Row => ({ id: a.id, name: a.name, step: 'wait', pic: a.image_url })),
          ...rs.filter((r) => !list.some((a) => a.id === r.id)),
        ])
        await runList(list)
        list = queue.current.filter((a) => !seen.has(a.id))
        queue.current = []
      }
      queue.current = []
      runBusy.current = false
      setRows((rs) => rs.filter((r) => r.step !== 'wait' && r.step !== 'busy'))
      setRunning(false)
      if (changed) await onSaved()

      async function runList(list: DbArtist[]) {
        for (const first of list) {
          if (stop.current) break
          const a = latest.current.find((x) => x.id === first.id) ?? first
          update(a.id, { step: 'busy' })
          try {
            // YouTube only for what only it has (the "about" text, the banner): its daily quota is small.
            const look = await lookupArtist(a.name, titlesOf(a.id), undefined, { youtube: !a.bio?.trim() || !a.banner_url })
            setSetup(null)
            markTried(a.id)
            if (look.sure) {
              const r = await fillArtist(a, look)
              noteYouTube(a, look, r.got.includes('Giới thiệu từ YouTube'))
              changed ||= r.got.length > 0
              if ((look.v ?? 0) < FN_VERSION && !look.youtube) setOldFn(true)
              update(
                a.id,
                r.got.length
                  ? { step: 'done', ...r, spotify: spotifyPage(a, look, r.got.includes('Giới thiệu từ YouTube')) }
                  : {
                      step: 'none',
                      pic: r.pic,
                      msg: whyNothing({ photo: !a.image_url, about: !a.bio?.trim() }, look),
                      spotify: spotifyPage(a, look, false),
                    },
              )
            } else if (look.candidates.length) update(a.id, { step: 'pick', cands: look.candidates })
            else update(a.id, { step: 'none', msg: 'Không tìm thấy nghệ sĩ này' })
          } catch (err) {
            if (err instanceof NotReady) {
              setSetup(err.missing)
              stop.current = true
              break
            }
            update(a.id, { step: 'error', msg: viError(err) })
          }
        }
      }
    },
    [titlesOf, onSaved],
  )

  // "Tự động hoàn toàn": artists added since the last visit (e.g. by Nhập hàng loạt) are filled on opening.
  useEffect(() => {
    if (started.current || !auto || !artists.length) return
    const tried = triedAt()
    const fresh = artists.filter((a) => incomplete(a, yt) && !(Date.now() - (tried[a.id] ?? 0) < AGAIN_AFTER))
    if (!fresh.length) return
    const t = setTimeout(() => {
      started.current = true
      void run(fresh)
    }, 1200)
    return () => clearTimeout(t)
  }, [auto, artists, run, yt])

  /** Everyone still without an "about" (and not known to have none), looked up again whatever was tried before. */
  const findBios = useCallback(() => run(latest.current.filter((a) => a.image_url && !a.bio?.trim() && !noBio()[a.id])), [run])
  /** "Tìm giới thiệu ngay": the key was just added. */
  const retryYouTube = () => {
    localStorage.removeItem(YT_KEY)
    setYt(null)
    void findBios()
  }

  // On opening, while someone still needs an "about": is there a YouTube key now, and is the function on Supabase
  // new enough? Asked about one of them without YouTube, so none of its daily quota is spent. If both, everyone
  // missing an "about" is looked up (also those tried before the key was added or the function updated).
  const probed = useRef(false)
  useEffect(() => {
    if (probed.current || running || !artists.length) return
    const first = artists.find((a) => a.image_url && !a.bio?.trim() && !noBio()[a.id])
    if (!first) return
    probed.current = true
    void (async () => {
      try {
        const look = await lookupArtist(first.name, titlesOf(first.id), undefined, { youtube: false })
        if (look.youtubeIssue === 'off') {
          localStorage.setItem(YT_KEY, 'off')
          return setYt('off')
        }
        if ((look.v ?? 0) < FN_VERSION) return setOldFn(true)
        if (ytState() === 'off') {
          localStorage.removeItem(YT_KEY)
          setYt(null)
        }
        if (auto) void findBios()
      } catch {
        // Offline or not set up: the hint stays, "Tìm giới thiệu ngay" is there.
      }
    })()
  }, [running, artists, titlesOf, auto, findBios])

  useEffect(() => () => void (stop.current = true), [])

  const pick = async (row: Row, c: Candidate) => {
    const a = latest.current.find((x) => x.id === row.id)
    if (!a) return
    update(row.id, { step: 'busy' })
    try {
      const look = await lookupArtist(a.name, titlesOf(a.id), c.id, { youtube: !a.bio?.trim() || !a.banner_url })
      if (!look.sure) return update(row.id, { step: 'error', msg: 'Không lấy được thông tin nghệ sĩ này, thử lại sau.' })
      const r = await fillArtist(a, look)
      noteYouTube(a, look, r.got.includes('Giới thiệu từ YouTube'))
      update(
        row.id,
        r.got.length
          ? { step: 'done', ...r, spotify: spotifyPage(a, look, r.got.includes('Giới thiệu từ YouTube')) }
          : {
              step: 'none',
              pic: r.pic,
              msg: whyNothing({ photo: !a.image_url, about: !a.bio?.trim() }, look),
              spotify: spotifyPage(a, look, false),
            },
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
            Studio tìm từng nghệ sĩ qua chính bài hát của họ trên Spotify, nên không nhầm người trùng tên, rồi điền ảnh (có khóa YouTube thì
            thêm ảnh bìa và giới thiệu từ kênh của họ). Dấu xác minh thì bạn rà soát ở dưới. Chưa chắc là ai thì để bạn chọn. Chỉ điền chỗ
            còn trống, không thay những gì bạn đã nhập.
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

      {setup ? (
        <SetupCard missing={setup} onRetry={() => void run(todo)} />
      ) : running ? (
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
                <b>{todo.length} nghệ sĩ</b>{' '}
                <span className="text-subdued">{yt === 'off' ? 'còn thiếu ảnh' : 'còn thiếu ảnh hoặc giới thiệu'}</span>
              </>
            ) : (
              <span className="flex items-center gap-2 text-subdued">
                <Check size={16} className="text-accent" />
                {withoutBio
                  ? `Nghệ sĩ nào cũng đã có ảnh · ${withoutBio} nghệ sĩ chưa có giới thiệu (không bắt buộc)`
                  : 'Nghệ sĩ nào cũng đã có ảnh và giới thiệu'}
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

      {oldFn && <UpdateFunction />}
      {!oldFn && (yt === 'off' || yt === 'key') && withoutBio > 0 && <YouTubeHint state={yt} onRetry={retryYouTube} busy={running} />}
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
                {r.step === 'busy' && <p className="text-xs text-subdued">Đang tìm bài hát và kênh của họ…</p>}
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
                {r.spotify && (r.step === 'done' || r.step === 'none') && (
                  <a
                    href={r.spotify}
                    target="_blank"
                    rel="noreferrer"
                    title="Muốn có giới thiệu thì đọc trên Spotify rồi chép tay vào mục Sửa nghệ sĩ"
                    className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-accent underline-offset-2 hover:underline"
                  >
                    Xem giới thiệu trên Spotify <ExternalLink size={11} />
                  </a>
                )}
                {r.step === 'pick' && (
                  <>
                    <p className="text-xs text-subdued">Chưa thấy bài nào của họ nên chưa chắc là ai. Chọn đúng người để điền:</p>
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
      <PhotoCheck artists={artists} titlesOf={titlesOf} onSaved={onSaved} />
      <VerifyCheck artists={artists} titlesOf={titlesOf} onSaved={onSaved} />
    </section>
  )
}

type PhotoStep = 'diff' | 'busy' | 'done' | 'error'
interface PhotoRow {
  id: string
  name: string
  step: PhotoStep
  /** The photo now, and the one on their Spotify page. */
  cur: string
  next: string
  msg?: string
  /** To put the old photo back (its file is kept), and the new file to remove then. */
  undo?: { url: string; path: string | null; newPath: string }
}

/**
 * "So ảnh với Spotify": artists whose photo isn't the one on their Spotify page (filled by an older Studio from
 * Wikipedia or Deezer, or picked by hand), side by side. Nothing is replaced until you say so, the old photo's file
 * is kept, and every change can be undone.
 */
function PhotoCheck({
  artists,
  titlesOf,
  onSaved,
}: {
  artists: DbArtist[]
  titlesOf: (id: string) => string[]
  onSaved: () => Promise<void>
}) {
  const [rows, setRows] = useState<PhotoRow[]>([])
  const [phase, setPhase] = useState<'idle' | 'running' | 'finished'>('idle')
  const [progress, setProgress] = useState({ done: 0, total: 0, same: 0, unknown: 0 })
  const stop = useRef(false)
  const latest = useRef(artists)
  latest.current = artists
  const update = (id: string, patch: Partial<PhotoRow>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))

  const check = async () => {
    const list = latest.current.filter((a) => a.image_url)
    stop.current = false
    setRows([])
    setPhase('running')
    let same = 0
    let unknown = 0
    setProgress({ done: 0, total: list.length, same, unknown })
    for (const [i, a] of list.entries()) {
      if (stop.current) break
      try {
        // Spotify only: the photo check mustn't spend YouTube's daily quota.
        const look = await lookupArtist(a.name, titlesOf(a.id), undefined, { youtube: false })
        // Only an artist Spotify is sure about (one of their songs is theirs there) is compared.
        const pic = look.sure?.source === 'spotify' ? look.sure.picture : null
        if (!pic) unknown++
        else {
          const [now, there] = await Promise.all([pictureHash(a.image_url!), pictureHash(pic)])
          if (now !== null && there !== null && hashDistance(now, there) <= 10) same++
          else setRows((rs) => [...rs, { id: a.id, name: a.name, step: 'diff', cur: a.image_url!, next: pic }])
        }
      } catch (err) {
        if (err instanceof NotReady) {
          toast('Cần bật hàm artist-info với khóa Spotify trước (xem hướng dẫn ở trên)')
          break
        }
        unknown++
      }
      setProgress({ done: i + 1, total: list.length, same, unknown })
    }
    setPhase('finished')
  }

  const replace = async (r: PhotoRow) => {
    const a = latest.current.find((x) => x.id === r.id)
    if (!a) return
    update(r.id, { step: 'busy' })
    try {
      const file = await imageFile(r.next, a.name)
      if (!file) throw new Error('Không tải được ảnh từ Spotify, thử lại sau.')
      const up = await uploadFile('images', file)
      const { error } = await supabase!.from('artists').update({ image_url: up.url, image_path: up.path }).eq('id', a.id)
      if (error) {
        await supabase!.storage.from('images').remove([up.path])
        throw new Error(error.message)
      }
      update(r.id, { step: 'done', undo: { url: r.cur, path: a.image_path ?? null, newPath: up.path } })
      return true
    } catch (err) {
      update(r.id, { step: 'error', msg: viError(err) })
      return false
    }
  }

  const useAll = async () => {
    let changed = false
    for (const r of rows.filter((x) => x.step === 'diff' || x.step === 'error')) changed = (await replace(r)) || changed
    if (changed) await onSaved()
  }

  const undo = async (r: PhotoRow) => {
    if (!r.undo) return
    update(r.id, { step: 'busy' })
    const { error } = await supabase!.from('artists').update({ image_url: r.undo.url, image_path: r.undo.path }).eq('id', r.id)
    if (error) return update(r.id, { step: 'error', msg: viError(error.message) })
    await supabase!.storage.from('images').remove([r.undo.newPath])
    update(r.id, { step: 'diff', undo: undefined })
    await onSaved()
  }

  const waiting = rows.filter((r) => r.step === 'diff' || r.step === 'error').length
  const pic = 'h-14 w-14 shrink-0 rounded-full object-cover ring-1 ring-white/10'
  return (
    <div className="mt-4 rounded-2xl bg-white/[0.03] p-3.5 ring-1 ring-white/[0.06]">
      <div className="flex flex-wrap items-center gap-3">
        <Images size={18} className="shrink-0 text-accent" />
        <span className="min-w-[14rem] flex-1 text-sm">
          {phase === 'running' ? (
            <>
              <b>Đang so ảnh</b>{' '}
              <span className="text-subdued tabular-nums">
                {progress.done}/{progress.total}
              </span>
            </>
          ) : phase === 'finished' ? (
            <>
              {rows.length ? <b>{rows.length} nghệ sĩ có ảnh khác Spotify</b> : <b>Ảnh đã khớp Spotify</b>}
              <span className="text-subdued">
                {' '}
                · {progress.same} khớp
                {progress.unknown > 0 && ` · ${progress.unknown} chưa so được (Spotify chưa chắc là ai)`}
              </span>
            </>
          ) : (
            <>
              <b>Ảnh có đúng như trên Spotify không?</b>{' '}
              <span className="text-subdued">So từng ảnh đại diện với trang Spotify của nghệ sĩ, bạn chọn ảnh nào thì mới thay.</span>
            </>
          )}
        </span>
        {phase === 'running' ? (
          <button
            type="button"
            onClick={() => (stop.current = true)}
            className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold ring-1 ring-white/15 transition hover:bg-white/10"
          >
            Dừng
          </button>
        ) : (
          <div className="flex flex-wrap gap-2">
            {waiting > 1 && (
              <button
                type="button"
                onClick={() => void useAll()}
                className="bg-brand flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-on-accent transition hover:brightness-110"
              >
                <Check size={15} /> Dùng ảnh Spotify cho cả {waiting}
              </button>
            )}
            <button
              type="button"
              onClick={() => void check()}
              className="flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold ring-1 ring-white/15 transition hover:bg-white/10"
            >
              <ScanSearch size={15} /> {phase === 'finished' ? 'So lại' : 'So ảnh với Spotify'}
            </button>
          </div>
        )}
      </div>
      {phase === 'running' && (
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div
            className="bg-brand h-full rounded-full transition-[width] duration-500"
            style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }}
          />
        </div>
      )}
      {rows.length > 0 && (
        <ul className="mt-3 grid max-h-[30rem] gap-2 overflow-y-auto pr-1 lg:grid-cols-2">
          {rows.map((r) => (
            <li key={r.id} data-photo-row className="flex items-center gap-3 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]">
              <figure className="flex items-center gap-2">
                <img src={r.cur} alt={`Ảnh hiện tại của ${r.name}`} className={`${pic} ${r.step === 'done' ? 'opacity-40' : ''}`} />
                <ArrowRight size={16} className="shrink-0 text-subdued" />
                <img src={r.next} alt={`Ảnh trên Spotify của ${r.name}`} className={`${pic} ring-2 ring-accent/60`} />
              </figure>
              <div className="min-w-0 flex-1">
                <b className="block truncate text-sm">{r.name}</b>
                {r.step === 'done' ? (
                  <span className="mt-1 flex items-center gap-2 text-xs">
                    <span className="flex items-center gap-1 font-semibold text-accent">
                      <Check size={12} /> Đã dùng ảnh Spotify
                    </span>
                    <button
                      type="button"
                      onClick={() => void undo(r)}
                      className="flex items-center gap-1 font-semibold text-subdued transition hover:text-white"
                    >
                      <Undo2 size={12} /> Hoàn tác
                    </button>
                  </span>
                ) : r.step === 'busy' ? (
                  <span className="mt-1 flex items-center gap-1.5 text-xs text-subdued">
                    <Loader2 size={12} className="animate-spin text-accent" /> Đang lưu…
                  </span>
                ) : (
                  <>
                    {r.step === 'error' && <p className="text-xs text-red-300">{r.msg}</p>}
                    <span className="mt-1.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={async () => (await replace(r)) && (await onSaved())}
                        className="rounded-full bg-accent/15 px-3 py-1 text-xs font-bold text-accent transition hover:bg-accent/25"
                      >
                        Dùng ảnh Spotify
                      </button>
                      <button
                        type="button"
                        onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}
                        className="rounded-full px-3 py-1 text-xs font-semibold text-subdued ring-1 ring-white/10 transition hover:bg-white/10 hover:text-white"
                      >
                        Giữ ảnh hiện tại
                      </button>
                    </span>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** What you saw on each artist's Spotify page: true = "Do Spotify xác minh", false = not. */
const VERIFY_KEY = 'spotifree-verified-reviewed'
/** Their Spotify artist page, once Spotify was sure who they are (it doesn't change). */
const SPOTIFY_URL_KEY = 'spotifree-artist-spotify-url'
const readMap = <T,>(key: string): Record<string, T> => {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}') as Record<string, T>
  } catch {
    return {}
  }
}

/**
 * "Rà soát dấu xác minh": only artists whose Spotify page says "Do Spotify xác minh" get the tick. Spotify's API
 * doesn't tell (and its pages may not be read by a program), so each artist's page is opened here for you to look,
 * and the tick follows what you answer. Nothing changes until you answer.
 */
function VerifyCheck({
  artists,
  titlesOf,
  onSaved,
}: {
  artists: DbArtist[]
  titlesOf: (id: string) => string[]
  onSaved: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(() => readMap<boolean>(VERIFY_KEY))
  const [urls, setUrls] = useState(() => readMap<string>(SPOTIFY_URL_KEY))
  const [busy, setBusy] = useState<string | null>(null)
  const [onlyLeft, setOnlyLeft] = useState(false)
  const latest = useRef(artists)
  latest.current = artists

  // Their exact Spotify pages (Spotify only, no YouTube quota), one at a time while the list is open.
  useEffect(() => {
    if (!open) return
    let off = false
    void (async () => {
      for (const a of latest.current) {
        if (off) break
        if (readMap<string>(SPOTIFY_URL_KEY)[a.id]) continue
        try {
          const look = await lookupArtist(a.name, titlesOf(a.id), undefined, { youtube: false })
          if (off || look.sure?.source !== 'spotify') continue
          const next = { ...readMap<string>(SPOTIFY_URL_KEY), [a.id]: look.sure.url }
          localStorage.setItem(SPOTIFY_URL_KEY, JSON.stringify(next))
          setUrls(next)
        } catch (err) {
          if (err instanceof NotReady) break
        }
      }
    })()
    return () => void (off = true)
  }, [open, titlesOf])

  const answer = async (a: DbArtist, yes: boolean) => {
    setBusy(a.id)
    try {
      if (!!a.verified !== yes) {
        const { error } = await supabase!.from('artists').update({ verified: yes }).eq('id', a.id)
        if (error) throw new Error(error.message)
      }
      const next = { ...readMap<boolean>(VERIFY_KEY), [a.id]: yes }
      localStorage.setItem(VERIFY_KEY, JSON.stringify(next))
      setSeen(next)
      if (!!a.verified !== yes) {
        toast(yes ? `Đã tích xác minh cho ${a.name}` : `Đã bỏ dấu xác minh của ${a.name}`)
        await onSaved()
      }
    } catch (err) {
      toast(viError(err))
    } finally {
      setBusy(null)
    }
  }

  const done = artists.filter((a) => a.id in seen).length
  const ticked = artists.filter((a) => a.verified).length
  const list = [...artists].sort((a, b) => a.name.localeCompare(b.name, 'vi')).filter((a) => !onlyLeft || !(a.id in seen))
  const chip = 'rounded-full px-3 py-1 text-xs font-bold transition disabled:opacity-50'
  return (
    <div className="mt-4 rounded-2xl bg-white/[0.03] p-3.5 ring-1 ring-white/[0.06]">
      <div className="flex flex-wrap items-center gap-3">
        <BadgeCheck size={18} className="shrink-0 text-accent" />
        <span className="min-w-[14rem] flex-1 text-sm">
          <b>Dấu xác minh có đúng như Spotify không?</b>{' '}
          <span className="text-subdued">
            Chỉ nghệ sĩ có dòng “Do Spotify xác minh” trên trang Spotify mới được tích. Spotify không cho ứng dụng khác biết điều này, nên
            bạn mở trang của từng người để xem.{' '}
            <span className="tabular-nums">
              Đang tích {ticked}/{artists.length} · đã rà soát {done}/{artists.length}
            </span>
          </span>
        </span>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold ring-1 ring-white/15 transition hover:bg-white/10"
        >
          <BadgeCheck size={15} /> {open ? 'Thu gọn' : done ? 'Tiếp tục rà soát' : 'Rà soát dấu xác minh'}
        </button>
      </div>
      {open && (
        <>
          <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-xs text-subdued">
            <input
              type="checkbox"
              checked={onlyLeft}
              onChange={(e) => setOnlyLeft(e.target.checked)}
              className="accent-[var(--color-accent)]"
            />
            Chỉ hiện nghệ sĩ chưa rà soát ({artists.length - done})
          </label>
          <ul className="mt-2 grid max-h-[30rem] gap-2 overflow-y-auto pr-1 lg:grid-cols-2">
            {list.map((a) => {
              const said = seen[a.id]
              const url = urls[a.id]
              return (
                <li key={a.id} data-verify-row className="flex items-center gap-3 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[0.06] text-subdued">
                    {a.image_url ? <img src={a.image_url} alt="" className="h-full w-full object-cover" /> : <Mic2 size={16} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <b className="truncate text-sm">{a.name}</b>
                      {a.verified && (
                        <BadgeCheck size={15} className="shrink-0 text-on-accent" fill="var(--color-accent)" aria-label="Đang tích" />
                      )}
                    </span>
                    <a
                      href={url ?? `https://open.spotify.com/search/${encodeURIComponent(a.name)}/artists`}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-accent underline-offset-2 hover:underline"
                    >
                      {url ? 'Mở trang Spotify' : 'Tìm trên Spotify'} <ExternalLink size={11} />
                    </a>
                    <span className="mt-1.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busy === a.id}
                        aria-pressed={said === true}
                        onClick={() => void answer(a, true)}
                        className={`${chip} ${said === true ? 'bg-accent text-on-accent' : 'bg-accent/15 text-accent hover:bg-accent/25'}`}
                      >
                        Có “Do Spotify xác minh”
                      </button>
                      <button
                        type="button"
                        disabled={busy === a.id}
                        aria-pressed={said === false}
                        onClick={() => void answer(a, false)}
                        className={`${chip} ${said === false ? 'bg-white/20 text-white' : 'text-subdued ring-1 ring-white/10 hover:bg-white/10 hover:text-white'}`}
                      >
                        Không có
                      </button>
                      {busy === a.id && <Loader2 size={14} className="animate-spin self-center text-accent" />}
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}

/**
 * How to get "about" texts: Spotify's API has none, so they come from the artist's own YouTube channel, which
 * needs a (free) YouTube key in Supabase. Optional: artists without one are fine.
 */
function YouTubeHint({ state, onRetry, busy }: { state: 'off' | 'key'; onRetry: () => void; busy: boolean }) {
  const link = 'font-semibold text-accent underline-offset-2 hover:underline'
  return (
    <div className="mt-3 rounded-2xl bg-white/[0.03] p-3.5 text-[13px] leading-relaxed ring-1 ring-white/[0.08]">
      <p className="flex items-center gap-2 text-sm font-bold">
        <KeyRound size={16} className="shrink-0 text-accent" />
        {state === 'off' ? 'Muốn tự thêm giới thiệu cho nghệ sĩ? (không bắt buộc)' : 'Khóa YouTube không dùng được'}
      </p>
      <p className="mt-1 text-subdued">
        Spotify không cho ứng dụng khác lấy phần giới thiệu nghệ sĩ, nên Studio lấy giới thiệu từ kênh YouTube chính thức của họ (kênh có
        video bài hát của họ). Nghệ sĩ không có giới thiệu thì cứ để trống.{' '}
        {state === 'off' ? 'Cần một khóa YouTube miễn phí:' : 'Kiểm tra lại khóa:'}
      </p>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>
          Vào{' '}
          <a
            href="https://console.cloud.google.com/apis/library/youtube.googleapis.com?project=spotifree-517101"
            target="_blank"
            rel="noreferrer"
            className={link}
          >
            YouTube Data API v3 trong Google Cloud
          </a>{' '}
          → bấm <b>Enable</b> (Bật).
        </li>
        <li>
          Vào{' '}
          <a
            href="https://console.cloud.google.com/apis/credentials?project=spotifree-517101"
            target="_blank"
            rel="noreferrer"
            className={link}
          >
            Credentials
          </a>{' '}
          → <b>Create credentials → API key</b>, chép khóa.
        </li>
        <li>
          Supabase → <b>Edge Functions → Secrets</b> → thêm tên <b>YOUTUBE_API_KEY</b>, dán khóa vào giá trị, lưu.
        </li>
        <li>
          Quay lại đây bấm <b>Tìm lại</b> ở một nghệ sĩ. Google cho khoảng 50 nghệ sĩ mỗi ngày, miễn phí.
        </li>
      </ol>
      <button
        type="button"
        disabled={busy}
        onClick={onRetry}
        className="bg-brand mt-3 flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-on-accent transition hover:brightness-110 disabled:opacity-60"
      >
        <Wand2 size={15} /> Đã thêm khóa? Tìm giới thiệu ngay
      </button>
    </div>
  )
}

/**
 * The function on Supabase is older than this Studio: paste the new one (it finds featured artists' channels, and
 * looks songs up on Spotify for Nhập hàng loạt).
 */
export function UpdateFunction({ why }: { why?: string } = {}) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(functionCode)
      toast('Đã sao chép mã hàm artist-info')
    } catch {
      toast('Không sao chép được, mở file trên GitHub để chép')
    }
  }
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-amber-400/[0.07] p-3.5 text-sm ring-1 ring-amber-300/20">
      <KeyRound size={17} className="shrink-0 text-accent" />
      <span className="min-w-[14rem] flex-1 leading-relaxed">
        <b>Hàm artist-info trên Supabase là bản cũ</b>{' '}
        <span className="text-subdued">
          {why ??
            'nên chưa đối chiếu bài hát với Spotify khi nhập hàng loạt, và chưa tìm được kênh YouTube của nghệ sĩ chỉ góp giọng (feat.).'}{' '}
          Bấm Sao chép, rồi vào Supabase → Edge Functions → artist-info → Code, dán đè toàn bộ và bấm Deploy. Lần mở Studio sau sẽ tự tìm
          lại.
        </span>
      </span>
      <button
        type="button"
        onClick={() => void copy()}
        className="flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold ring-1 ring-white/15 transition hover:bg-white/10"
      >
        <Copy size={15} /> Sao chép mã hàm
      </button>
    </div>
  )
}

/** What to do once: the keys and the Supabase function. */
function SetupCard({ missing, onRetry }: { missing: string[]; onRetry: () => void }) {
  const notDeployed = missing.includes('artist-info')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(functionCode)
      toast('Đã sao chép mã hàm artist-info')
    } catch {
      toast('Không sao chép được, mở file trên GitHub để chép')
    }
  }
  const link = 'font-semibold text-accent underline-offset-2 hover:underline'
  return (
    <div className="mt-4 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/[0.08]">
      <p className="flex items-center gap-2 text-sm font-bold">
        <KeyRound size={16} className="text-accent" /> Cần bật một lần: Spotify (và YouTube nếu muốn)
      </p>
      <p className="mt-1 text-xs leading-relaxed text-subdued">
        {notDeployed
          ? 'Studio hỏi Spotify (và YouTube) qua hàm artist-info trên Supabase. Hàm này chưa có.'
          : `Hàm artist-info đã chạy nhưng còn thiếu khóa: ${missing.join(', ')}.`}{' '}
        Khóa chỉ nằm trong Supabase, ứng dụng và người nghe không thấy được.
      </p>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed">
        <li>
          <b>Spotify (cần tài khoản Premium):</b> vào{' '}
          <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer" className={link}>
            developer.spotify.com/dashboard
          </a>{' '}
          → Create app (tên không được bắt đầu bằng "Spot") → Settings → chép <b>Client ID</b> và <b>Client secret</b>. Spotify cho tên và
          ảnh đại diện, nhưng không có ảnh bìa và giới thiệu.
        </li>
        <li>
          <b>YouTube (không bắt buộc, thêm ảnh bìa và giới thiệu):</b> vào{' '}
          <a
            href="https://console.cloud.google.com/apis/library/youtube.googleapis.com?project=spotifree-517101"
            target="_blank"
            rel="noreferrer"
            className={link}
          >
            Google Cloud (dự án spotifree-517101)
          </a>{' '}
          → Enable <b>YouTube Data API v3</b> → Credentials → Create credentials → <b>API key</b>.
        </li>
        <li>
          <b>Supabase</b> → Edge Functions → Secrets: thêm <code>SPOTIFY_CLIENT_ID</code>, <code>SPOTIFY_CLIENT_SECRET</code> (và{' '}
          <code>YOUTUBE_API_KEY</code> nếu có) với các giá trị vừa chép.
        </li>
        <li>
          <b>Supabase</b> → Edge Functions → Deploy a new function → Via Editor → đặt tên <code>artist-info</code>, dán mã hàm → Deploy.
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
          href="https://github.com/spotifreevn/spotifreevn.github.io/blob/main/supabase/functions/artist-info/index.ts"
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-subdued ring-1 ring-white/10 transition hover:bg-white/10 hover:text-white"
        >
          <ExternalLink size={15} /> Xem trên GitHub
        </a>
        <button
          type="button"
          onClick={onRetry}
          className="bg-brand flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-on-accent transition hover:brightness-110"
        >
          <RotateCcw size={15} /> Đã làm xong, thử lại
        </button>
      </div>
    </div>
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
        {c.picture ? <img src={c.picture} alt="" className="h-full w-full object-cover" /> : <Mic2 size={13} />}
      </span>
      <span className="min-w-0 text-xs leading-tight">
        <b className="block truncate">{c.name}</b>
        <span className="text-subdued">
          {fansLabel(c.fans)} người theo dõi{c.genres[0] ? ` • ${c.genres[0]}` : ''}
        </span>
      </span>
      {label && <span className="ml-1 shrink-0 text-xs font-bold text-accent">{label}</span>}
    </button>
  )
}

/** What the forms get from "Tự tìm": files to upload like ones picked by hand, and the name on Spotify. */
export interface Looked {
  name: string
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
  const [phase, setPhase] = useState<'idle' | 'looking' | 'pick' | 'filling' | 'done' | 'none' | 'setup' | 'error'>('idle')
  const [cands, setCands] = useState<Candidate[]>([])
  const [msg, setMsg] = useState('')
  const asked = useRef(0)
  /** The name the form just took from Spotify: not a new name to look up. */
  const adopted = useRef('')
  const trimmed = name.trim()
  const titleKey = titles.join('|')

  const failed = (err: unknown) => {
    if (err instanceof NotReady) return setPhase('setup')
    setMsg(viError(err))
    setPhase('error')
  }

  const apply = useCallback(
    async (look: Lookup, n: number) => {
      const who = look.sure!
      const yt = look.youtube
      const [image, banner] = await Promise.all([
        who.picture ? imageFile(who.picture, trimmed) : yt?.picture ? imageFile(yt.picture, trimmed) : null,
        yt?.banner ? imageFile(yt.banner, `${trimmed} bia`) : null,
      ])
      if (n !== asked.current) return
      adopted.current = who.name
      const got = onUse({ name: who.name, image, banner, bio: yt?.bio ?? null })
      setMsg(
        got.length
          ? `Đã điền ${got.join(', ')} của ${who.name} (${who.source === 'youtube' ? 'YouTube' : yt ? 'Spotify và YouTube' : 'Spotify'}). Xem lại rồi lưu.`
          : `${trimmed} đã có đủ ảnh và giới thiệu, không thay gì.`,
      )
      setPhase('done')
    },
    [trimmed, onUse],
  )

  const use = async (c: Candidate) => {
    const n = ++asked.current
    setPhase('filling')
    try {
      const look = await lookupArtist(trimmed, titles, c.id)
      if (n !== asked.current) return
      if (!look.sure) throw new Error('Không lấy được thông tin nghệ sĩ này, thử lại sau.')
      await apply(look, n)
    } catch (err) {
      if (n === asked.current) failed(err)
    }
  }

  const look = useCallback(async () => {
    const n = ++asked.current
    setPhase('looking')
    try {
      const res = await lookupArtist(trimmed, titles)
      if (n !== asked.current) return
      if (res.sure) {
        // Their song says who it is: fill straight away when asked with the button, offer it while typing.
        if (!live) return void (await apply(res, n))
        setCands([res.sure])
      } else setCands(res.candidates.slice(0, 3))
      setPhase(res.sure || res.candidates.length ? 'pick' : 'none')
    } catch (err) {
      if (n === asked.current) failed(err)
    }
  }, [trimmed, live, apply, titleKey])

  useEffect(() => {
    if (!live || trimmed === adopted.current) return
    asked.current++
    if (trimmed.length < 2) return setPhase('idle')
    const t = setTimeout(() => void look(), 700)
    return () => clearTimeout(t)
  }, [live, trimmed])

  if (live && phase === 'idle') return null
  return (
    <div className="rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]" aria-live="polite">
      {!live && ['idle', 'none', 'done', 'error'].includes(phase) && (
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
          {phase === 'looking' ? `Đang tìm "${trimmed}"…` : 'Đang lấy ảnh, ảnh bìa và giới thiệu…'}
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
      {phase === 'setup' && (
        <p className={`text-xs text-subdued ${live ? '' : 'mt-2'}`}>
          Chưa bật tìm thông tin nghệ sĩ: xem hướng dẫn ở khung "Tự động hoàn thiện nghệ sĩ" trong mục Nghệ sĩ.
        </p>
      )}
      {phase === 'error' && <p className={`text-xs text-red-300 ${live ? '' : 'mt-2'}`}>{msg}</p>}
      {phase === 'done' && (
        <p className={`flex items-start gap-1.5 text-xs text-accent ${live ? '' : 'mt-2'}`}>
          <Check size={14} className="mt-px shrink-0" /> {msg}
        </p>
      )}
    </div>
  )
}
