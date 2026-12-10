import {
  Check,
  ChevronDown,
  FileAudio,
  ImagePlus,
  Loader2,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Trash2,
  TriangleAlert,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { VN_GENRES } from '../data/catalog'
import { readId3 } from '../lib/id3'
import { findLyrics, SAME_LENGTH } from '../lib/lyricsLookup'
import { featNames, splitFeat, splitNames, withFeat } from '../lib/names'
import { certainty, fetchArtwork, fold, genreFrom, identify, spotifyState, type Found } from '../lib/songMatch'
import { UpdateFunction } from './StudioArtists'
import { audioDuration, ensureArtist, ensureReleaseOwner, uploadFile } from '../lib/studio'
import { supabase, type DbAlbum, type DbArtist, type DbSong } from '../lib/supabase'
import { toast } from '../store/ui'
import { analyseAndStore } from './StudioAnalysis'
import { autoGenres } from '../lib/genreAuto'
import { viError } from '../lib/errors'

/**
 * Studio → Nhập hàng loạt: drop MP3s, that's all. Each song's name and artists are read from the file's tags
 * or its name ("Nghệ sĩ - Tên bài (Official MV).mp3", "NGHỆ SĨ | TÊN BÀI | OFFICIAL MV.mp3"), then
 * "Nhận diện tự động" looks the song up (src/lib/songMatch.ts) and fills in the name with its accents, the
 * artists, the album, the year, the genre, the track number and the cover. With "Tự động hoàn toàn" on, the
 * songs it's sure about are added a few seconds later, timed lyrics included when LRCLIB has them; the
 * others wait for a look. Missing artists and albums are created, songs already on Spotifree are left out.
 */

const inputCls =
  'h-9 w-full min-w-0 rounded-lg bg-white/[0.04] px-3 text-sm text-white ring-1 ring-white/10 outline-none transition placeholder:text-white/30 hover:bg-white/[0.06] focus:bg-white/[0.06] focus:ring-2 focus:ring-accent/80 disabled:opacity-50'

const baseName = (name: string) => fold(name.replace(/\.[^.]+$/, ''))

const NOISE = /official|m\/?v\b|music video|lyric|audio|visuali[sz]er|video|\b4k\b|\bhd\b|live session|prod\.?\s|teaser|trailer/i

/** "Tên bài (Official MV) | Kênh #hashtag" → "Tên bài"; "NGHỆ SĨ | TÊN BÀI | OFFICIAL MV" → "NGHỆ SĨ - TÊN BÀI". */
function cleanTitle(s: string) {
  const parts = s
    .replace(/\.(mp3|m4a|wav|flac|ogg|aac)$/i, '')
    .replace(/_/g, ' ')
    .split(/\s*[|｜]\s*/)
    .filter((p, i) => i === 0 || (p.trim() && !NOISE.test(p)))
    .slice(0, 2)
  return parts
    .join(' - ')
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

type Look = 'wait' | 'busy' | 'sure' | 'likely' | 'none' | 'error'

/** The fields "Nhận diện" fills in, kept to undo it. */
type Filled = Pick<
  Row,
  'title' | 'artists' | 'feat' | 'album' | 'albumType' | 'albumArtist' | 'year' | 'genre' | 'track' | 'cover' | 'coverFrom' | 'coverUrl'
>

interface Row {
  key: string
  file: File
  duration: number | null
  title: string
  artists: string
  feat: string
  album: string
  /** What Apple calls the album (Album or EP), when it was recognised. */
  albumType?: 'Album' | 'EP'
  albumArtist: string
  year: string
  genre: string
  track?: number
  cover?: Blob
  coverFrom?: 'tag' | 'file' | 'pick' | 'match'
  coverUrl?: string
  /** What the file itself said, for the lookup. */
  clue: string
  /** Already on Spotifree: left out unless turned back on. */
  dup: boolean
  skip: boolean
  state: 'ready' | 'busy' | 'done' | 'error'
  msg?: string
  look: Look
  found: Found[]
  /** Which result is filled in (-1: none). */
  picked: number
  /** The fields as they were before a result was filled in. */
  before?: Filled
  /** Changed by hand: a late lookup won't overwrite it. */
  touched?: boolean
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

const AUTO_KEY = 'spotifree-studio-auto'
const COUNTDOWN = 6

// The same cover for several songs of an album: fetched once, the very same picture (uploaded once).
const artworks = new Map<string, Promise<Blob | null>>()
const artwork = (url: string) => {
  if (!artworks.has(url)) artworks.set(url, fetchArtwork(url))
  return artworks.get(url)!
}

/** Timed lyrics from LRCLIB, saved only when they were made for a recording of the same length. */
async function attachLyrics(songId: string, title: string, artists: string[], duration: number | null) {
  try {
    const found = await findLyrics({ title, artists, duration })
    const f = found.find((x) => x.synced && x.off !== null && Math.abs(x.off) <= SAME_LENGTH)
    if (!f) return false
    const { error } = await supabase!
      .from('song_lyrics')
      .upsert({ song_id: songId, lyrics: f.lyrics.trim(), updated_at: new Date().toISOString() })
    return !error
  } catch {
    return false
  }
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
  const [auto, setAuto] = useState(() => localStorage.getItem(AUTO_KEY) !== 'off')
  const [countdown, setCountdown] = useState<{ keys: string[]; left: number } | null>(null)
  /** Whether songs are also checked on Spotify ('old': the artist-info function has to be pasted again). */
  const [spotify, setSpotify] = useState(spotifyState)
  const picker = useRef<HTMLInputElement>(null)
  const rowsRef = useRef(rows)
  const pumping = useRef(false)
  useEffect(() => {
    rowsRef.current = rows
  }, [rows])

  // Existing artists by folded name, so "thang" or "NGỌT" become "Thắng" and "Ngọt".
  const known = useMemo(() => new Map(artists.map((a) => [fold(a.name), a.name])), [artists])
  /** "MCK" is "RPT MCK": a name that is the whole, or a whole part, of exactly one artist on Spotifree. */
  const knownAs = useCallback(
    (n: string) => {
      const f = fold(n)
      if (known.has(f)) return known.get(f)
      if (f.length < 3) return undefined
      const hits = [...known].filter(([k]) => ` ${k} `.includes(` ${f} `))
      return hits.length === 1 ? hits[0][1] : undefined
    },
    [known],
  )
  const canon = useCallback((names: string[]) => names.map((n) => knownAs(n) ?? n), [knownAs])
  const isKnown = (s: string) => splitArtists(splitFeat(s).base).some((n) => !!knownAs(n))
  /** The genre most of this artist's songs on Spotifree have, or ''. */
  const artistGenre = useCallback(
    (artists: string) => {
      const main = fold(splitArtists(artists)[0] ?? '')
      if (!main) return ''
      const count = new Map<string, number>()
      for (const s of songs)
        if (s.genre && splitArtists(s.performers).some((p) => fold(p) === main)) count.set(s.genre, (count.get(s.genre) ?? 0) + 1)
      return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
    },
    [songs],
  )

  /** "RPT MCK" and "MCK (ft. Tage)" share an artist; "RIO" and "MCK" don't. */
  const sameArtists = (a: string, b: string) => {
    const names = (s: string) => splitArtists(splitFeat(s).base).map((n) => fold(knownAs(n) ?? n))
    const theirs = names(b)
    const near = (x: string, y: string) => x === y || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `)
    return names(a).some((x) => theirs.some((y) => near(x, y)))
  }

  const isDup = useCallback(
    (title: string, main: string) => {
      const t = fold(splitFeat(title).base)
      const a = fold(splitArtists(main)[0] ?? '')
      return songs.some((s) => fold(splitFeat(s.title).base) === t && (!a || fold(s.performers).includes(a)))
    },
    [songs],
  )

  useEffect(() => () => rowsRef.current.forEach((r) => r.coverUrl && URL.revokeObjectURL(r.coverUrl)), [])

  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  /** Fill a row from a result (or undo it with null). */
  const fillFrom = useCallback(
    async (key: string, f: Found | null, picked: number) => {
      const row = rowsRef.current.find((r) => r.key === key)
      if (!row) return
      if (!f) {
        if (row.before) setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...r.before, before: undefined, picked: -1 } : r)))
        return
      }
      const keepCover = row.coverFrom === 'file' || row.coverFrom === 'pick'
      const cover = keepCover ? null : await artwork(f.artwork)
      const { base, feat } = splitFeat(f.title)
      const main = canon(f.artists.slice(0, 1).concat(f.artists.slice(1).filter((n) => !featNames(feat).some((x) => fold(x) === fold(n)))))
      const featured = canon(featNames(feat)).filter((n) => !main.some((m) => fold(m) === fold(n)))
      setRows((rs) =>
        rs.map((r) => {
          if (r.key !== key) return r
          const before: Filled = r.before ?? {
            title: r.title,
            artists: r.artists,
            feat: r.feat,
            album: r.album,
            albumType: r.albumType,
            albumArtist: r.albumArtist,
            year: r.year,
            genre: r.genre,
            track: r.track,
            cover: r.cover,
            coverFrom: r.coverFrom,
            coverUrl: r.coverUrl,
          }
          const dup = isDup(base, main.join(', '))
          return {
            ...r,
            before,
            picked,
            title: base,
            artists: main.join(', '),
            feat: featured.join(', '),
            album: f.album,
            albumType: f.albumType,
            albumArtist: f.album ? canon(f.albumArtist.split(/\s*(?:,|&)\s*/)).join(', ') : '',
            year: f.year || r.year,
            genre: genreFrom(f.genre) || r.genre,
            track: f.track,
            ...(cover ? { cover, coverFrom: 'match' as const, coverUrl: URL.createObjectURL(cover) } : {}),
            dup,
            skip: dup ? true : r.dup ? false : r.skip,
          }
        }),
      )
    },
    [canon, isDup],
  )

  /** Look songs up one after another, as long as some are waiting. */
  const pump = useCallback(async () => {
    if (pumping.current) return
    pumping.current = true
    const sureKeys: string[] = []
    try {
      for (;;) {
        await new Promise((r) => setTimeout(r, 0))
        const row = rowsRef.current.find((r) => r.look === 'wait' && r.state === 'ready')
        if (!row) break
        update(row.key, { look: 'busy' })
        rowsRef.current = rowsRef.current.map((r) => (r.key === row.key ? { ...r, look: 'busy' } : r))
        try {
          const found = await identify({
            title: row.title,
            artists: splitArtists(row.artists),
            text: row.clue,
            duration: row.duration,
            firmArtist: splitArtists(row.artists).some((n) => !!knownAs(n)),
          })
          const look = certainty(found)
          setSpotify(spotifyState)
          update(row.key, { look, found, picked: -1 })
          const now = rowsRef.current.find((r) => r.key === row.key)
          if (look !== 'none' && now && !now.touched) {
            await fillFrom(row.key, found[0], 0)
            // Found on Spotify only (it has no genres for songs): the genre of this artist's songs on Spotifree.
            const filled = rowsRef.current.find((r) => r.key === row.key)
            if (filled && !filled.genre) {
              const genre = artistGenre(filled.artists)
              if (genre) update(row.key, { genre })
            }
            if (look === 'sure') sureKeys.push(row.key)
          } else if (look === 'none' && now && !now.touched && !now.genre) {
            // Nowhere to be found (an unreleased song…): the genre of this artist's songs on Spotifree.
            const genre = artistGenre(now.artists)
            if (genre) update(row.key, { genre })
          }
        } catch {
          update(row.key, { look: 'error', found: [] })
        }
      }
    } finally {
      pumping.current = false
    }
    return sureKeys
  }, [fillFrom, knownAs, artistGenre])

  const addFiles = async (list: FileList | File[]) => {
    const files = [...list]
    const audio = files.filter((f) => f.type.startsWith('audio/') || /\.(mp3|m4a|wav|flac|ogg|aac)$/i.test(f.name))
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (!audio.length) return toast(images.length ? 'Thả kèm file nhạc (MP3) cùng với ảnh' : 'Chưa có file nhạc nào')
    setCountdown(null)
    setReading(true)
    // "Tên bài - Nghệ sĩ" or "Nghệ sĩ - Tên bài"? The side that's an artist on Spotifree, or that comes back
    // in several of the files dropped together (the same singer), is the artist.
    const sides = new Map<string, number>()
    for (const f of audio) {
      const p = cleanTitle(f.name).split(/\s+[-–—]\s+/)
      if (p.length < 2) continue
      for (const side of new Set([p[0], p[p.length - 1]].map((x) => fold(splitFeat(x).base)))) sides.set(side, (sides.get(side) ?? 0) + 1)
    }
    const artistness = (side: string) => (isKnown(side) ? 2 : 0) + ((sides.get(fold(splitFeat(side).base)) ?? 0) > 1 ? 1 : 0)
    const made: Row[] = []
    for (const file of audio) {
      if (rowsRef.current.some((r) => r.file.name === file.name && r.file.size === file.size)) continue
      const [read, duration] = await Promise.all([
        readId3(file).catch(() => ({}) as Awaited<ReturnType<typeof readId3>>),
        audioDuration(file),
      ])
      // "A - B" in the file name: the side that's a known artist is the artist.
      const named = cleanTitle(file.name).split(/\s+[-–—]\s+/)
      const nameArtistFirst = named.length >= 2 && artistness(named[0]) >= artistness(named[named.length - 1])
      const nameArtist = named.length < 2 ? '' : nameArtistFirst ? named[0] : named[named.length - 1]
      // Downloaders sometimes tag a file with another song of the same name ("Cảm Ơn - MCK.mp3" tagged as RIO's
      // "Cảm Ơn", with its album and cover). When the file name names an artist on Spotifree and the tags
      // name someone else, the tags are about another song: none of them is used.
      const tagsOff = !!read.artist && !!nameArtist && isKnown(nameArtist) && !sameArtists(read.artist, nameArtist)
      const tags: typeof read = tagsOff ? {} : read
      // Name and artists: the tags, else the file name.
      let title = cleanTitle(tags.title ?? '')
      let artist = tags.artist ?? ''
      const fromName = cleanTitle(title.includes(' - ') ? title : file.name)
      const parts = fromName.split(/\s+[-–—]\s+/)
      if ((!title || title.includes(' - ') || !artist) && parts.length >= 2) {
        const artistFirst = artistness(parts[0]) >= artistness(parts[parts.length - 1])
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
        clue: [fromName, tags.title, tags.artist].filter(Boolean).join(' '),
        dup,
        skip: dup,
        state: 'ready',
        look: 'wait',
        found: [],
        picked: -1,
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
    rowsRef.current = [...rowsRef.current, ...made]
    setRows((r) => [...r, ...made])
    setReading(false)
    void lookUp()
  }

  /** Look up what's waiting; then, in "Tự động hoàn toàn", add the sure ones after a short countdown. */
  const lookUp = async () => {
    const sure = await pump()
    if (!sure?.length || !autoRef.current) return
    await new Promise((r) => setTimeout(r, 50))
    const keys = rowsRef.current
      .filter((r) => sure.includes(r.key) && r.look === 'sure' && !r.skip && r.state === 'ready' && complete(r))
      .map((r) => r.key)
    if (keys.length) setCountdown({ keys, left: COUNTDOWN })
  }
  const autoRef = useRef(auto)
  useEffect(() => {
    autoRef.current = auto
    localStorage.setItem(AUTO_KEY, auto ? 'on' : 'off')
    if (!auto) setCountdown(null)
  }, [auto])

  const applyAll = () => {
    setRows((rs) =>
      rs.map((r) =>
        r.state === 'done'
          ? r
          : {
              ...r,
              touched: true,
              ...(all.artists.trim() ? { artists: canon(splitArtists(all.artists)).join(', ') } : {}),
              ...(all.album.trim() ? { album: all.album.trim(), albumType: undefined } : {}),
              ...(all.year.trim() ? { year: all.year.trim() } : {}),
              ...(all.genre ? { genre: all.genre } : {}),
            },
      ),
    )
    toast('Đã áp dụng cho tất cả bài')
  }

  const todo = rows.filter((r) => !r.skip && r.state !== 'done')
  const problems = todo.filter((r) => !complete(r) && r.look !== 'wait' && r.look !== 'busy')
  const looking = rows.filter((r) => r.look === 'wait' || r.look === 'busy').length
  const lookTotal = rows.filter((r) => r.state !== 'done').length
  const review = todo.filter((r) => r.look === 'likely' || r.look === 'none' || r.look === 'error').length

  const run = async (only?: string[]) => {
    const list = rowsRef.current.filter((r) => !r.skip && r.state !== 'done' && (!only || only.includes(r.key)))
    if (list.some((r) => !complete(r))) return toast('Còn bài thiếu tên hoặc nghệ sĩ')
    if (!list.length) return
    const db = supabase!
    setCountdown(null)
    setRunning(true)
    const albumIds = new Map<string, { id: string; coverFrom?: Blob }>()
    let ok = 0
    let withLyrics = 0
    const added: string[] = []
    for (const r of list) {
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
                  ...(r.albumType ? { type: r.albumType } : {}),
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
        update(r.key, { state: 'busy', msg: 'Đang tìm lời bài hát…' })
        const lyrics = await attachLyrics(song.data.id, r.title.trim(), [...main, ...featured], r.duration)
        if (lyrics) withLyrics++
        update(r.key, { state: 'done', msg: lyrics ? 'Đã thêm • có lời chạy theo nhạc' : 'Đã thêm' })
        ok++
        added.push(song.data.id)
      } catch (err) {
        update(r.key, { state: 'error', msg: viError(err) })
      }
    }
    setRunning(false)
    toast(ok ? `Đã thêm ${ok} bài hát${withLyrics ? `, ${withLyrics} bài có lời` : ''}` : 'Chưa thêm được bài nào')
    // Their genres, by the AI (when it's set up), added to the ones found here; in the background.
    autoGenres(added)
    await onSaved()
  }

  // "Tự động hoàn toàn": count down, then add.
  useEffect(() => {
    if (!countdown || running) return
    if (countdown.left <= 0) {
      void run(countdown.keys)
      return
    }
    const timer = setTimeout(() => setCountdown((c) => (c ? { ...c, left: c.left - 1 } : c)), 1000)
    return () => clearTimeout(timer)
  }, [countdown, running]) // eslint-disable-line react-hooks/exhaustive-deps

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
            Chỉ cần thả file nhạc. Studio tự nhận ra bài hát, điền tên bài có dấu, nghệ sĩ, album, năm, thể loại, số thứ tự và ảnh bìa, tự
            tạo nghệ sĩ và album còn thiếu, tìm lời chạy theo nhạc, và bỏ qua bài đã có.
          </p>
        </div>
        <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[0.04] py-2 pr-2 pl-3.5 ring-1 ring-white/[0.08]">
          <span className="text-sm leading-tight">
            <b className="block">Tự động hoàn toàn</b>
            <span className="text-xs text-subdued">Bài nhận diện chắc chắn được thêm luôn</span>
          </span>
          <input type="checkbox" role="switch" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="peer sr-only" />
          <span
            aria-hidden
            className="relative h-6 w-11 shrink-0 rounded-full bg-white/15 transition peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-white after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5"
          />
        </label>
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
        <span className="font-bold">{reading ? 'Đang đọc các file…' : 'Kéo thả file nhạc vào đây, hoặc bấm để chọn'}</span>
        <span className="text-xs text-subdued">
          MP3, M4A… tối đa 50 MB mỗi bài • Tên file kiểu tải từ YouTube cũng được • Muốn dùng ảnh riêng thì thả kèm ảnh trùng tên bài
        </span>
      </button>

      {spotify === 'old' && <UpdateFunction />}
      {looking > 0 && (
        <div className="mt-4 rounded-2xl bg-accent/[0.07] p-3.5 ring-1 ring-accent/20" role="status">
          <div className="flex items-center gap-2.5 text-sm">
            <ScanSearch size={17} className="shrink-0 text-accent" />
            <span className="min-w-0 flex-1">
              <b>Đang nhận diện bài hát</b>{' '}
              <span className="text-subdued tabular-nums">
                {lookTotal - looking}/{lookTotal} • còn khoảng {Math.max(1, Math.ceil((looking * 3.5) / 60))} phút
              </span>
            </span>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="bg-brand h-full rounded-full transition-[width] duration-500"
              style={{ width: `${Math.round(((lookTotal - looking) / Math.max(1, lookTotal)) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <>
          <details className="group mt-5 rounded-2xl bg-white/[0.03] ring-1 ring-white/[0.06]">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-xs font-bold tracking-[0.12em] text-subdued uppercase">
              <ChevronDown size={14} className="transition group-open:rotate-180" /> Điền chung cho tất cả (ít khi cần)
            </summary>
            <div className="grid gap-2 px-3 pb-3 sm:grid-cols-2 lg:grid-cols-[2fr_2fr_1fr_1.5fr_auto]">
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
          </details>

          <ul className="mt-4 space-y-2.5">
            {rows.map((r, i) => (
              <RowCard
                key={r.key}
                row={r}
                index={i}
                running={running}
                onChange={(p) => {
                  setCountdown(null)
                  update(r.key, { ...p, touched: true })
                }}
                onRemove={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                onPick={(n) => {
                  setCountdown(null)
                  void fillFrom(r.key, r.found[n], n).then(() => update(r.key, { look: 'sure', touched: true }))
                }}
                onUndo={() => {
                  setCountdown(null)
                  void fillFrom(r.key, null, -1)
                  update(r.key, { touched: true })
                }}
                onRetry={() => {
                  update(r.key, { look: 'wait', touched: false, before: undefined })
                  rowsRef.current = rowsRef.current.map((x) => (x.key === r.key ? { ...x, look: 'wait', touched: false } : x))
                  void lookUp()
                }}
              />
            ))}
          </ul>

          <div className="sticky bottom-3 z-10 mt-5 overflow-hidden rounded-2xl bg-popover/90 ring-1 ring-white/10 backdrop-blur-xl">
            {countdown && !running && (
              <div
                className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-accent/[0.08] px-3 py-2.5 text-sm"
                role="status"
              >
                <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-black text-on-accent tabular-nums">
                  {countdown.left}
                </span>
                <span className="min-w-0 flex-1">
                  Tự thêm <b>{countdown.keys.length} bài</b> đã nhận diện chắc chắn sau {countdown.left} giây
                  {review > 0 && <span className="text-subdued"> • {review} bài chờ bạn xem</span>}
                </span>
                <button
                  type="button"
                  onClick={() => setCountdown(null)}
                  className="rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 ring-white/15 transition hover:bg-white/10"
                >
                  Để tôi xem trước
                </button>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 p-3">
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
                disabled={running || !todo.length || looking > 0}
                onClick={() => void run()}
                title={looking > 0 ? 'Chờ nhận diện xong' : undefined}
                className="bg-brand flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-on-accent shadow-glow transition enabled:hover:brightness-110 disabled:opacity-50"
              >
                {running ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                {running ? 'Đang thêm…' : `Thêm ${todo.length} bài`}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

const complete = (r: Row) => !!r.title.trim() && splitArtists(r.artists).length > 0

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

/** Where a song was found. */
const SOURCE = { apple: 'Apple Music', spotify: 'Spotify', both: 'Apple Music + Spotify' } as const

const thumb = (url: string) => url.replace(/\/1000x1000bb\.jpg$/, '/120x120bb.jpg')

function LookBadge({
  r,
  onRetry,
  onUndo,
  open,
  setOpen,
}: {
  r: Row
  onRetry: () => void
  onUndo: () => void
  open: boolean
  setOpen: (v: boolean) => void
}) {
  const best = r.found[r.picked]
  const pct = best ? `khớp ${Math.round(best.score * 100)}%` : ''
  const others = r.found.length > 1 || (r.found.length === 1 && r.picked !== 0)
  const pill = 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold'
  if (r.state === 'done') return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      {r.look === 'wait' && <span className={`${pill} bg-white/[0.06] text-subdued`}>Chờ nhận diện</span>}
      {r.look === 'busy' && (
        <span className={`${pill} bg-accent/15 text-accent`}>
          <Loader2 size={12} className="animate-spin" /> Đang nhận diện…
        </span>
      )}
      {r.look === 'sure' && best && (
        <span className={`${pill} bg-jade/15 text-jade`}>
          <Sparkles size={12} /> Đã nhận diện • {pct}
          {best.source && ` • ${SOURCE[best.source]}`}
        </span>
      )}
      {r.look === 'likely' && (
        <span className={`${pill} bg-amber-400/15 text-amber-300`}>
          <TriangleAlert size={12} /> {best ? `Cần xem lại • ${pct}${best.source ? ` • ${SOURCE[best.source]}` : ''}` : 'Cần xem lại'}
        </span>
      )}
      {r.look === 'sure' && !best && <span className={`${pill} bg-white/[0.06] text-subdued`}>Bạn đã tự điền</span>}
      {r.look === 'none' && (
        <span className={`${pill} bg-white/[0.06] text-subdued`}>
          Không có trên Apple Music{spotifyState === 'ok' ? ' và Spotify' : ''} • đã điền theo tên file, xem lại rồi bấm Thêm
        </span>
      )}
      {r.look === 'error' && <span className={`${pill} bg-red-500/15 text-red-300`}>Không tra được (mạng)</span>}
      {others && r.state === 'ready' && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-subdued hover:bg-white/10 hover:text-white"
        >
          Kết quả khác ({r.found.length}) <ChevronDown size={13} className={`transition ${open ? 'rotate-180' : ''}`} />
        </button>
      )}
      {r.before && r.state === 'ready' && (
        <button
          type="button"
          onClick={onUndo}
          className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-subdued hover:bg-white/10 hover:text-white"
        >
          <Undo2 size={12} /> Dùng thông tin gốc
        </button>
      )}
      {(r.look === 'none' || r.look === 'error' || r.touched) && r.state === 'ready' && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-subdued hover:bg-white/10 hover:text-white"
        >
          <RotateCcw size={12} /> Nhận diện lại
        </button>
      )}
    </div>
  )
}

function RowCard({
  row: r,
  index,
  running,
  onChange,
  onRemove,
  onPick,
  onUndo,
  onRetry,
}: {
  row: Row
  index: number
  running: boolean
  onChange: (p: Partial<Row>) => void
  onRemove: () => void
  onPick: (n: number) => void
  onUndo: () => void
  onRetry: () => void
}) {
  const pick = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const locked = running || r.state === 'done' || r.state === 'busy'
  const missing = !complete(r) && r.look !== 'wait' && r.look !== 'busy'
  const filled = r.picked >= 0
  const mark = (on: boolean) => (filled && on ? ' ✦' : '')
  return (
    <li
      className={`rounded-2xl p-3 ring-1 transition ${
        r.state === 'done'
          ? 'bg-jade/[0.06] ring-jade/25'
          : r.state === 'error'
            ? 'bg-red-500/[0.06] ring-red-400/30'
            : r.skip
              ? 'bg-white/[0.015] opacity-60 ring-white/[0.06]'
              : r.look === 'likely' || r.look === 'none'
                ? 'bg-amber-400/[0.04] ring-amber-300/20'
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
              {r.look === 'busy' || r.look === 'wait' ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={20} />}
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

        <div className="min-w-0 flex-1">
          <div className="grid min-w-0 gap-2 md:grid-cols-[2fr_2fr_1.5fr] lg:grid-cols-[2fr_2fr_1.5fr_2fr_0.8fr_1.4fr]">
            <Labeled label={`${index + 1}. Tên bài${mark(true)}`}>
              <input disabled={locked} value={r.title} onChange={(e) => onChange({ title: e.target.value })} className={inputCls} />
            </Labeled>
            <Labeled label={`Nghệ sĩ chính${mark(true)}`}>
              <input
                disabled={locked}
                value={r.artists}
                onChange={(e) => onChange({ artists: e.target.value })}
                placeholder="Wala, Thắng"
                className={inputCls}
              />
            </Labeled>
            <Labeled label={`Khách mời (feat.)${mark(!!r.feat)}`}>
              <input disabled={locked} value={r.feat} onChange={(e) => onChange({ feat: e.target.value })} className={inputCls} />
            </Labeled>
            <Labeled label={r.album ? `Album${mark(true)}` : 'Album (trống = đĩa đơn)'}>
              <input
                disabled={locked}
                value={r.album}
                onChange={(e) => onChange({ album: e.target.value, albumType: undefined })}
                className={inputCls}
              />
            </Labeled>
            <Labeled label={`Năm${mark(!!r.year)}`}>
              <input
                disabled={locked}
                value={r.year}
                inputMode="numeric"
                onChange={(e) => onChange({ year: e.target.value })}
                className={inputCls}
              />
            </Labeled>
            <Labeled label={`Thể loại${mark(!!r.genre)}`}>
              <GenrePick value={r.genre} onChange={(genre) => onChange({ genre })} />
            </Labeled>
          </div>
          <div className="mt-2.5">
            <LookBadge r={r} onRetry={onRetry} onUndo={onUndo} open={open} setOpen={setOpen} />
          </div>
          {open && r.state === 'ready' && (
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {r.found.map((f, n) => (
                <li key={n}>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      onPick(n)
                      setOpen(false)
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl p-2 text-left ring-1 transition ${
                      n === r.picked ? 'bg-accent/10 ring-accent/40' : 'bg-white/[0.03] ring-white/[0.06] hover:bg-white/[0.07]'
                    }`}
                  >
                    {f.artwork ? (
                      <img src={thumb(f.artwork)} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <span className="h-11 w-11 shrink-0 rounded-lg bg-white/10" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">{f.title}</span>
                      <span className="block truncate text-xs text-subdued">
                        {f.artists.join(', ')} • {f.album ? `${f.albumType ?? 'Album'} ${f.album}` : 'Đĩa đơn'}
                        {f.year && ` • ${f.year}`}
                        {f.duration && ` • ${Math.floor(f.duration / 60)}:${String(f.duration % 60).padStart(2, '0')}`}
                        {f.source && ` • ${SOURCE[f.source]}`}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-bold text-subdued tabular-nums">{Math.round(f.score * 100)}%</span>
                    {n === r.picked && <Check size={15} className="shrink-0 text-accent" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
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
          <span>
            {r.coverFrom === 'tag'
              ? 'Ảnh lấy từ file nhạc'
              : r.coverFrom === 'file'
                ? 'Ảnh ghép theo tên'
                : r.coverFrom === 'match'
                  ? 'Ảnh bìa gốc của bài'
                  : 'Ảnh tự chọn'}
          </span>
        )}
        {r.track && r.album && <span>Bài số {r.track}</span>}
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
