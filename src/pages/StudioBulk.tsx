import { Check, FileAudio, ImagePlus, Loader2, Sparkles, Trash2, TriangleAlert, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { VN_GENRES } from '../data/catalog'
import { readId3 } from '../lib/id3'
import { featNames, splitFeat, splitNames, withFeat } from '../lib/names'
import { audioDuration, ensureArtist, ensureReleaseOwner, uploadFile } from '../lib/studio'
import { supabase, type DbAlbum, type DbArtist, type DbSong } from '../lib/supabase'
import { toast } from '../store/ui'
import { analyseAndStore } from './StudioAnalysis'
import { viError } from '../lib/errors'

/**
 * Studio → Nhập hàng loạt: drop many MP3s (and their pictures) at once. Each song's
 * name, artists, album, year, genre, track number and cover are read from the file's
 * tags, or from its file name ("Nghệ sĩ - Tên bài (Official MV).mp3"); pictures with
 * the same name as a song become its cover. Missing artists and albums are created,
 * songs already on Spotifree are left out. Everything stays editable before upload.
 */

const inputCls =
  'h-9 w-full min-w-0 rounded-lg bg-white/[0.04] px-3 text-sm text-white ring-1 ring-white/10 outline-none transition placeholder:text-white/30 hover:bg-white/[0.06] focus:bg-white/[0.06] focus:ring-2 focus:ring-accent/80 disabled:opacity-50'

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const baseName = (name: string) => fold(name.replace(/\.[^.]+$/, ''))

/** "Tên bài (Official MV) | Kênh #hashtag" → "Tên bài". */
function cleanTitle(s: string) {
  return s
    .replace(/\.(mp3|m4a|wav|flac|ogg|aac)$/i, '')
    .replace(/_/g, ' ')
    .replace(/\s*[|｜].*$/, '')
    .replace(/#\S+/g, '')
    .replace(
      /\s*[([【]\s*[^)\]】]*?(official|m\/?v\b|music video|lyrics?|audio|visuali[sz]er|video|4k|\bhd\b|live session|prod\.?\s)[^)\]】]*[)\]】]/gi,
      '',
    )
    .replace(/\s+(official\s+)?(m\/?v|music video|lyrics? video|audio)$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** "A x B & C; D" → ["A", "B", "C", "D"]. */
const splitArtists = (s: string) => splitNames(s.replace(/\s+(?:x|&|và|with)\s+|[;/]/gi, ','))

interface Row {
  key: string
  file: File
  duration: number | null
  title: string
  artists: string
  feat: string
  album: string
  albumArtist: string
  year: string
  genre: string
  track?: number
  cover?: Blob
  coverFrom?: 'tag' | 'file' | 'pick'
  coverUrl?: string
  /** Already on Spotifree: left out unless turned back on. */
  dup: boolean
  skip: boolean
  state: 'ready' | 'busy' | 'done' | 'error'
  msg?: string
}

function matchGenre(tag: string | undefined) {
  if (!tag) return ''
  const t = fold(tag)
  const alias: [RegExp, string][] = [
    [/hip ?hop|trap/, 'hiphop'],
    [/rap/, 'rap'],
    [/r ?n ?b|soul/, 'rnb'],
    [/remix|edm|dance|electro|house/, 'remix'],
    [/ballad/, 'ballad'],
    [/indie/, 'indie'],
    [/acoustic/, 'acoustic'],
    [/ost|soundtrack/, 'ost'],
    [/pop/, 'vpop'],
  ]
  const byName = VN_GENRES.find((g) => fold(g.name) === t || t.includes(fold(g.name)))
  return byName?.id ?? alias.find(([re]) => re.test(t))?.[1] ?? ''
}

export function BulkImport({
  artists,
  albums,
  songs,
  onSaved,
}: {
  artists: DbArtist[]
  albums: DbAlbum[]
  songs: (DbSong & { performers: string })[]
  onSaved: () => Promise<void>
}) {
  const [rows, setRows] = useState<Row[]>([])
  const [reading, setReading] = useState(false)
  const [running, setRunning] = useState(false)
  const [over, setOver] = useState(false)
  const [all, setAll] = useState({ artists: '', album: '', year: '', genre: '' })
  const picker = useRef<HTMLInputElement>(null)

  // Existing artists by folded name, so "thang" or "NGỌT" become "Thắng" and "Ngọt".
  const known = useMemo(() => new Map(artists.map((a) => [fold(a.name), a.name])), [artists])
  const canon = (names: string[]) => names.map((n) => known.get(fold(n)) ?? n)
  const isKnown = (s: string) => splitArtists(s).some((n) => known.has(fold(n)))

  const isDup = (title: string, main: string) => {
    const t = fold(splitFeat(title).base)
    const a = fold(splitArtists(main)[0] ?? '')
    return songs.some((s) => fold(splitFeat(s.title).base) === t && (!a || fold(s.performers).includes(a)))
  }

  useEffect(() => () => rows.forEach((r) => r.coverUrl && URL.revokeObjectURL(r.coverUrl)), []) // eslint-disable-line react-hooks/exhaustive-deps

  const addFiles = async (list: FileList | File[]) => {
    const files = [...list]
    const audio = files.filter((f) => f.type.startsWith('audio/') || /\.(mp3|m4a|wav|flac|ogg|aac)$/i.test(f.name))
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (!audio.length) return toast(images.length ? 'Thả kèm file nhạc (MP3) cùng với ảnh' : 'Chưa có file nhạc nào')
    setReading(true)
    const made: Row[] = []
    for (const file of audio) {
      if (rows.some((r) => r.file.name === file.name && r.file.size === file.size)) continue
      const [tags, duration] = await Promise.all([
        readId3(file).catch(() => ({}) as Awaited<ReturnType<typeof readId3>>),
        audioDuration(file),
      ])
      // Name and artists: the tags, else the file name. "A - B": the side that's a known artist is the artist.
      let title = cleanTitle(tags.title ?? '')
      let artist = tags.artist ?? ''
      const fromName = cleanTitle(title.includes(' - ') ? title : file.name)
      const parts = fromName.split(/\s+[-–—]\s+/)
      if ((!title || title.includes(' - ') || !artist) && parts.length >= 2) {
        const artistFirst = isKnown(parts[0]) || !isKnown(parts[parts.length - 1])
        const a = artistFirst ? parts[0] : parts[parts.length - 1]
        const t = artistFirst ? parts.slice(1).join(' - ') : parts.slice(0, -1).join(' - ')
        if (!artist || title.includes(' - ') || !title) title = t
        if (!artist) artist = a
      }
      if (!title) title = fromName
      // "feat." from the title and from the artist field.
      const inTitle = splitFeat(title)
      const artistFeat = splitFeat(artist)
      const main = canon(splitArtists(artistFeat.base))
      const featured = canon([...featNames(inTitle.feat), ...featNames(artistFeat.feat)]).filter(
        (n) => !main.some((m) => fold(m) === fold(n)),
      )
      // A picture named like the song: its cover.
      const paired = images.find((im) => baseName(im.name) === baseName(file.name) || baseName(im.name) === fold(inTitle.base))
      const cover = paired ?? tags.cover
      const mainStr = main.join(', ')
      const dup = isDup(inTitle.base, mainStr)
      made.push({
        key: `${file.name}-${file.size}-${Math.random()}`,
        file,
        duration,
        title: inTitle.base,
        artists: mainStr,
        feat: featured.join(', '),
        album: cleanTitle(tags.album ?? ''),
        albumArtist: tags.albumArtist ?? '',
        year: tags.year ?? '',
        genre: matchGenre(tags.genre),
        track: tags.track,
        cover,
        coverFrom: paired ? 'file' : tags.cover ? 'tag' : undefined,
        coverUrl: cover ? URL.createObjectURL(cover) : undefined,
        dup,
        skip: dup,
        state: 'ready',
      })
    }
    // One picture left over and no cover anywhere: use it for every song without one (an album cover).
    const unpaired = images.filter((im) => !made.some((r) => r.cover === im))
    if (unpaired.length === 1)
      for (const r of made)
        if (!r.cover) {
          r.cover = unpaired[0]
          r.coverFrom = 'file'
          r.coverUrl = URL.createObjectURL(unpaired[0])
        }
    made.sort((a, b) => (a.album === b.album ? (a.track ?? 999) - (b.track ?? 999) : a.album.localeCompare(b.album)))
    setRows((r) => [...r, ...made])
    setReading(false)
  }

  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const applyAll = () => {
    setRows((rs) =>
      rs.map((r) =>
        r.state === 'done'
          ? r
          : {
              ...r,
              ...(all.artists.trim() ? { artists: canon(splitArtists(all.artists)).join(', ') } : {}),
              ...(all.album.trim() ? { album: all.album.trim() } : {}),
              ...(all.year.trim() ? { year: all.year.trim() } : {}),
              ...(all.genre ? { genre: all.genre } : {}),
            },
      ),
    )
    toast('Đã áp dụng cho tất cả bài')
  }

  const todo = rows.filter((r) => !r.skip && r.state !== 'done')
  const problems = todo.filter((r) => !r.title.trim() || !splitArtists(r.artists).length)

  const run = async () => {
    if (problems.length) return toast('Còn bài thiếu tên hoặc nghệ sĩ')
    const db = supabase!
    setRunning(true)
    const albumIds = new Map<string, { id: string; coverFrom?: Blob }>()
    let ok = 0
    for (const r of todo) {
      update(r.key, { state: 'busy', msg: 'Đang tải lên…' })
      try {
        const main = splitArtists(r.artists)
        const featured = splitArtists(r.feat).filter((n) => !main.some((m) => fold(m) === fold(n)))
        const performerIds: string[] = []
        for (const n of [...main, ...featured]) performerIds.push(await ensureArtist(n))

        // Album: none when it's a single (no album, or the album is named like the song).
        let albumId: string | null = null
        let albumCover: Blob | undefined
        const albumTitle = r.album.trim()
        if (albumTitle && fold(albumTitle) !== fold(r.title)) {
          const owner = r.albumArtist.trim() || main.join(', ')
          const key = `${fold(albumTitle)}|${fold(splitArtists(owner)[0] ?? '')}`
          let found = albumIds.get(key)
          if (!found) {
            const existing = albums.find((a) => fold(a.title) === fold(albumTitle))
            if (existing) found = { id: existing.id }
            else {
              const ownerId = await ensureReleaseOwner(owner)
              const cover = r.cover ? await uploadFile('images', asFile(r.cover, 'album')) : null
              const made = await db
                .from('albums')
                .insert({
                  title: albumTitle,
                  artist_id: ownerId,
                  cover_url: cover?.url ?? null,
                  cover_path: cover?.path ?? null,
                  year: Number(r.year) || null,
                  genre: r.genre || null,
                })
                .select('id')
                .single()
              if (made.error) throw new Error(made.error.message)
              found = { id: made.data.id, coverFrom: r.cover }
            }
            albumIds.set(key, found)
          }
          albumId = found.id
          albumCover = found.coverFrom
        }

        const audio = await uploadFile('audio', r.file)
        // The song's own picture, unless it's the very picture the album already uses.
        const cover = r.cover && r.cover !== albumCover ? await uploadFile('images', asFile(r.cover, 'cover')) : null
        const title = featured.length ? withFeat(r.title, featured) : r.title.trim()
        const song = await db
          .from('songs')
          .insert({
            title,
            album_id: albumId,
            audio_url: audio.url,
            audio_path: audio.path,
            cover_url: cover?.url ?? null,
            cover_path: cover?.path ?? null,
            duration: r.duration,
            year: Number(r.year) || null,
            genre: r.genre || null,
            ...(albumId && r.track ? { track_number: r.track } : {}),
          })
          .select('id')
          .single()
        if (song.error) throw new Error(song.error.message)
        const links = await db
          .from('song_artists')
          .insert(performerIds.map((artist_id, position) => ({ song_id: song.data.id, artist_id, position })))
        if (links.error) {
          await db.from('songs').delete().eq('id', song.data.id)
          await db.storage.from('audio').remove([audio.path])
          throw new Error(links.error.message)
        }
        update(r.key, { state: 'busy', msg: 'Đang phân tích nhịp, tông…' })
        await analyseAndStore(song.data.id, r.file)
        update(r.key, { state: 'done', msg: 'Đã thêm' })
        ok++
      } catch (err) {
        update(r.key, { state: 'error', msg: viError(err) })
      }
    }
    setRunning(false)
    toast(ok ? `Đã thêm ${ok} bài hát` : 'Chưa thêm được bài nào')
    await onSaved()
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    if (!running) void addFiles(e.dataTransfer.files)
  }

  return (
    <section className="mb-6 rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <span className="bg-brand flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-on-accent">
          <Sparkles size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold tracking-[-0.01em]">Nhập hàng loạt</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-subdued">
            Thả nhiều file nhạc cùng lúc, kèm ảnh bìa nếu có. Studio tự đọc tên bài, nghệ sĩ, album, năm và ảnh có sẵn trong file (hoặc từ
            tên file kiểu "Nghệ sĩ - Tên bài.mp3"), tự tạo nghệ sĩ và album còn thiếu, bỏ qua bài đã có.
          </p>
        </div>
      </div>

      <input
        ref={picker}
        type="file"
        multiple
        accept="audio/*,.mp3,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <button
        type="button"
        disabled={running || reading}
        onClick={() => picker.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={`mt-4 flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-7 text-center transition ${
          over ? 'border-accent bg-accent/10' : 'border-white/15 hover:border-white/30 hover:bg-white/[0.03]'
        } disabled:opacity-60`}
      >
        {reading ? <Loader2 size={26} className="animate-spin text-accent" /> : <Upload size={26} className="text-accent" />}
        <span className="font-bold">{reading ? 'Đang đọc thông tin các file…' : 'Kéo thả file nhạc và ảnh vào đây, hoặc bấm để chọn'}</span>
        <span className="text-xs text-subdued">
          MP3, M4A… tối đa 50 MB mỗi bài • Ảnh trùng tên với bài sẽ thành ảnh bìa bài đó • Một ảnh duy nhất dùng chung cho cả album
        </span>
      </button>

      {rows.length > 0 && (
        <>
          <div className="mt-5 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]">
            <div className="mb-2 text-xs font-bold tracking-[0.12em] text-subdued uppercase">
              Điền chung cho tất cả (bỏ trống thì giữ nguyên)
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[2fr_2fr_1fr_1.5fr_auto]">
              <input
                value={all.artists}
                onChange={(e) => setAll({ ...all, artists: e.target.value })}
                placeholder="Nghệ sĩ chính"
                className={inputCls}
              />
              <input
                value={all.album}
                onChange={(e) => setAll({ ...all, album: e.target.value })}
                placeholder="Album"
                className={inputCls}
              />
              <input
                value={all.year}
                onChange={(e) => setAll({ ...all, year: e.target.value })}
                placeholder="Năm"
                inputMode="numeric"
                className={inputCls}
              />
              <GenrePick value={all.genre} onChange={(genre) => setAll({ ...all, genre })} />
              <button
                type="button"
                onClick={applyAll}
                className="h-9 rounded-lg bg-white/10 px-4 text-sm font-bold transition hover:bg-white/15"
              >
                Áp dụng
              </button>
            </div>
          </div>

          <ul className="mt-4 space-y-2.5">
            {rows.map((r, i) => (
              <RowCard
                key={r.key}
                row={r}
                index={i}
                running={running}
                onChange={(p) => update(r.key, p)}
                onRemove={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
              />
            ))}
          </ul>

          <div className="sticky bottom-3 z-10 mt-5 flex flex-wrap items-center gap-3 rounded-2xl bg-popover/90 p-3 ring-1 ring-white/10 backdrop-blur-xl">
            <span className="min-w-0 flex-1 text-sm">
              <b className="tabular-nums">{todo.length}</b> bài sẽ được thêm
              {rows.some((r) => r.skip && r.state !== 'done') && (
                <span className="text-subdued"> • {rows.filter((r) => r.skip && r.state !== 'done').length} bài bỏ qua</span>
              )}
              {problems.length > 0 && <span className="text-amber-300"> • {problems.length} bài thiếu tên hoặc nghệ sĩ</span>}
            </span>
            <button
              type="button"
              disabled={running}
              onClick={() => setRows((rs) => rs.filter((r) => r.state !== 'done'))}
              className="rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-white/15 transition hover:bg-white/10 disabled:opacity-50"
            >
              Xóa bài đã xong
            </button>
            <button
              type="button"
              disabled={running || !todo.length}
              onClick={() => void run()}
              className="bg-brand flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-on-accent shadow-glow transition enabled:hover:brightness-110 disabled:opacity-50"
            >
              {running ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
              {running ? 'Đang thêm…' : `Thêm ${todo.length} bài`}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

function asFile(b: Blob, name: string) {
  if (b instanceof File) return b
  const extn = b.type.includes('png') ? 'png' : b.type.includes('webp') ? 'webp' : 'jpg'
  return new File([b], `${name}.${extn}`, { type: b.type || 'image/jpeg' })
}

function GenrePick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls} aria-label="Thể loại">
      <option value="">Thể loại</option>
      {VN_GENRES.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name}
        </option>
      ))}
    </select>
  )
}

function RowCard({
  row: r,
  index,
  running,
  onChange,
  onRemove,
}: {
  row: Row
  index: number
  running: boolean
  onChange: (p: Partial<Row>) => void
  onRemove: () => void
}) {
  const pick = useRef<HTMLInputElement>(null)
  const locked = running || r.state === 'done' || r.state === 'busy'
  const missing = !r.title.trim() || !splitArtists(r.artists).length
  return (
    <li
      className={`rounded-2xl p-3 ring-1 transition ${
        r.state === 'done'
          ? 'bg-jade/[0.06] ring-jade/25'
          : r.state === 'error'
            ? 'bg-red-500/[0.06] ring-red-400/30'
            : r.skip
              ? 'bg-white/[0.015] opacity-60 ring-white/[0.06]'
              : 'bg-white/[0.03] ring-white/[0.08]'
      }`}
    >
      <div className="flex gap-3">
        <button
          type="button"
          disabled={locked}
          onClick={() => pick.current?.click()}
          title="Đổi ảnh bìa"
          className="group relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-xl bg-white/[0.06] ring-1 ring-white/10"
        >
          {r.coverUrl ? (
            <img src={r.coverUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-subdued">
              <ImagePlus size={20} />
            </span>
          )}
          {!locked && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition group-hover:opacity-100">
              <ImagePlus size={18} />
            </span>
          )}
        </button>
        <input
          ref={pick}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onChange({ cover: f, coverFrom: 'pick', coverUrl: URL.createObjectURL(f) })
            e.target.value = ''
          }}
        />

        <div className="grid min-w-0 flex-1 gap-2 md:grid-cols-[2fr_2fr_1.5fr] lg:grid-cols-[2fr_2fr_1.5fr_2fr_0.8fr_1.4fr]">
          <Labeled label={`${index + 1}. Tên bài`}>
            <input disabled={locked} value={r.title} onChange={(e) => onChange({ title: e.target.value })} className={inputCls} />
          </Labeled>
          <Labeled label="Nghệ sĩ chính">
            <input
              disabled={locked}
              value={r.artists}
              onChange={(e) => onChange({ artists: e.target.value })}
              placeholder="Wala, Thắng"
              className={inputCls}
            />
          </Labeled>
          <Labeled label="Khách mời (feat.)">
            <input disabled={locked} value={r.feat} onChange={(e) => onChange({ feat: e.target.value })} className={inputCls} />
          </Labeled>
          <Labeled label="Album (trống = đĩa đơn)">
            <input disabled={locked} value={r.album} onChange={(e) => onChange({ album: e.target.value })} className={inputCls} />
          </Labeled>
          <Labeled label="Năm">
            <input
              disabled={locked}
              value={r.year}
              inputMode="numeric"
              onChange={(e) => onChange({ year: e.target.value })}
              className={inputCls}
            />
          </Labeled>
          <Labeled label="Thể loại">
            <GenrePick value={r.genre} onChange={(genre) => onChange({ genre })} />
          </Labeled>
        </div>

        <button
          type="button"
          disabled={locked}
          onClick={onRemove}
          aria-label="Bỏ bài này khỏi danh sách"
          title="Bỏ khỏi danh sách"
          className="self-start rounded-full p-2 text-subdued transition hover:bg-white/10 hover:text-white disabled:opacity-30"
        >
          {r.state === 'done' ? <Check size={16} className="text-jade" /> : <X size={16} />}
        </button>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 pl-[84px] text-xs text-subdued">
        <span className="flex min-w-0 items-center gap-1.5">
          <FileAudio size={13} className="shrink-0" /> <span className="truncate">{r.file.name}</span>
        </span>
        {r.duration && (
          <span className="tabular-nums">
            {Math.floor(r.duration / 60)}:{String(r.duration % 60).padStart(2, '0')}
          </span>
        )}
        {r.coverFrom && (
          <span>{r.coverFrom === 'tag' ? 'Ảnh lấy từ file nhạc' : r.coverFrom === 'file' ? 'Ảnh ghép theo tên' : 'Ảnh tự chọn'}</span>
        )}
        {r.dup && r.state !== 'done' && (
          <label className="flex cursor-pointer items-center gap-1.5 text-amber-300">
            <TriangleAlert size={13} /> Đã có trên Spotifree
            <input
              type="checkbox"
              disabled={locked}
              checked={!r.skip}
              onChange={(e) => onChange({ skip: !e.target.checked })}
              className="accent-[var(--color-accent)]"
            />
            <span>vẫn thêm</span>
          </label>
        )}
        {!r.dup && r.state === 'ready' && !locked && (
          <button type="button" onClick={() => onChange({ skip: !r.skip })} className="flex items-center gap-1 hover:text-white">
            <Trash2 size={12} /> {r.skip ? 'Thêm lại bài này' : 'Bỏ qua bài này'}
          </button>
        )}
        {missing && r.state !== 'done' && !r.skip && <span className="text-amber-300">Cần tên bài và nghệ sĩ</span>}
        {r.msg && (
          <span
            className={`flex items-center gap-1.5 ${r.state === 'error' ? 'text-red-300' : r.state === 'done' ? 'text-jade' : 'text-accent'}`}
          >
            {r.state === 'busy' && <Loader2 size={12} className="animate-spin" />}
            {r.msg}
          </span>
        )}
      </div>
    </li>
  )
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block truncate text-[11px] font-semibold text-subdued">{label}</span>
      {children}
    </label>
  )
}
