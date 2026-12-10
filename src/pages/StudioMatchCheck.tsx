import { Check, ExternalLink, Loader2, ListOrdered, ScanSearch } from 'lucide-react'
import { useRef, useState } from 'react'
import { viError } from '../lib/errors'
import { bare, certainty, fold, identify, SURE, spotifyState, type Found } from '../lib/songMatch'
import { supabase, type DbAlbum, type DbSong } from '../lib/supabase'
import { toast } from '../store/ui'
import { UpdateFunction } from './StudioArtists'

/**
 * Studio → Bài hát → "Kiểm tra nhận diện": every song already on Spotifree is recognised again, for real, on Apple
 * Music and Spotify (as if it were dropped into Nhập hàng loạt as "Nghệ sĩ - Tên bài"), and what was found is set
 * beside what's saved. Nothing is changed by the check; the one thing it offers to write is a missing track number
 * (only where none is saved, and only from the same album, recognised for sure).
 */

type Song = DbSong & { performers: string }
type Verdict = 'same' | 'diff' | 'likely' | 'none' | 'error'
interface Result {
  id: string
  title: string
  performers: string
  verdict: Verdict
  best?: Found
  /** Fields that differ: label, saved, found. */
  diffs: [string, string, string][]
  /** Its number on the same album, when none is saved. */
  fillTrack?: number
}

const SOURCE = { apple: 'Apple Music', spotify: 'Spotify', both: 'Apple Music + Spotify' } as const

export function MatchCheck({ songs, albums, onSaved }: { songs: Song[]; albums: DbAlbum[]; onSaved: () => Promise<void> }) {
  const [filling, setFilling] = useState(false)
  const [phase, setPhase] = useState<'idle' | 'running' | 'finished'>('idle')
  const [results, setResults] = useState<Result[]>([])
  const [done, setDone] = useState(0)
  const [spotify, setSpotify] = useState(spotifyState)
  const stop = useRef(false)

  const check = async () => {
    stop.current = false
    setResults([])
    setDone(0)
    setPhase('running')
    const albumOf = new Map(albums.map((a) => [a.id, a]))
    for (const [i, s] of songs.entries()) {
      if (stop.current) break
      const artists = s.performers.split(/\s*,\s*/).filter(Boolean)
      const album = s.album_id ? albumOf.get(s.album_id) : undefined
      // A single is saved as a release of its own ("Đĩa đơn") or as no album at all.
      const savedAlbum = album && album.type !== 'Đĩa đơn' ? album.title : ''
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
        const diffs: Result['diffs'] = []
        // The same song on the album it's saved on (Spotify and Apple Music also list its single, which has no number).
        const onAlbum = savedAlbum ? found.find((f) => fold(f.album) === fold(savedAlbum) && bare(f.title) === bare(s.title)) : undefined
        const fillTrack = !s.track_number && onAlbum?.track && onAlbum.score >= SURE ? onAlbum.track : undefined
        if (fillTrack) diffs.push(['Số thứ tự', 'chưa có', String(fillTrack)])
        if (best) {
          if (bare(best.title) !== bare(s.title)) diffs.push(['Tên bài', s.title, best.title])
          const theirs = new Set(best.artists.map(fold))
          if (!artists.some((a) => theirs.has(fold(a)))) diffs.push(['Nghệ sĩ', s.performers, best.artists.join(', ')])
          if (fold(best.album) !== fold(savedAlbum)) diffs.push(['Album', savedAlbum || 'Đĩa đơn', best.album || 'Đĩa đơn'])
          if (!fillTrack && best.track && s.track_number && s.track_number !== best.track && fold(best.album) === fold(savedAlbum))
            diffs.push(['Số thứ tự', s.track_number ? String(s.track_number) : 'chưa có', String(best.track)])
          if (best.year && s.year && String(s.year) !== best.year) diffs.push(['Năm', String(s.year), best.year])
        }
        const verdict: Verdict = look === 'none' ? 'none' : look === 'likely' ? 'likely' : diffs.length ? 'diff' : 'same'
        r = { id: s.id, title: s.title, performers: s.performers, verdict, best, diffs, fillTrack }
      } catch {
        r = { id: s.id, title: s.title, performers: s.performers, verdict: 'error', diffs: [] }
      }
      setResults((rs) => [...rs, r])
      setDone(i + 1)
      setSpotify(spotifyState)
    }
    setPhase('finished')
  }

  const count = (v: Verdict) => results.filter((r) => r.verdict === v).length
  const toFill = results.filter((r) => r.fillTrack)

  /** Writes the missing track numbers, only where none is saved yet. */
  const fillTracks = async () => {
    setFilling(true)
    let n = 0
    try {
      for (const r of toFill) {
        const { data, error } = await supabase!
          .from('songs')
          .update({ track_number: r.fillTrack })
          .eq('id', r.id)
          .is('track_number', null)
          .select('id')
        if (error) throw new Error(error.message)
        if (data?.length) n++
        setResults((rs) =>
          rs.map((x) =>
            x.id === r.id
              ? {
                  ...x,
                  fillTrack: undefined,
                  diffs: x.diffs.filter((d) => d[0] !== 'Số thứ tự'),
                  verdict: x.diffs.length > 1 ? x.verdict : 'same',
                }
              : x,
          ),
        )
      }
      toast(`Đã điền số thứ tự cho ${n} bài`)
    } catch (err) {
      toast(viError(err))
    } finally {
      setFilling(false)
      if (n) await onSaved()
    }
  }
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
                Nhận diện lại mọi bài đã đăng trên Apple Music và Spotify thật, rồi so với thông tin đang lưu. Chỉ xem, không sửa gì.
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
            disabled={!songs.length}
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
      {toFill.length > 0 && phase !== 'running' && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.03] p-3 text-sm ring-1 ring-white/[0.06]">
          <ListOrdered size={17} className="shrink-0 text-accent" />
          <span className="min-w-[14rem] flex-1">
            <b>{toFill.length} bài chưa có số thứ tự trong album</b>{' '}
            <span className="text-subdued">Lấy đúng số của bài trong album đó, chỉ điền bài đang để trống, không đổi gì khác.</span>
          </span>
          <button
            type="button"
            disabled={filling}
            onClick={() => void fillTracks()}
            className="bg-brand flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-on-accent transition hover:brightness-110 disabled:opacity-60"
          >
            {filling ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Điền số thứ tự cho {toFill.length} bài
          </button>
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
                  {r.diffs.map(([what, saved, found]) => (
                    <li key={what}>
                      <span className="text-subdued">{what}:</span> đang lưu <b>{saved}</b> → tìm thấy{' '}
                      <b className="text-accent">{found}</b>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
