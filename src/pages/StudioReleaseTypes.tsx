import { Check, Disc3, Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { viError } from '../lib/errors'
import { releaseType } from '../lib/songMatch'
import { supabase, type DbAlbum, type DbArtist } from '../lib/supabase'

type Kind = 'Album' | 'EP' | 'Đĩa đơn'
const KINDS: Kind[] = ['Album', 'EP', 'Đĩa đơn']
const kindOf = (t: string | null | undefined): Kind => (KINDS.includes(t as Kind) ? (t as Kind) : 'Album')

interface Change {
  id: string
  title: string
  artist: string
  from: Kind
  to: Kind
  /** Who says so: "Spotify", "Apple Music", or both. */
  by: string
  on: boolean
}

/**
 * Studio → Album: which releases are albums, EPs or singles, as Spotify has them (an EP is a "single" of 4 songs or
 * more there), else as Apple Music names them ("Suýt 1 - EP").
 * Nothing changes until the admin ticks and applies: a type chosen by hand is never overwritten on its own.
 */
export function ReleaseTypeCheck({ albums, artists, onSaved }: { albums: DbAlbum[]; artists: DbArtist[]; onSaved: () => Promise<void> }) {
  const [run, setRun] = useState<{ i: number; n: number } | null>(null)
  const [changes, setChanges] = useState<Change[] | null>(null)
  const [missing, setMissing] = useState(0)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const stop = useRef(false)
  if (!albums.length) return null
  const nameOf = new Map(artists.map((a) => [a.id, a.name]))

  const check = async () => {
    stop.current = false
    setMsg(null)
    setChanges(null)
    const found: Change[] = []
    let notFound = 0
    for (let i = 0; i < albums.length && !stop.current; i++) {
      setRun({ i, n: albums.length })
      const a = albums[i]
      const artist = (a.artist_id && nameOf.get(a.artist_id)) || ''
      try {
        const r = await releaseType(a.title, artist)
        const by =
          r.spotify && r.apple
            ? r.spotify === r.apple
              ? 'Spotify và Apple Music'
              : `Spotify (Apple Music ghi ${r.apple})`
            : r.spotify
              ? 'Spotify'
              : 'Apple Music'
        if (!r.kind) notFound++
        else if (r.kind !== kindOf(a.type)) found.push({ id: a.id, title: a.title, artist, from: kindOf(a.type), to: r.kind, by, on: true })
      } catch {
        setMsg({ ok: false, text: 'Apple Music đang từ chối tra cứu (quá nhiều lượt). Thử lại sau vài phút.' })
        break
      }
    }
    setRun(null)
    setMissing(notFound)
    setChanges(found)
  }

  const apply = async () => {
    const list = (changes ?? []).filter((c) => c.on)
    setSaving(true)
    try {
      for (const c of list) {
        const { error } = await supabase!.from('albums').update({ type: c.to }).eq('id', c.id)
        if (error) throw new Error(error.message)
      }
      setChanges((cs) => (cs ?? []).filter((c) => !c.on))
      setMsg({ ok: true, text: `Đã đổi loại cho ${list.length} bản phát hành.` })
      await onSaved()
    } catch (err) {
      setMsg({ ok: false, text: viError(err) })
    } finally {
      setSaving(false)
    }
  }

  const picked = (changes ?? []).filter((c) => c.on).length
  return (
    <section className="mb-6 rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <span className="bg-brand flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-on-accent">
          <Disc3 size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-[1.3] font-extrabold tracking-[-0.01em]">Album, EP hay đĩa đơn</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-subdued">
            So từng bản phát hành với Spotify và Apple Music (Spotify gọi EP là đĩa đơn từ 4 bài trở lên, Apple ghi "Suýt 1 - EP") rồi liệt
            kê chỗ khác. Bạn tick chọn rồi mới đổi, loại bạn tự chọn không bị thay. Bài tải lên hàng loạt về sau tự lấy đúng loại.
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {run ? (
          <>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm">
                <Loader2 size={15} className="animate-spin text-accent" />
                <span>
                  Đang so với Spotify và Apple Music: {run.i + 1}/{run.n}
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
        ) : (
          <button
            type="button"
            onClick={() => void check()}
            className="flex items-center gap-2 rounded-full bg-white/[0.06] px-5 py-2.5 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/10"
          >
            <Disc3 size={16} /> Kiểm tra {albums.length} bản phát hành
          </button>
        )}
        {msg && <span className={`text-sm ${msg.ok ? 'text-jade' : 'text-amber-300'}`}>{msg.text}</span>}
      </div>

      {changes && !run && (
        <div className="mt-4">
          {changes.length ? (
            <>
              <ul className="space-y-1.5">
                {changes.map((c) => (
                  <li key={c.id}>
                    <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-white/[0.03] px-3.5 py-2.5 ring-1 ring-white/[0.06] hover:bg-white/[0.05]">
                      <input
                        type="checkbox"
                        checked={c.on}
                        onChange={(e) => setChanges((cs) => (cs ?? []).map((x) => (x.id === c.id ? { ...x, on: e.target.checked } : x)))}
                        className="h-4 w-4 accent-[var(--color-accent)]"
                      />
                      <span className="min-w-0 flex-1 truncate text-sm">
                        <b>{c.title}</b>
                        {c.artist && <span className="text-subdued"> · {c.artist}</span>}
                      </span>
                      <span className="shrink-0 text-sm tabular-nums">
                        <span className="text-subdued">{c.from}</span> → <b className="text-accent">{c.to}</b>
                        <span className="ml-2 text-xs text-subdued">theo {c.by}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                disabled={!picked || saving}
                onClick={() => void apply()}
                className="bg-brand mt-3 flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-on-accent transition hover:brightness-110 disabled:opacity-50"
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Đổi {picked} bản phát hành
              </button>
            </>
          ) : (
            <p className="flex items-center gap-2 text-sm font-semibold text-jade">
              <Check size={16} /> Mọi bản phát hành Spotify và Apple Music có đều đã đúng loại
            </p>
          )}
          {missing > 0 && (
            <p className="mt-2 text-xs text-subdued">
              {missing} bản phát hành Spotify và Apple Music đều không có (hoặc tên khác), giữ nguyên loại đang chọn.
            </p>
          )}
        </div>
      )}
    </section>
  )
}
