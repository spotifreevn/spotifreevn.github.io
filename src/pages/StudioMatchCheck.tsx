import { Check, ExternalLink, Loader2, ScanSearch, Undo2, Wand2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { VN_GENRES } from '../data/catalog'
import { viError } from '../lib/errors'
import * as match from '../lib/songMatch'
import { bare, certainty, fold, genreFrom, identify, SURE, type Found } from '../lib/songMatch'
import { supabase, type DbAlbum, type DbArtist, type DbSong } from '../lib/supabase'
import { toast } from '../store/ui'
import { UpdateFunction } from './StudioArtists'

/**
 * Studio → Bài hát → "Kiểm tra nhận diện": every song already on Spotifree is recognised again, for real, on Apple
 * Music and Spotify (as if it were dropped into Nhập hàng loạt as "Nghệ sĩ - Tên bài"), and what was found is set
 * beside what's saved. The check itself changes nothing. "Sửa cho giống" then writes, for songs recognised for sure
 * on the release they're saved on: the name, year, track number and (when empty) genre as Spotify / Apple Music give
 * them, the artists Spotify credits that are missing (added, never taken off), and the release's name, year, kind and
 * (when empty) genre. Which release a song is on, and who owns a release, are never changed; nothing is deleted.
 * Every change can be undone.
 */

type Song = DbSong & { performers: string }
type Verdict = 'same' | 'diff' | 'likely' | 'none' | 'error'
type SongFields = { title: string; year: number | null; track_number: number | null; genre: string | null }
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
  /** Artists Spotify credits on it that it doesn't have yet, in Spotify's order (added after the ones it has). */
  addArtists?: string[]
  /** The release it's on, when its name, year, kind or genre is another there. */
  albumFix?: AlbumFix[]
  /** Every release the song is on, on Spotify / Apple Music ("Đĩa đơn · 2022", "Album Gieo · 2022"). */
  releases: string[]
  /** Things kept as they are, said for the record (a single only out on an album, an artist Spotify doesn't credit…). */
  notes: string[]
  /** Spotify answered for it (found or not). When it didn't (busy, signed out), nothing is fixed on its own. */
  asked: boolean
}
type AlbumField = 'year' | 'type' | 'title' | 'genre'
type AlbumFix = { id: string; title: string; field: AlbumField; from: string | number | null; to: string | number }
interface Done {
  songs: { id: string; was: Partial<SongFields>; now: Partial<SongFields> }[]
  albums: { id: string; field: AlbumField; was: string | number | null; now: string | number }[]
  /** Artist links added (taken off again by Hoàn tác), and the artists made for them (kept). */
  links: { song_id: string; artist_id: string; name: string }[]
  made: string[]
}
type Filter = 'all' | 'auto' | 'manual' | 'likely' | 'none' | 'notes'

const kindOf = (f: Found) => f.albumType ?? 'Đĩa đơn'
const KINDS = ['Album', 'EP', 'Đĩa đơn']
const SOURCE = { apple: 'Apple Music', spotify: 'Spotify', both: 'Apple Music + Spotify' } as const
const FIELD: Record<AlbumField, string> = { year: 'năm', type: 'loại', title: 'tên', genre: 'thể loại' }
const hasFeat = (s: string) => /[([](feat|ft|with|với)(\.|\s)/i.test(s)
/** A title as written (spaces and Unicode forms aside). */
const same = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim()
/** A release name without accents, capitals, spaces or marks: "Ng'bthg" and "Ngbthg", "Suýt 1" and "suyt1". */
const loose = (s: string) => fold(s).replace(/[^a-z0-9]/g, '')
const genreName = (id: string) => VN_GENRES.find((g) => g.id === id)?.name ?? id

/** Only the row as it was read: a value someone changed since is left alone. */
function sameAs<T extends { eq: (c: string, v: unknown) => T; is: (c: string, v: null) => T }>(q: T, fields: Record<string, unknown>) {
  for (const [k, v] of Object.entries(fields)) q = v === null || v === undefined ? q.is(k, null) : q.eq(k, v)
  return q
}

export function MatchCheck({
  songs,
  albums,
  artists,
  onSaved,
}: {
  songs: Song[]
  albums: DbAlbum[]
  artists: DbArtist[]
  onSaved: () => Promise<void>
}) {
  const [phase, setPhase] = useState<'idle' | 'running' | 'finished'>('idle')
  const [results, setResults] = useState<Result[]>([])
  const [done, setDone] = useState(0)
  const [spotify, setSpotify] = useState(match.spotifyState)
  const [saving, setSaving] = useState(false)
  const [applied, setApplied] = useState<Done | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  /** Songs the admin unticked: "Sửa cho giống" leaves them (and their releases) alone. */
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const stop = useRef(false)
  const [total, setTotal] = useState(songs.length)
  const [version, setVersion] = useState(match.spotifyVersion)

  const check = async (only?: Set<string>) => {
    stop.current = false
    if (!only) setResults([])
    setApplied(null)
    setSkip(new Set())
    setFilter('all')
    setDone(0)
    setPhase('running')
    const list = only ? songs.filter((s) => only.has(s.id)) : songs
    setTotal(list.length)
    const albumOf = new Map(albums.map((a) => [a.id, a]))
    const nameOf = new Map(artists.map((a) => [a.id, a.name]))
    for (const [i, s] of list.entries()) {
      if (stop.current) break
      const missed = match.spotifyMissed
      const performers = s.performers.split(/\s*,\s*/).filter(Boolean)
      const album = s.album_id ? albumOf.get(s.album_id) : undefined
      // What it's saved as: an album, an EP or a single (a release of its own, or no release at all).
      const savedKind = !album ? 'Đĩa đơn' : KINDS.includes(album.type ?? '') ? album.type! : 'Album'
      const savedAlbum = album && savedKind !== 'Đĩa đơn' ? album.title : ''
      const was: SongFields = { title: s.title, year: s.year, track_number: s.track_number, genre: s.genre }
      let r: Result
      try {
        // Every release the song is on (its single, the album, an EP), not only the best one.
        const found = await identify(
          {
            title: s.title,
            artists: performers.slice(0, 1),
            text: `${performers[0] ?? ''} - ${s.title}`,
            duration: s.duration,
            firmArtist: true,
          },
          0,
        )
        const look = certainty(found)
        // Spotify gave an answer for this song (it may not have it): only then is anything fixed on its own.
        const asked = match.spotifyState === 'ok' && match.spotifyMissed === missed
        const best = found[0]
        const ours = new Set(performers.map(fold))
        const sameSong = (f: Found) => bare(f.title) === bare(best?.title ?? s.title) && f.artists.some((a) => ours.has(fold(a)))
        const copies = found.filter(sameSong)
        const releases = [...new Set(copies.map((f) => `${kindOf(f)}${f.album ? ` ${f.album}` : ''}${f.year ? ` · ${f.year}` : ''}`))]
        // The song on the release it's saved on: the same album or EP by name, or its single for a single (a single is
        // often saved under its own name, or with the album's name as both Spotify and Apple Music also list it).
        const onThis = (f: Found) =>
          bare(f.title) === bare(s.title) &&
          (f.album
            ? !!album && loose(bare(f.album)) === loose(bare(album.title))
            : savedKind === 'Đĩa đơn' || (!!album && bare(album.title) === bare(s.title)))
        const ref = found.find(onThis) ?? best
        const onRelease = !!ref && onThis(ref)
        // Fixed only as Spotify has it: Apple Music alone can disagree with it (Ng'bthg is 2016 there, 2017 on Spotify),
        // so what only Apple Music says, or anything while Spotify didn't answer, is shown and left for the admin.
        const known = asked && look === 'sure' && !!ref && ref.score >= SURE
        const sure = known && ref.source !== 'apple'
        const diffs: Result['diffs'] = []
        const fix: Partial<SongFields> = {}
        const albumFix: AlbumFix[] = []
        const notes: string[] = []
        let addArtists: string[] = []
        if (ref) {
          // On Spotify: its title word for word, "(feat. …)" included or left out as it has it (Apple Music writes
          // "feat." for guests Spotify credits as main artists, like Sẽ-Sẽ Mãi). Apple Music alone: guests aside.
          const onSpotify = ref.source === 'spotify' || ref.source === 'both'
          if (onSpotify ? same(ref.title) !== same(s.title) : bare(ref.title) !== bare(s.title)) {
            const title = onSpotify
              ? same(ref.title)
              : hasFeat(s.title)
                ? ref.title
                : ref.title.replace(/\s*[([](feat|ft|with|với)(\.|\s)[^)\]]*[)\]]/gi, '').trim()
            diffs.push(['Tên bài', s.title, title, sure])
            if (sure) fix.title = title
          }

          // Artists: on Spotify, every one it credits (alone, with another, or several together). Missing ones are
          // added after the ones saved; one Spotify doesn't credit is kept, only said. Apple Music alone: a glance.
          const theirs = new Set(ref.artists.map(fold))
          if (onSpotify) {
            const missing = ref.artists.filter((a) => !ours.has(fold(a)))
            const extra = performers.filter((a) => !theirs.has(fold(a)))
            if (missing.length) {
              diffs.push(['Nghệ sĩ', s.performers || 'chưa có', `${ref.artists.join(', ')} (thêm ${missing.join(', ')})`, sure])
              if (sure) addArtists = missing
            }
            if (extra.length) notes.push(`Spotify không ghi ${extra.join(', ')} ở bài này. Giữ nguyên, không gỡ.`)
          } else if (!performers.some((a) => theirs.has(fold(a)))) {
            diffs.push(['Nghệ sĩ', s.performers, ref.artists.join(', '), false])
          }

          // Singles, EPs and albums are never removed or moved: only say where Spotify / Apple Music have it.
          if (!onRelease)
            notes.push(
              `Đang lưu là ${savedAlbum ? `${savedKind} ${savedAlbum}` : 'Đĩa đơn'}; Spotify và Apple Music có bài này ở ${releases.join(', ') || 'bản khác'}${savedKind === 'Đĩa đơn' ? ' (không có bản đĩa đơn)' : ''}. Giữ nguyên, không xoá hay chuyển.`,
            )

          if (onRelease && album) {
            // The release's name as Spotify writes it (accents, capitals, marks).
            if (onSpotify && ref.album && savedKind !== 'Đĩa đơn' && same(ref.album) !== same(album.title)) {
              diffs.push([`Tên ${savedKind.toLowerCase() === 'ep' ? 'EP' : savedKind.toLowerCase()}`, album.title, same(ref.album), sure])
              if (sure) albumFix.push({ id: album.id, title: album.title, field: 'title', from: album.title, to: same(ref.album) })
            }
            // A single saved under the song's name follows the song's new name.
            if (savedKind === 'Đĩa đơn' && fix.title && same(album.title) === same(s.title))
              albumFix.push({ id: album.id, title: album.title, field: 'title', from: album.title, to: fix.title })
            // An EP saved as an album, a single saved as an album…: the release's kind as Spotify / Apple Music have it.
            if (kindOf(ref) !== savedKind) {
              diffs.push(['Loại', `${savedKind} ${album.title}`, kindOf(ref), sure])
              if (sure) albumFix.push({ id: album.id, title: album.title, field: 'type', from: album.type ?? null, to: kindOf(ref) })
            }
            // Who the release is by: shown, never changed here (it ties the release to artists' pages).
            const owner = nameOf.get(album.artist_id) ?? ''
            if (onSpotify && ref.albumArtist && owner && loose(owner) !== loose(ref.albumArtist))
              diffs.push([`Nghệ sĩ của ${savedKind === 'EP' ? 'EP' : savedKind.toLowerCase()}`, owner, ref.albumArtist, false])
          }
          if (onRelease && ref.track && s.track_number !== ref.track) {
            diffs.push(['Số thứ tự', s.track_number ? String(s.track_number) : 'chưa có', String(ref.track), sure])
            if (sure) fix.track_number = ref.track
          }
          // The year of the release it's on (a single and the album it's on later can be years apart).
          if (onRelease && ref.year && String(s.year ?? '') !== ref.year) {
            diffs.push(['Năm', s.year ? String(s.year) : 'chưa có', ref.year, sure])
            if (sure) fix.year = Number(ref.year)
          }
          if (sure && onRelease && album && ref.year && String(album.year ?? '') !== ref.year)
            albumFix.push({ id: album.id, title: album.title, field: 'year', from: album.year, to: Number(ref.year) })

          // Genre (Apple Music's; Spotify has none for songs): only where none was chosen yet.
          const genre = genreFrom(copies.find((f) => f.genre)?.genre ?? ref.genre)
          if (genre && !s.genre) {
            diffs.push(['Thể loại', 'chưa có', genreName(genre), known])
            if (known) fix.genre = genre
          }
          if (genre && known && onRelease && album && !album.genre)
            albumFix.push({ id: album.id, title: album.title, field: 'genre', from: null, to: genre })
        }
        if (!asked && match.spotifyState !== 'off' && match.spotifyState !== 'old')
          notes.push(`Spotify chưa trả lời bài này${match.spotifyWhy ? ` (${match.spotifyWhy})` : ''}: chưa sửa gì, bấm “Hỏi lại Spotify”.`)
        else if (asked && ref?.source === 'apple' && diffs.some((d) => d[0] !== 'Thể loại'))
          notes.push('Chỉ Apple Music có bài này, Spotify không có: không tự sửa theo Apple Music.')
        const verdict: Verdict = look === 'none' ? 'none' : look === 'likely' ? 'likely' : diffs.length ? 'diff' : 'same'
        r = {
          id: s.id,
          title: s.title,
          performers: s.performers,
          verdict,
          best: ref,
          diffs,
          was,
          releases,
          notes,
          asked,
          ...(addArtists.length ? { addArtists } : {}),
          ...(albumFix.length ? { albumFix } : {}),
          ...(Object.keys(fix).length ? { fix } : {}),
        }
      } catch {
        r = { id: s.id, title: s.title, performers: s.performers, verdict: 'error', diffs: [], was, releases: [], notes: [], asked: false }
      }
      setResults((rs) => (only ? rs.map((x) => (x.id === r.id ? r : x)) : [...rs, r]))
      setDone(i + 1)
      setSpotify(match.spotifyState)
      setVersion(match.spotifyVersion)
    }
    setPhase('finished')
  }

  // A release's name, year, kind or genre, when every ticked song of it that was found agrees.
  const ticked = results.filter((r) => !skip.has(r.id))
  const all = ticked.flatMap((r) => r.albumFix ?? [])
  const albumFixes = [...new Map(all.map((a) => [`${a.id}|${a.field}`, a])).values()].filter((a) =>
    all.every((b) => b.id !== a.id || b.field !== a.field || b.to === a.to),
  )
  const fixable = (r: Result) => !!(r.fix || r.addArtists || r.albumFix?.length)
  const toFix = ticked.filter((r) => r.fix || r.addArtists || r.albumFix?.some((a) => albumFixes.includes(a)))
  const multi = results.filter((r) => new Set(r.releases.map((x) => x.split(' ')[0])).size > 1).length
  const isManual = (r: Result) => r.verdict === 'diff' && r.diffs.some((d) => !d[3])
  const manual = results.filter(isManual).length
  // What "Sửa cho giống" is about to do, said in so many words.
  const plan = [
    [toFix.filter((r) => r.fix?.title).length, 'tên bài'],
    [toFix.filter((r) => r.fix?.year).length, 'năm'],
    [toFix.filter((r) => r.fix?.track_number).length, 'số thứ tự'],
    [toFix.filter((r) => r.fix?.genre).length, 'thể loại còn trống'],
    [toFix.reduce((n, r) => n + (r.addArtists?.length ?? 0), 0), 'nghệ sĩ còn thiếu (thêm vào)'],
    [albumFixes.length, 'chỗ ở album, EP, đĩa đơn'],
  ].filter(([n]) => n) as [number, string][]

  /** Artists by name: one already on Spotifree (accents and capitals aside) is used, never made again. */
  const artistByName = new Map(artists.map((a) => [fold(a.name).trim(), a.id]))

  /** "Sửa cho giống": each song, release and link only if it's still as it was read. */
  const apply = async () => {
    setSaving(true)
    const db = supabase!
    const log: Done = { songs: [], albums: [], links: [], made: [] }
    try {
      for (const r of toFix.filter((x) => x.fix)) {
        const fix = r.fix!
        const was = Object.fromEntries(Object.keys(fix).map((k) => [k, r.was[k as keyof SongFields]])) as Partial<SongFields>
        const { data, error } = await sameAs(db.from('songs').update(fix).eq('id', r.id), was).select('id')
        if (error) throw new Error(error.message)
        if (data?.length) log.songs.push({ id: r.id, was, now: fix })
      }
      for (const a of albumFixes) {
        const { data, error } = await sameAs(
          db
            .from('albums')
            .update({ [a.field]: a.to })
            .eq('id', a.id),
          { [a.field]: a.from },
        ).select('id')
        if (error) throw new Error(error.message)
        if (data?.length) log.albums.push({ id: a.id, field: a.field, was: a.from, now: a.to })
      }
      for (const r of toFix.filter((x) => x.addArtists)) {
        // The links as they are now: one added since isn't added twice; new ones go after the last.
        const cur = await db.from('song_artists').select('artist_id, position').eq('song_id', r.id)
        if (cur.error) throw new Error(cur.error.message)
        const have = new Set((cur.data ?? []).map((l) => l.artist_id as string))
        let position = Math.max(-1, ...(cur.data ?? []).map((l) => Number(l.position) || 0)) + 1
        for (const name of r.addArtists!) {
          let id = artistByName.get(fold(name).trim())
          if (!id) {
            const made = await db
              .from('artists')
              .select('id')
              .ilike(
                'name',
                name.replace(/[\\%_]/g, (c) => '\\' + c),
              )
              .limit(1)
            id = made.data?.[0]?.id as string | undefined
          }
          if (!id) {
            const made = await db.from('artists').insert({ name }).select('id').single()
            if (made.error) throw new Error(made.error.message)
            id = made.data.id as string
            log.made.push(name)
            artistByName.set(fold(name).trim(), id)
          }
          if (have.has(id)) continue
          const { error } = await db.from('song_artists').insert({ song_id: r.id, artist_id: id, position: position++ })
          if (error) throw new Error(error.message)
          have.add(id)
          log.links.push({ song_id: r.id, artist_id: id, name })
        }
      }
      const fixed = new Set(toFix.map((r) => r.id))
      setResults((rs) =>
        rs.map((r) => {
          if (!fixed.has(r.id)) return r
          const diffs = r.diffs.filter((d) => !d[3])
          return { ...r, fix: undefined, addArtists: undefined, albumFix: undefined, diffs, verdict: diffs.length ? r.verdict : 'same' }
        }),
      )
      setApplied(log)
      toast(`Đã sửa ${fixed.size} bài cho giống Spotify và Apple Music`)
    } catch (err) {
      const any = log.songs.length || log.albums.length || log.links.length
      setApplied(any ? log : null)
      toast(viError(err))
    } finally {
      setSaving(false)
      if (log.songs.length || log.albums.length || log.links.length) await onSaved()
    }
  }

  /** Puts back what "Sửa cho giống" changed (only what's still as it left it); artists it made are kept. */
  const undo = async () => {
    if (!applied) return
    setSaving(true)
    const db = supabase!
    try {
      for (const s of applied.songs) {
        const { error } = await sameAs(db.from('songs').update(s.was).eq('id', s.id), s.now)
        if (error) throw new Error(error.message)
      }
      for (const a of applied.albums) {
        const { error } = await sameAs(
          db
            .from('albums')
            .update({ [a.field]: a.was })
            .eq('id', a.id),
          { [a.field]: a.now },
        )
        if (error) throw new Error(error.message)
      }
      // Only the links "Sửa cho giống" added itself.
      for (const l of applied.links) {
        const { error } = await db.from('song_artists').delete().eq('song_id', l.song_id).eq('artist_id', l.artist_id)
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
  // Songs Spotify gave no answer for while it was otherwise reachable.
  const unasked = spotify === 'ok' || spotify === 'unknown' ? results.filter((r) => !r.asked && r.verdict !== 'error') : []
  const fromBoth = results.filter((r) => r.best?.source === 'both').length
  const needsLook = (r: Result) => r.verdict !== 'same' || r.notes.length > 0
  const pick: Record<Filter, (r: Result) => boolean> = {
    all: needsLook,
    auto: fixable,
    manual: isManual,
    likely: (r) => r.verdict === 'likely',
    none: (r) => r.verdict === 'none' || r.verdict === 'error',
    notes: (r) => r.notes.length > 0,
  }
  const filters: [Filter, string][] = [
    ['all', 'Cần xem'],
    ['auto', 'Sửa được'],
    ['manual', 'Sửa tay'],
    ['likely', 'Chưa chắc'],
    ['none', 'Không tìm thấy'],
    ['notes', 'Ghi chú'],
  ]
  const shown = results.filter(pick[filter])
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
  const toggle = (id: string) =>
    setSkip((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  return (
    <section className="mb-6 rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <ScanSearch size={18} className="shrink-0 text-accent" />
        <span className="min-w-[14rem] flex-1 text-sm">
          {phase === 'idle' ? (
            <>
              <b>Kiểm tra nhận diện</b>{' '}
              <span className="text-subdued">
                Nhận diện lại mọi bài đã đăng trên Apple Music và Spotify thật rồi so với thông tin đang lưu: tên bài, nghệ sĩ (hát một
                mình, hát cùng, feat.), album, EP, đĩa đơn, năm, số thứ tự, thể loại. Kiểm tra không sửa gì, bạn bấm Sửa thì mới sửa.
              </span>
            </>
          ) : (
            <>
              <b>{phase === 'running' ? 'Đang kiểm tra' : 'Đã kiểm tra'}</b>{' '}
              <span className="text-subdued tabular-nums">
                {done}/{total} · {count('same')} khớp · {count('diff')} khác · {count('likely')} chưa chắc · {count('none')} không tìm thấy
                {count('error') > 0 && ` · ${count('error')} lỗi mạng`} · {fromBoth} bài cả hai nguồn cùng có
                {multi > 0 && ` · ${multi} bài vừa có đĩa đơn vừa nằm trong album/EP`}
                {spotify === 'off' && ' · không hỏi được Spotify (thiếu khóa Spotify, hoặc chưa đăng nhập tài khoản quản trị)'}
                {unasked.length > 0 && ` · Spotify chưa trả lời ${unasked.length} bài`}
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
            style={{ width: `${Math.round((done / Math.max(1, total)) * 100)}%` }}
          />
        </div>
      )}
      {spotify === 'old' && <UpdateFunction />}
      {spotify === 'ok' && version > 0 && version < 5 && (
        <UpdateFunction why="(bản 4) nên khi Spotify đang bận, Studio không biết và tưởng Spotify không có bài (lúc đó sẽ thấy 0 bài cả hai nguồn cùng có). Bản 5 báo rõ Spotify đang bận để Studio tự hỏi lại." />
      )}
      {phase === 'finished' && unasked.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-amber-400/[0.07] p-3 text-sm ring-1 ring-amber-300/20">
          <span className="min-w-[14rem] flex-1">
            <b>Spotify chưa trả lời {unasked.length} bài</b>{' '}
            <span className="text-subdued">
              {match.spotifyWhy ? `(${match.spotifyWhy}). ` : ''}Những bài này chưa sửa gì. Bấm Hỏi lại để chỉ kiểm tra lại các bài đó.
            </span>
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={() => void check(new Set(unasked.map((r) => r.id)))}
            className="flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold ring-1 ring-white/15 transition hover:bg-white/10 disabled:opacity-60"
          >
            <ScanSearch size={15} /> Hỏi lại Spotify {unasked.length} bài
          </button>
        </div>
      )}
      {phase !== 'idle' && (spotify === 'off' || spotify === 'old') && (
        <p className="mt-2 text-xs text-amber-300">
          Không hỏi được Spotify nên chỉ so với Apple Music và không tự sửa gì: Apple Music đôi khi ghi khác Spotify (năm, tên có “feat.”).
          Mở Studio bằng tài khoản quản trị có khóa Spotify rồi kiểm tra lại.
        </p>
      )}
      {phase === 'finished' && (toFix.length > 0 || applied) && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.03] p-3 text-sm ring-1 ring-white/[0.06]">
          <Wand2 size={17} className="shrink-0 text-accent" />
          <span className="min-w-[14rem] flex-1">
            {applied && !toFix.length ? (
              <>
                <b>
                  Đã sửa {new Set([...applied.songs.map((s) => s.id), ...applied.links.map((l) => l.song_id)]).size} bài
                  {applied.albums.length > 0 && ` và ${applied.albums.length} chỗ ở album, EP, đĩa đơn`}
                </b>{' '}
                <span className="text-subdued">
                  cho giống Spotify và Apple Music.
                  {applied.links.length > 0 && ` Đã thêm ${applied.links.length} nghệ sĩ vào bài.`}
                  {applied.made.length > 0 && ` Nghệ sĩ mới: ${applied.made.join(', ')} (Hoàn tác vẫn giữ họ).`}
                </span>
              </>
            ) : (
              <>
                <b>Sửa {toFix.length} bài cho giống Spotify và Apple Music</b>{' '}
                <span className="text-subdued">
                  Sẽ sửa: {plan.map(([n, what]) => `${n} ${what}`).join(', ')}. Chỉ sửa theo Spotify (Apple Music chỉ dùng cho thể loại),
                  chỉ những bài nhận ra chắc chắn, bỏ tích ở bài nào thì bài đó giữ nguyên. Không xoá gì, không chuyển bài sang bản phát
                  hành khác, không gỡ nghệ sĩ.
                  {manual > 0 && ` ${manual} bài có chỗ ghi "sửa tay" bên dưới.`}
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
      {results.some(needsLook) && (
        <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Lọc kết quả">
          {filters.map(([id, name]) => {
            const n = results.filter(pick[id]).length
            if (!n && id !== 'all') return null
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filter === id}
                onClick={() => setFilter(id)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                  filter === id ? 'bg-white text-black' : 'bg-white/[0.06] text-subdued hover:bg-white/10 hover:text-white'
                }`}
              >
                {name} <span className="tabular-nums opacity-70">{n}</span>
              </button>
            )
          })}
        </div>
      )}
      {shown.length > 0 && (
        <ul className="mt-3 grid max-h-[32rem] gap-2 overflow-y-auto pr-1 lg:grid-cols-2">
          {shown.map((r) => (
            <li
              key={r.id}
              data-check-row
              className={`rounded-2xl bg-white/[0.03] p-3 text-xs ring-1 ring-white/[0.06] transition ${skip.has(r.id) ? 'opacity-60' : ''}`}
            >
              <div className="flex items-baseline gap-2">
                {fixable(r) && phase === 'finished' && (
                  <input
                    type="checkbox"
                    checked={!skip.has(r.id)}
                    onChange={() => toggle(r.id)}
                    aria-label={`Sửa bài ${r.title}`}
                    title="Bỏ tích thì bài này giữ nguyên khi bấm Sửa"
                    className="size-3.5 shrink-0 translate-y-0.5 accent-[var(--color-accent)]"
                  />
                )}
                <b className="min-w-0 flex-1 truncate text-sm">
                  {r.title} <span className="font-normal text-subdued">· {r.performers}</span>
                </b>
                <span className={`shrink-0 font-bold ${tone[r.verdict]}`}>{label[r.verdict]}</span>
              </div>
              {r.best && (
                <p className="mt-1 text-subdued">
                  Tìm thấy: {r.best.title} · {r.best.artists.join(', ')} ·{' '}
                  {r.best.album ? `${r.best.albumType ?? 'Album'} ${r.best.album}` : 'Đĩa đơn'}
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
              {r.releases.length > 1 && <p className="mt-1 text-subdued">Có trên: {r.releases.join(' · ')}</p>}
              {r.notes.map((n) => (
                <p key={n} className="mt-1 text-subdued">
                  {n}
                </p>
              ))}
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
              {(() => {
                // What changes on the release too and isn't in the list above: its genre, a single's name.
                const extra = (r.albumFix ?? []).filter(
                  (a) => a.field === 'genre' || (a.field === 'title' && !r.diffs.some(([w]) => w !== 'Tên bài' && w.startsWith('Tên '))),
                )
                return (
                  extra.length > 0 && (
                    <p className="mt-1 text-subdued">
                      Sửa cả bản phát hành:{' '}
                      {extra.map((a) => `${FIELD[a.field]} → ${a.field === 'genre' ? genreName(String(a.to)) : a.to}`).join(', ')}
                    </p>
                  )
                )
              })()}
              {r.verdict === 'none' && r.asked && fold(r.title) === fold(r.performers.split(',')[0] ?? '') && (
                <p className="mt-1 text-amber-300">Tên bài đang trùng tên nghệ sĩ: có thể bài này bị đặt sai tên khi đăng.</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {phase === 'finished' && results.length > 0 && !shown.length && (
        <p className="mt-3 text-sm text-subdued">Không còn bài nào cần xem ở mục này.</p>
      )}
    </section>
  )
}
