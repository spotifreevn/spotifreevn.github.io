import { Check, ChevronDown, ChevronUp, FileSearch, Headphones, Loader2 } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { parseLyrics } from '../lib/lyrics'
import { findLyrics, lyricsOffset, SAME_LENGTH, type FoundLyrics } from '../lib/lyricsLookup'
import { splitNames } from '../lib/names'
import { supabase, type DbSong } from '../lib/supabase'
import { formatTime, LyricsPreview, SmallButton } from './StudioLyricsSync'
import { viError } from '../lib/errors'

type Song = DbSong & { performers: string }
type Have = 'none' | 'plain' | 'line' | 'word'
/** What to do with a song, in the order they're listed. */
type Group = 'add' | 'late' | 'plain' | 'length' | 'error' | 'ok' | 'manual'

interface Row {
  song: Song
  have: Have
  /** The lyrics saved now ('' when none). */
  current: string
  found: FoundLyrics[]
  pick: number
  /** The lyrics to save: the version picked, maybe moved earlier or later. */
  text: string
  /** How far the saved lyrics are from the version picked (seconds, + = later); null when it can't be told. */
  off: { shift: number; spread: number } | null
  group: Group
  checked: boolean
  open: boolean
  saved?: true | string
  /** LRCLIB couldn't be reached for this song (not the same as "no lyrics there"). */
  failed?: string
}

/** Saved lyrics this close to the version found already follow the song. */
const IN_TIME = 0.7
/** Single lines off by more than this (once the whole is lined up) need a look. */
const UNEVEN = 1

const GROUPS: { id: Group; title: string; text: string }[] = [
  { id: 'add', title: 'Chưa có lời, tìm được lời khớp', text: 'Đã chọn sẵn. Lời đã canh giờ theo câu, đúng độ dài bài.' },
  {
    id: 'late',
    title: 'Lời đang có cần kiểm tra',
    text: 'Lời đã lưu chạy sớm hoặc trễ so với bản tìm được, có câu lệch nhiều, hoặc khác hẳn bản đó. Chưa chọn sẵn vì sẽ thay lời bạn đã nhập: nghe thử rồi tick để thay.',
  },
  { id: 'plain', title: 'Đang là lời thường, tìm được lời có giờ', text: 'Tick để thay bằng lời chạy theo bài hát.' },
  {
    id: 'length',
    title: 'Tìm được lời nhưng độ dài bài khác',
    text: 'Có thể là bản thu khác (dạo đầu dài hơn, bản cắt…). Nghe thử, dời cho khớp rồi mới tick.',
  },
  {
    id: 'error',
    title: 'Chưa tìm được vì lỗi mạng',
    text: 'LRCLIB không trả lời lúc tìm (không có nghĩa là không có lời). Bấm "Tìm lại các bài này".',
  },
  { id: 'ok', title: 'Đã có lời khớp', text: 'Không cần làm gì.' },
  {
    id: 'manual',
    title: 'Không tìm được lời có giờ',
    text: 'LRCLIB đôi lúc bận và trả lời "không có" dù có lời: bấm "Tìm lại các bài này" trước. Vẫn không có thì mở bài ở danh sách bên dưới (Sửa) → dán lời → "Canh nhịp" để tự canh.',
  },
]

/** Studio: find timed lyrics for every song at once, then save the ones chosen. */
export function LyricsLibraryPanel({ songs, onDone }: { songs: Song[]; onDone: () => Promise<void> }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [scan, setScan] = useState<{ i: number; n: number; again?: boolean } | null>(null)
  const [saving, setSaving] = useState<{ i: number; n: number } | null>(null)
  const [error, setError] = useState('')
  // The results can be folded away once looked at (and opened again without searching again).
  const [open, setOpen] = useState(true)
  const stop = useRef(false)
  if (!songs.length || !supabase) return null
  const db = supabase

  const start = async () => {
    stop.current = false
    setError('')
    setRows(null)
    setOpen(true)
    const { data, error } = await db.from('song_lyrics').select('song_id, lyrics')
    if (error) {
      return setError(
        /song_lyrics|schema cache|does not exist/i.test(error.message)
          ? 'Chưa có bảng lời bài hát: hãy chạy supabase/features.sql trong Supabase → SQL Editor.'
          : 'Không tải được lời đã lưu. Kiểm tra mạng rồi thử lại.',
      )
    }
    const saved = new Map((data ?? []).map((r) => [r.song_id as string, (r.lyrics as string) ?? '']))
    const out: Row[] = []
    let next = 0
    let done = 0
    setScan({ i: 0, n: songs.length })
    // A few at a time: quick, without flooding LRCLIB.
    const worker = async () => {
      while (next < songs.length && !stop.current) {
        const song = songs[next++]
        out.push(makeRow(song, saved.get(song.id) ?? '', await lookUp(song)))
        setScan({ i: ++done, n: songs.length })
      }
    }
    await Promise.all([worker(), worker()])
    // LRCLIB sometimes answers "nothing" while it is busy, for songs it does have: ask once more
    // for those, one at a time and slowly, before calling them not found.
    const empty = out.filter((r) => !r.found.length && !r.failed)
    for (const [i, r] of empty.entries()) {
      if (stop.current) break
      setScan({ i: i + 1, n: empty.length, again: true })
      await new Promise((res) => setTimeout(res, 800))
      out[out.indexOf(r)] = makeRow(r.song, r.current, await lookUp(r.song))
    }
    const order = new Map(songs.map((s, i) => [s.id, i]))
    setRows(out.sort((a, b) => order.get(a.song.id)! - order.get(b.song.id)!))
    setScan(null)
  }

  const retry = async (list: Row[]) => {
    setScan({ i: 0, n: list.length })
    for (const [i, r] of list.entries()) {
      const row = makeRow(r.song, r.current, await lookUp(r.song))
      setRows((rs) => rs && rs.map((x) => (x.song.id === r.song.id ? row : x)))
      setScan({ i: i + 1, n: list.length })
    }
    setScan(null)
  }

  const update = (id: string, change: Partial<Row>) => setRows((rs) => rs && rs.map((r) => (r.song.id === id ? { ...r, ...change } : r)))
  const chosen = rows?.filter((r) => r.checked && r.saved !== true) ?? []

  const save = async () => {
    setSaving({ i: 0, n: chosen.length })
    for (const [i, r] of chosen.entries()) {
      setSaving({ i: i + 1, n: chosen.length })
      const { error } = await db
        .from('song_lyrics')
        .upsert({ song_id: r.song.id, lyrics: r.text.trim(), updated_at: new Date().toISOString() })
      update(r.song.id, error ? { saved: viError(error.message) } : { saved: true, checked: false })
    }
    setSaving(null)
    await onDone()
  }

  const counts = rows ? Object.fromEntries(GROUPS.map((g) => [g.id, rows.filter((r) => r.group === g.id).length])) : null
  const withLyrics = rows?.filter((r) => r.have !== 'none' || r.saved === true).length
  const toCheck = rows?.filter((r) => r.group !== 'ok' && r.saved !== true).length ?? 0

  return (
    <section className="mb-8 rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6" aria-label="Lời bài hát cho cả thư viện">
      <div className="flex flex-wrap items-start gap-4">
        <span className="bg-brand flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-on-accent">
          <FileSearch size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-[1.25] font-extrabold tracking-[-0.01em]">Lời bài hát cho cả thư viện</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-subdued">
            Tìm lời đã canh giờ cho mọi bài trên LRCLIB (kho lời bài hát miễn phí do người dùng đóng góp; chỉ lấy lời, không lấy nhạc), so
            với lời đang có, rồi lưu những bài bạn chọn. Lời đã nhập không bị thay nếu bạn không tick.
          </p>
        </div>
        {rows && (
          <div className="text-right text-sm">
            <div className="text-2xl font-black tabular-nums">
              {withLyrics}/{rows.length}
            </div>
            <div className="text-xs text-subdued">bài có lời</div>
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {scan ? (
          <>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm">
                <Loader2 size={15} className="animate-spin text-accent" />
                {scan.again ? 'Tìm lại bài chưa thấy lời' : 'Đang tìm lời'} {scan.i}/{scan.n}…
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="bg-brand h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${(scan.i / scan.n) * 100}%` }}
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
            disabled={!!saving}
            onClick={() => void start()}
            className="bg-brand flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-on-accent shadow-glow transition hover:brightness-110 disabled:opacity-50"
          >
            <FileSearch size={16} /> {rows ? 'Tìm lại' : `Tìm lời cho ${songs.length} bài`}
          </button>
        )}
        {rows && !scan && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-semibold ring-1 ring-white/15 transition hover:bg-white/10"
          >
            {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />} {open ? 'Thu gọn' : 'Xem kết quả'}
          </button>
        )}
        {rows && !scan && !open && (
          <span className="text-sm text-subdued">{toCheck ? `${toCheck} bài cần xem` : 'Không có bài nào cần làm thêm.'}</span>
        )}
        {error && <span className="text-sm text-amber-300">{error}</span>}
      </div>

      {rows && counts && open && (
        <div className="mt-5 space-y-6">
          {GROUPS.filter((g) => counts[g.id]).map((g) => {
            const list = rows.filter((r) => r.group === g.id)
            const tickable = g.id !== 'ok' && g.id !== 'manual' && g.id !== 'error'
            const allOn = list.every((r) => r.checked || r.saved === true)
            return (
              <div key={g.id} data-group={g.id}>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h3 className="leading-[1.25] font-bold">
                    {g.title} <span className="text-subdued">({list.length})</span>
                  </h3>
                  {(g.id === 'error' || g.id === 'manual') && !scan && (
                    <button type="button" onClick={() => void retry(list)} className="text-xs font-bold text-accent hover:underline">
                      Tìm lại các bài này
                    </button>
                  )}
                  {tickable && (
                    <button
                      type="button"
                      onClick={() => list.forEach((r) => r.saved !== true && update(r.song.id, { checked: !allOn }))}
                      className="text-xs font-bold text-accent hover:underline"
                    >
                      {allOn ? 'Bỏ chọn cả nhóm' : 'Chọn cả nhóm'}
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-subdued">{g.text}</p>
                <ul className="mt-2 space-y-1.5">
                  {list.map((r) => (
                    <SongRow key={r.song.id} row={r} tickable={tickable} onChange={(c) => update(r.song.id, c)} />
                  ))}
                </ul>
              </div>
            )
          })}

          <div className="sticky bottom-0 -mx-5 flex flex-wrap items-center gap-3 border-t border-white/10 bg-surface/95 px-5 py-3 backdrop-blur md:-mx-6 md:px-6">
            <button
              type="button"
              disabled={!chosen.length || !!saving}
              onClick={() => void save()}
              className="bg-brand flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-on-accent transition hover:brightness-110 disabled:opacity-40"
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
              {saving ? `Đang lưu ${saving.i}/${saving.n}…` : `Lưu lời cho ${chosen.length} bài đã chọn`}
            </button>
            <span className="text-xs text-subdued">
              Lời thuộc về tác giả bài hát. Lời từ LRCLIB do người dùng đóng góp, có thể có chỗ sai.
            </span>
          </div>
        </div>
      )}
    </section>
  )
}

function SongRow({ row: r, tickable, onChange }: { row: Row; tickable: boolean; onChange: (c: Partial<Row>) => void }) {
  const f = r.found[r.pick]
  const note: ReactNode[] = []
  if (r.have === 'word') note.push('Đã canh theo từng chữ')
  else if (r.have === 'line') note.push('Đang có lời theo câu')
  else if (r.have === 'plain') note.push('Đang có lời thường')
  if (r.off && r.have !== 'none' && Math.abs(r.off.shift) > IN_TIME)
    note.push(
      <b key="off" className="text-amber-300">
        lời đang có {r.off.shift > 0 ? 'trễ' : 'sớm'} khoảng {Math.abs(r.off.shift).toLocaleString('vi-VN')} giây
      </b>,
    )
  if (r.off && r.have !== 'none' && r.off.spread > UNEVEN)
    note.push(
      <b key="uneven" className="text-amber-300">
        có câu lệch hơn {r.off.spread.toLocaleString('vi-VN')} giây
      </b>,
    )
  if (r.off === null && (r.have === 'line' || r.have === 'word') && f?.synced)
    note.push(
      <b key="diff" className="text-amber-300">
        lời đang có khác bản tìm được, không so được giờ
      </b>,
    )
  if (f?.synced && f.off !== null && Math.abs(f.off) > SAME_LENGTH)
    note.push(`bản tìm được ${f.off > 0 ? 'dài' : 'ngắn'} hơn ${Math.abs(f.off).toLocaleString('vi-VN')} giây`)
  if (f && !f.synced) note.push('chỉ có lời thường')
  if (r.failed) note.push(`lỗi: ${r.failed}`)

  return (
    <li
      className={`rounded-xl ring-1 transition ${r.checked ? 'bg-accent/[0.08] ring-accent/40' : 'ring-white/10'}`}
      data-song-row={r.song.id}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
        {tickable ? (
          <input
            type="checkbox"
            checked={r.checked}
            disabled={r.saved === true}
            onChange={(e) => onChange({ checked: e.target.checked })}
            aria-label={`Chọn ${r.song.title}`}
            className="h-4 w-4 accent-[var(--color-accent)]"
          />
        ) : (
          <span className="w-4" />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm">
            <b>{r.song.title}</b> <span className="text-subdued">· {r.song.performers}</span>
          </div>
          {note.length > 0 && (
            <div className="text-xs text-subdued">
              {note.map((n, i) => (
                <span key={i}>
                  {i > 0 && ' · '}
                  {n}
                </span>
              ))}
            </div>
          )}
        </div>
        {r.saved === true && (
          <span className="flex items-center gap-1 text-xs font-bold text-jade">
            <Check size={14} /> Đã lưu
          </span>
        )}
        {typeof r.saved === 'string' && <span className="text-xs text-amber-300">Lỗi: {r.saved}</span>}
        {f?.synced && (
          <SmallButton onClick={() => onChange({ open: !r.open })} pressed={r.open}>
            <Headphones size={15} /> Nghe thử
          </SmallButton>
        )}
      </div>
      {r.open && f && (
        <div className="border-t border-white/10 px-3 pb-3">
          {r.found.length > 1 && (
            <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-subdued">Bản lời:</span>
              <select
                value={r.pick}
                onChange={(e) => {
                  const pick = Number(e.target.value)
                  onChange({ pick, text: r.found[pick].lyrics, off: offsetOf(r.current, r.found[pick]) })
                }}
                className="max-w-full rounded-lg bg-black/40 px-2 py-1 ring-1 ring-white/10"
              >
                {r.found.map((x, i) => (
                  <option key={i} value={i}>
                    {x.track} — {x.artist}
                    {x.album ? ` · ${x.album}` : ''} · {formatTime(x.duration)} · {x.synced ? 'có giờ' : 'lời thường'}
                  </option>
                ))}
              </select>
            </label>
          )}
          {f.synced ? (
            <LyricsPreview
              audioUrl={r.song.audio_url}
              value={r.text}
              onChange={(text) => onChange({ text })}
              onClose={() => onChange({ open: false })}
            />
          ) : (
            <p className="mt-3 text-sm text-subdued">Bản này là lời thường, không có giờ.</p>
          )}
        </div>
      )}
    </li>
  )
}

const offsetOf = (current: string, f: FoundLyrics | undefined) => (current && f?.synced ? lyricsOffset(current, f.lyrics) : null)

/** The song's versions on LRCLIB, or what went wrong (tried 3 times). */
async function lookUp(song: Song): Promise<FoundLyrics[] | string> {
  let problem = ''
  for (let k = 0; k < 3; k++) {
    try {
      return await findLyrics({ title: song.title, artists: splitNames(song.performers), duration: song.duration })
    } catch (e) {
      problem = viError(e)
      await new Promise((r) => setTimeout(r, 1500 * (k + 1)))
    }
  }
  return problem || 'không kết nối được'
}

function makeRow(song: Song, current: string, result: FoundLyrics[] | string): Row {
  const found = typeof result === 'string' ? [] : result
  const parsed = current.trim() ? parseLyrics(current) : null
  const have: Have = !parsed ? 'none' : parsed.lines.some((l) => l.words?.length) ? 'word' : parsed.synced ? 'line' : 'plain'
  const f = found[0]
  const exact = !!f?.synced && (f.off === null || Math.abs(f.off) <= SAME_LENGTH)
  const off = have === 'line' || have === 'word' ? offsetOf(current, f) : null
  const group: Group = !f?.synced
    ? have === 'none' || have === 'plain'
      ? 'manual'
      : 'ok'
    : have === 'none'
      ? exact
        ? 'add'
        : 'length'
      : have === 'plain'
        ? exact
          ? 'plain'
          : 'length'
        : off === null || Math.abs(off.shift) > IN_TIME || off.spread > UNEVEN
          ? 'late'
          : 'ok'
  if (typeof result === 'string')
    return { song, have, current, found, pick: 0, text: '', off: null, group: 'error', checked: false, open: false, failed: result }
  return { song, have, current, found, pick: 0, text: f?.lyrics ?? '', off, group, checked: group === 'add', open: false }
}
