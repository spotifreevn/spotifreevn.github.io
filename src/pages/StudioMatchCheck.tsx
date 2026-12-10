import { Check, ExternalLink, Loader2, ScanSearch, Undo2, Wand2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { viError } from '../lib/errors'
import { bare, certainty, fold, identify, SURE, spotifyState, type Found } from '../lib/songMatch'
import { supabase, type DbAlbum, type DbSong } from '../lib/supabase'
import { toast } from '../store/ui'
import { UpdateFunction } from './StudioArtists'

/**
 * Studio → Bài hát → "Kiểm tra nhận diện": every song already on Spotifree is recognised again, for real, on Apple
 * Music and Spotify (as if it were dropped into Nhập hàng loạt as "Nghệ sĩ - Tên bài"), and what was found is set
 * beside what's saved. The check itself changes nothing. "Sửa cho giống" then writes, for songs recognised for sure
 * on the release they're saved on, the name, year and track number as Spotify / Apple Music give them, and the
 * album's year. Artists and which release a song is on are never changed here (that would break the links between
 * artists, albums and songs): those are listed to be fixed by hand. Every change can be undone.
 */

type Song = DbSong & { performers: string }
type Verdict = 'same' | 'diff' | 'likely' | 'none' | 'error'
type SongFields = { title: string; year: number | null; track_number: number | null }
interface Result {
  id: string
  title: string
  performers: string
  verdict: Verdict
  best?: Found
  /** Fields that differ: label, saved, found, whether "Sửa cho giống" fixes it. */
  diffs: [string, string, string, boolean][]
  /** What "Sửa cho giống" writes, and what's saved now. */
  fix?: Partial<SongFields>
  was: SongFields
  /** The album's year as found, when it's another. */
  albumYear?: { id: string; title: string; from: number | null; to: number }
}
interface Done {
  songs: { id: string; was: Partial<SongFields>; now: Partial<SongFields> }[]
  albums: { id: string; was: number | null; now: number }[]
}

const SOURCE = { apple: 'Apple Music', spotify: 'Spotify', both: 'Apple Music + Spotify' } as const
const hasFeat = (s: string) => /[([](feat|ft|with|với)(\.|\s)/i.test(s)

/** Only the row as it was read: a value someone changed since is left alone. */
function sameAs<T extends { eq: (c: string, v: unknown) => T; is: (c: string, v: null) => T }>(q: T, fields: Record<string, unknown>) {
  for (const [k, v] of Object.entries(fields)) q = v === null || v === undefined ? q.is(k, null) : q.eq(k, v)
  return q
}

export function MatchCheck({ songs, albums, onSaved }: { songs: Song[]; albums: DbAlbum[]; onSaved: () => Promise<void> }) {
  const [phase, setPhase] = useState<'idle' | 'running' | 'finished'>('idle')
  const [results, setResults] = useState<Result[]>([])
  const [done, setDone] = useState(0)
  const [spotify, setSpotify] = useState(spotifyState)
  const [saving, setSaving] = useState(false)
  const [applied, setApplied] = useState<Done | null>(null)
  const stop = useRef(false)

  const check = async () => {
    stop.current = false
    setResults([])
    setApplied(null)
    setDone(0)
    setPhase('running')
    const albumOf = new Map(albums.map((a) => [a.id, a]))
    for (const [i, s] of songs.entries()) {
      if (stop.current) break
      const artists = s.performers.split(/\s*,\s*/).filter(Boolean)
      const album = s.album_id ? albumOf.get(s.album_id) : undefined
      // A single is saved as a release of its own ("Đĩa đơn") or as no album at all.
      const savedAlbum = album && album.type !== 'Đĩa đơn' ? album.title : ''
      const was: SongFields = { title: s.title, year: s.year, track_number: s.track_number }
      let r: Result
      try {
        const found = await identify({
          title: s.title,
          artists: artists.slice(0, 1),
          text: `${artists[0] ?? ''} - ${s.title}`,
          duration: s.duration,
          firmArtist: true,
        })
        const look = certainty(found)
        const best = found[0]
        // The song on the release it's saved on (Spotify and Apple Music list its single and its album apart).
        const ref = found.find((f) => fold(f.album) === fold(savedAlbum) && bare(f.title) === bare(s.title)) ?? best
        const onRelease = !!ref && fold(ref.album) === fold(savedAlbum)
        const sure = look === 'sure' && !!ref && ref.score >= SURE
        const diffs: Result['diffs'] = []
        const fix: Partial<SongFields> = {}
        let albumYear: Result['albumYear']
        if (ref) {
          if (bare(ref.title) !== bare(s.title)) {
            const title = hasFeat(s.title) ? ref.title : ref.title.replace(/\s*[([](feat|ft|with|với)(\.|\s)[^)\]]*[)\]]/gi, '').trim()
            diffs.push(['Tên bài', s.title, title, sure])
            if (sure) fix.title = title
          }
          const theirs = new Set(ref.artists.map(fold))
          if (!artists.some((a) => theirs.has(fold(a)))) diffs.push(['Nghệ sĩ', s.performers, ref.artists.join(', '), false])
          if (!onRelease) diffs.push(['Album', savedAlbum || 'Đĩa đơn', ref.album || 'Đĩa đơn', false])
          if (onRelease && ref.track && s.track_number !== ref.track) {
            diffs.push(['Số thứ tự', s.track_number ? String(s.track_number) : 'chưa có', String(ref.track), sure])
            if (sure) fix.track_number = ref.track
          }
          // The year of the release it's on (a single and the album it's on later can be years apart).
          if (onRelease && ref.year && String(s.year ?? '') !== ref.year) {
            diffs.push(['Năm', s.year ? String(s.year) : 'chưa có', ref.year, sure])
            if (sure) fix.year = Number(ref.year)
          }
          if (sure && onRelease && album && album.type !== 'Đĩa đơn' && ref.year && String(album.year ?? '') !== ref.year)
            albumYear = { id: album.id, title: album.title, from: album.year, to: Number(ref.year) }
        }
        const verdict: Verdict = look === 'none' ? 'none' : look === 'likely' ? 'likely' : diffs.length ? 'diff' : 'same'
        r = {
          id: s.id,
          title: s.title,
          performers: s.performers,
          verdict,
          best: ref,
          diffs,
          was,
          albumYear,
          ...(Object.keys(fix).length ? { fix } : {}),
        }
      } catch {
        r = { id: s.id, title: s.title, performers: s.performers, verdict: 'error', diffs: [], was }
      }
      setResults((rs) => [...rs, r])
      setDone(i + 1)
      setSpotify(spotifyState)
    }
    setPhase('finished')
  }

  const toFix = results.filter((r) => r.fix)
  // An album's year, when every song of it that was found agrees.
  const albumFixes = [...new Map(results.filter((r) => r.albumYear).map((r) => [r.albumYear!.id, r.albumYear!])).values()].filter((a) =>
    results.every((r) => !r.albumYear || r.albumYear.id !== a.id || r.albumYear.to === a.to),
  )
  const manual = results.filter((r) => r.verdict === 'diff' && r.diffs.some((d) => !d[3])).length

  /** "Sửa cho giống": each song (and album year) only if it's still as it was read. */
  const apply = async () => {
    setSaving(true)
    const log: Done = { songs: [], albums: [] }
    try {
      for (const r of toFix) {
        const fix = r.fix!
        const was = Object.fromEntries(Object.keys(fix).map((k) => [k, r.was[k as keyof SongFields]])) as Partial<SongFields>
        const { data, error } = await sameAs(supabase!.from('songs').update(fix).eq('id', r.id), was).select('id')
        if (error) throw new Error(error.message)
        if (data?.length) log.songs.push({ id: r.id, was, now: fix })
      }
      for (const a of albumFixes) {
        const { data, error } = await sameAs(supabase!.from('albums').update({ year: a.to }).eq('id', a.id), { year: a.from }).select('id')
        if (error) throw new Error(error.message)
        if (data?.length) log.albums.push({ id: a.id, was: a.from, now: a.to })
      }
      const fixed = new Set(log.songs.map((x) => x.id))
      setResults((rs) =>
        rs.map((r) => {
          if (!fixed.has(r.id)) return r
          const diffs = r.diffs.filter((d) => !d[3])
          return { ...r, fix: undefined, albumYear: undefined, diffs, verdict: diffs.length ? r.verdict : 'same' }
        }),
      )
      setApplied(log)
      toast(`Đã sửa ${log.songs.length} bài${log.albums.length ? ` và năm của ${log.albums.length} album` : ''}`)
    } catch (err) {
      setApplied(log.songs.length || log.albums.length ? log : null)
      toast(viError(err))
    } finally {
      setSaving(false)
      if (log.songs.length || log.albums.length) await onSaved()
    }
  }

  /** Puts back what "Sửa cho giống" changed (only what's still as it left it). */
  const undo = async () => {
    if (!applied) return
    setSaving(true)
    try {
      for (const s of applied.songs) {
        const { error } = await sameAs(supabase!.from('songs').update(s.was).eq('id', s.id), s.now)
        if (error) throw new Error(error.message)
      }
      for (const a of applied.albums) {
        const { error } = await sameAs(supabase!.from('albums').update({ year: a.was }).eq('id', a.id), { year: a.now })
        if (error) throw new Error(error.message)
      }
      setApplied(null)
      toast('Đã hoàn tác, bấm Kiểm tra lại để xem')
      await onSaved()
    } catch (err) {
      toast(viError(err))
    } finally {
      setSaving(false)
    }
  }

  const count = (v: Verdict) => results.filter((r) => r.verdict === v).length
  const fromBoth = results.filter((r) => r.best?.source === 'both').length
  const shown = results.filter((r) => r.verdict !== 'same')
  const tone: Record<Verdict, string> = {
    same: 'text-jade',
    diff: 'text-amber-300',
    likely: 'text-amber-300',
    none: 'text-subdued',
    error: 'text-red-300',
  }
  const label: Record<Verdict, string> = {
    same: 'Khớp',
    diff: 'Khác với đã lưu',
    likely: 'Chưa chắc',
    none: 'Không tìm thấy',
    error: 'Không tra được',
  }
  return (
    <section className="mb-6 rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <ScanSearch size={18} className="shrink-0 text-accent" />
        <span className="min-w-[14rem] flex-1 text-sm">
          {phase === 'idle' ? (
            <>
              <b>Kiểm tra nhận diện</b>{' '}
              <span className="text-subdued">
                Nhận diện lại mọi bài đã đăng trên Apple Music và Spotify thật, rồi so với thông tin đang lưu. Kiểm tra không sửa gì, bạn
                bấm Sửa thì mới sửa.
              </span>
            </>
          ) : (
            <>
              <b>{phase === 'running' ? 'Đang kiểm tra' : 'Đã kiểm tra'}</b>{' '}
              <span className="text-subdued tabular-nums">
                {done}/{songs.length} · {count('same')} khớp · {count('diff')} khác · {count('likely')} chưa chắc · {count('none')} không
                tìm thấy{count('error') > 0 && ` · ${count('error')} lỗi mạng`} · {fromBoth} bài cả hai nguồn cùng có
                {spotify === 'off' && ' · không hỏi được Spotify (thiếu khóa Spotify trong Supabase)'}
              </span>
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
          <button
            type="button"
            disabled={!songs.length || saving}
            onClick={() => void check()}
            className="flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold ring-1 ring-white/15 transition hover:bg-white/10 disabled:opacity-50"
          >
            <ScanSearch size={15} /> {phase === 'finished' ? 'Kiểm tra lại' : `Kiểm tra ${songs.length} bài`}
          </button>
        )}
      </div>
      {phase === 'running' && (
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div
            className="bg-brand h-full rounded-full transition-[width] duration-500"
            style={{ width: `${Math.round((done / Math.max(1, songs.length)) * 100)}%` }}
          />
        </div>
      )}
      {spotify === 'old' && <UpdateFunction />}
      {phase === 'finished' && (toFix.length > 0 || applied) && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.03] p-3 text-sm ring-1 ring-white/[0.06]">
          <Wand2 size={17} className="shrink-0 text-accent" />
          <span className="min-w-[14rem] flex-1">
            {applied && !toFix.length ? (
              <>
                <b>
                  Đã sửa {applied.songs.length} bài{applied.albums.length > 0 && ` và năm của ${applied.albums.length} album`}
                </b>{' '}
                <span className="text-subdued">cho giống Spotify và Apple Music.</span>
              </>
            ) : (
              <>
                <b>
                  {toFix.length} bài khác Spotify và Apple Music
                  {albumFixes.length > 0 && `, ${albumFixes.length} album sai năm`}
                </b>{' '}
                <span className="text-subdued">
                  Sửa tên bài, năm và số thứ tự theo đúng bản phát hành bài đang nằm trong (chỉ những bài nhận ra chắc chắn).
                  {manual > 0 && ` Nghệ sĩ hay việc bài là đĩa đơn hay trong album thì không tự đổi: ${manual} bài ghi "sửa tay" bên dưới.`}
                </span>
              </>
            )}
          </span>
          {applied && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void undo()}
              className="flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold ring-1 ring-white/15 transition hover:bg-white/10 disabled:opacity-60"
            >
              <Undo2 size={15} /> Hoàn tác
            </button>
          )}
          {toFix.length > 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void apply()}
              className="bg-brand flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-on-accent transition hover:brightness-110 disabled:opacity-60"
            >
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Sửa {toFix.length} bài cho giống
            </button>
          )}
        </div>
      )}
      {shown.length > 0 && (
        <ul className="mt-3 grid max-h-[32rem] gap-2 overflow-y-auto pr-1 lg:grid-cols-2">
          {shown.map((r) => (
            <li key={r.id} data-check-row className="rounded-2xl bg-white/[0.03] p-3 text-xs ring-1 ring-white/[0.06]">
              <div className="flex items-baseline gap-2">
                <b className="min-w-0 flex-1 truncate text-sm">
                  {r.title} <span className="font-normal text-subdued">· {r.performers}</span>
                </b>
                <span className={`shrink-0 font-bold ${tone[r.verdict]}`}>{label[r.verdict]}</span>
              </div>
              {r.best && (
                <p className="mt-1 text-subdued">
                  Tìm thấy: {r.best.title} · {r.best.artists.join(', ')} · {r.best.album || 'Đĩa đơn'}
                  {r.best.year && ` · ${r.best.year}`} · khớp {Math.round(r.best.score * 100)}%
                  {r.best.source && ` · ${SOURCE[r.best.source]}`}
                  {r.best.url && (
                    <a
                      href={r.best.url}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-1.5 inline-flex items-center gap-0.5 font-semibold text-accent hover:underline"
                    >
                      Mở <ExternalLink size={10} />
                    </a>
                  )}
                </p>
              )}
              {r.diffs.length > 0 && (
                <ul className="mt-1.5 space-y-0.5">
                  {r.diffs.map(([what, saved, found, auto]) => (
                    <li key={what}>
                      <span className="text-subdued">{what}:</span> đang lưu <b>{saved}</b> → tìm thấy{' '}
                      <b className="text-accent">{found}</b>
                      {!auto && (
                        <span className="ml-1.5 rounded-full bg-white/10 px-1.5 py-px text-[10px] font-bold text-subdued">sửa tay</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {r.verdict === 'none' && fold(r.title) === fold(r.performers.split(',')[0] ?? '') && (
                <p className="mt-1 text-amber-300">Tên bài đang trùng tên nghệ sĩ: có thể bài này bị đặt sai tên khi đăng.</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
