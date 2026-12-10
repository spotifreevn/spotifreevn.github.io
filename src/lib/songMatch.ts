/**
 * Studio → "Nhận diện tự động": works out which song an uploaded MP3 is, from whatever it carries
 * (tags, a YouTube-style file name like "SƠN TÙNG M-TP | CHÚNG TA CỦA TƯƠNG LAI | OFFICIAL MV.mp3"),
 * and its length. It looks the song up in the Apple Music catalogue (the public iTunes Search API)
 * for the details only: the name with its proper accents, the artists, the album, the year, the
 * genre, the track number and the cover. Never the music.
 *
 * Spotify's details of the song (through Studio's artist-info function, details only too) are checked against
 * Apple Music's: a song both list alike is surer, and one only Spotify has is still found.
 *
 * Each result gets a score: how well its name, its artists and its length fit the file.
 */

import { supabase } from './supabase'

const API = 'https://itunes.apple.com/search'

/** "Sơn Tùng M-TP" → "son tung m tp": for comparing names written differently. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** A recording that isn't the plain song: a remix, a live take, a beat… */
const VERSION =
  /\b(remix|live|instrumental|beat|karaoke|acoustic|lofi|lo fi|sped up|slowed|speed up|cover|piano|ver|version|edit|mix|tour)\b/g

export interface Found {
  /** Name as Apple Music writes it (with "(feat. …)" when it has guests). */
  title: string
  artists: string[]
  /** '' for a single. */
  album: string
  /** What Apple calls the release ("… - EP" is an EP); undefined for a single. */
  albumType?: 'Album' | 'EP'
  albumArtist: string
  year: string
  /** Apple Music's genre name ("Pop", "Hip-Hop/Rap"…). */
  genre: string
  track?: number
  /** Seconds. */
  duration: number | null
  /** The cover, 1000 × 1000. */
  artwork: string
  /** 0–1: how sure this is the same song. */
  score: number
  url: string
  /** Where it was found: Apple Music, Spotify, or both alike. */
  source?: 'apple' | 'spotify' | 'both'
}

interface Entry {
  kind?: string
  trackName: string
  artistName: string
  collectionName?: string
  collectionArtistName?: string
  releaseDate?: string
  primaryGenreName?: string
  trackNumber?: number
  trackTimeMillis?: number
  artworkUrl100?: string
  trackViewUrl?: string
  fromSpotify?: boolean
  /** Spotify's artists one by one (a name with "&" or "," in it stays whole). */
  artistList?: string[]
}

/** What we know about the file. */
export interface Clues {
  /** Name as read from the tag or the file name (may still hold the artist). */
  title: string
  artists: string[]
  /** The whole file name, cleaned: every word that might name the song or the artist. */
  text: string
  duration: number | null
  /** The artist is one already on Spotifree: a song credited to someone else isn't theirs, whatever its name. */
  firmArtist?: boolean
}

// iTunes Search allows only a few lookups in a row, then answers 502 for a while: one at a time, a few
// seconds apart, slower after being turned away, and never the same question twice.
let queue: Promise<unknown> = Promise.resolve()
let last = 0
let gap = 3100
const asked = new Map<string, Promise<Entry[]>>()
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

function lookup(term: string, extra = '&entity=song&limit=12'): Promise<Entry[]> {
  const url = `${API}?term=${encodeURIComponent(term)}&country=VN${extra}`
  const cached = asked.get(url)
  if (cached) return cached
  const run = async (): Promise<Entry[]> => {
    for (let k = 0; ; k++) {
      const wait = last + gap - Date.now()
      if (wait > 0) await pause(wait)
      last = Date.now()
      const res = await fetch(url).catch(() => null)
      if (res?.ok) {
        try {
          const data = (await res.json()) as { results?: Entry[] }
          return (data.results ?? []).filter((r) => r.kind === 'song' && r.trackName)
        } catch {
          /* an error page instead of the answer: as if turned away */
        }
      }
      // Turned away (502, 403, 429…) or no network: wait longer each time, and go slower from now on.
      if (k >= 4) throw new Error(`iTunes ${res?.status ?? 'offline'}`)
      gap = Math.min(gap * 1.5, 9000)
      await pause([8000, 20_000, 40_000, 60_000][k])
    }
  }
  const next = queue.then(run, run)
  queue = next.catch(() => {})
  asked.set(url, next)
  next.catch(() => asked.delete(url))
  return next
}

/** Every song of an artist (up to 200) in one lookup: several files by the same singer cost one question. */
const catalogue = (artist: string) => lookup(artist, '&entity=song&attribute=artistTerm&limit=200')

/** "VSTRA & Tyronee" / "Obito, Shiki & VSTRA" → names. */
export const splitCredit = (s: string) =>
  s
    .split(/\s*(?:,|&|\bx\b|\bvà\b|\bvới\b|\bfeat\.?|\bft\.?)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean)

/** "(feat. X)", "(ft. X)", "(with X)", "(với X)": the guests, not the name. */
const FEAT = /\s*[([](feat|ft|with|với)(?:\.|\s)[^)\]]*[)\]]/gi

const has = (hay: string, needle: string) => !!needle && ` ${hay} `.includes(` ${needle} `)
const words = (s: string) => s.split(' ').filter(Boolean)

/** How well a result fits (0–1), and whether its name and its artist are ours at all. */
function score(e: Entry, c: Clues): { s: number; title: number; named: boolean } {
  const hay = fold(`${c.text} ${c.title} ${c.artists.join(' ')}`)
  const name = fold(e.trackName.replace(FEAT, ''))
  const plain = fold(name.replace(VERSION, ' '))
  const credits = splitCredit(e.artistName).map(fold)

  // Name: the same as ours, or found word for word in the file name.
  const mine = fold(c.title.replace(FEAT, ''))
  let title = 0
  if (name === mine || plain === mine) title = 1
  else if (has(hay, name) || has(hay, plain)) {
    // "Em" inside "em cua ngay hom qua" isn't the song: count how much of the file name it explains.
    const rest = words(hay).filter((w) => !credits.some((a) => has(a, w)))
    title = 0.55 + 0.45 * Math.min(1, words(plain).length / Math.max(1, rest.length))
  } else {
    const ours = new Set(words(hay))
    const theirs = words(plain)
    title = (0.5 * theirs.filter((w) => ours.has(w)).length) / Math.max(1, theirs.length)
  }

  // Artists: one of theirs is named somewhere in what we have.
  const knownArtist = c.artists.length > 0 || /\s[-–—|]\s/.test(c.text)
  // "MCK" is "RPT MCK"; "Sơn Tùng" is "Sơn Tùng M-TP".
  // Every name the file gives, whichever side of "-" it's on ("Tên bài - MCK (ft. Tage)").
  const named0 = c.text.split(/\s+[-–—|｜]\s+|[(),&]|\b(?:ft|feat)\b\.?/i).map(fold)
  const ours = [...c.artists.map(fold), ...named0].filter((x) => x.length >= 2)
  const named = credits.some((a) => has(hay, a)) || ours.some((o) => credits.some((a) => has(a, o) || has(o, a)))
  const artist = named ? 1 : knownArtist ? 0 : 0.5
  // Same letters, other accents ("Chim Sâu" for "Chìm Sâu"): a hair less.
  const accents = /[^\u0000-\u007f]/.test(c.title)
  const accentMiss =
    accents &&
    title === 1 &&
    e.trackName
      .toLowerCase()
      .replace(/\s*[([].*$/, '')
      .trim() !==
      c.title
        .toLowerCase()
        .replace(/\s*[([].*$/, '')
        .trim()
      ? 0.05
      : 0

  // A remix, live take… that the file doesn't mention.
  const extra = [...name.matchAll(VERSION)].map((m) => m[0]).filter((w) => !has(hay, w)).length

  // Length: a music video often runs a few seconds longer (intro, outro).
  const theirLen = e.trackTimeMillis ? e.trackTimeMillis / 1000 : null
  let length = 0.5
  if (c.duration && theirLen) {
    const d = Math.abs(c.duration - theirLen)
    const longer = c.duration - theirLen
    length = d <= 3 ? 1 : longer > 0 && longer <= 40 ? 0.75 : d <= 8 ? 0.7 : d <= 20 ? 0.35 : 0
  }

  let s = Math.max(0, Math.min(1, 0.5 * title + 0.3 * artist + 0.2 * length - 0.3 * extra - accentMiss))
  // Same name, another singer ("Cảm Ơn" by RIO for "Cảm Ơn - MCK"): another song, never filled in by itself.
  if (knownArtist && !named) s = Math.min(s, 0.55)
  // Far longer or shorter than the file (a remix, a live take, a short edit under the same name): never sure by itself.
  if (length === 0) s = Math.min(s, 0.75)
  return { s, title, named }
}

function toFound(e: Entry, s: number): Found {
  const rawAlbum = (e.collectionName ?? '').trim()
  const single = / - Single$/i.test(rawAlbum)
  const album = single ? '' : rawAlbum.replace(/ - EP$/i, '').trim()
  return {
    title: e.trackName.trim(),
    artists: e.artistList ?? splitCredit(e.artistName),
    album,
    albumType: album ? (/ - EP$/i.test(rawAlbum) ? 'EP' : 'Album') : undefined,
    albumArtist: album ? (e.collectionArtistName ?? e.artistName).trim() : '',
    year: e.releaseDate?.slice(0, 4) ?? '',
    genre: e.primaryGenreName ?? '',
    track: album ? e.trackNumber : undefined,
    duration: e.trackTimeMillis ? Math.round(e.trackTimeMillis / 1000) : null,
    artwork: (e.artworkUrl100 ?? '').replace(/\/\d+x\d+bb\.(jpg|png)$/, '/1000x1000bb.jpg'),
    score: Math.round(s * 100) / 100,
    url: e.trackViewUrl ?? '',
    source: e.fromSpotify ? 'spotify' : 'apple',
  }
}

interface SpotifyTrack {
  name: string
  artists: string[]
  album: string
  albumType: string
  albumTracks: number
  albumArtists: string[]
  release: string
  track: number | null
  ms: number | null
  cover: string | null
  url: string
}

/**
 * Whether Spotify can be asked: 'old' when the artist-info function on Supabase predates song lookups (it has to be
 * pasted again), 'off' without Spotify keys (or not an admin). Apple Music alone is used then.
 */
export let spotifyState: 'unknown' | 'ok' | 'old' | 'off' = 'unknown'
/**
 * Calls Spotify gave no answer to (busy, signed out, network), counted so a check can tell "not on Spotify" from
 * "Spotify wasn't asked", and why the last one failed (said to the admin).
 */
export let spotifyMissed = 0
export let spotifyWhy = ''
/** The artist-info function's version, as it last answered (5 tells "Spotify busy" apart from "nothing found"). */
export let spotifyVersion = 0
const WHY: Record<number, string> = {
  401: 'phiên đăng nhập đã hết hạn, hãy tải lại trang và đăng nhập lại',
  429: 'Spotify đang giới hạn số lần hỏi, đợi vài phút rồi kiểm tra lại',
}
const spotifyAsked = new Map<string, Promise<Entry[]>>()

/** A Spotify song as an Apple Music entry, to be scored alike. Spotify calls an EP a single of 4 songs or more. */
const fromSpotify = (t: SpotifyTrack): Entry => {
  const type = t.albumType === 'single' ? (t.albumTracks >= 4 ? 'EP' : 'Single') : 'Album'
  return {
    kind: 'song',
    trackName: t.name,
    artistName: t.artists.join(', '),
    collectionName: type === 'Album' ? t.album : `${t.album} - ${type}`,
    collectionArtistName: t.albumArtists.join(', '),
    releaseDate: t.release,
    primaryGenreName: '',
    trackNumber: t.track ?? undefined,
    trackTimeMillis: t.ms ?? undefined,
    artworkUrl100: t.cover ?? undefined,
    trackViewUrl: t.url,
    fromSpotify: true,
    artistList: t.artists,
  }
}

/** The songs Spotify finds for these searches (one call for all of them); none when it can't be asked. */
function spotifySongs(terms: string[]): Promise<Entry[]> {
  if (!supabase || spotifyState === 'old' || spotifyState === 'off' || !terms.length) return Promise.resolve([])
  const key = terms.map(fold).join('|')
  const cached = spotifyAsked.get(key)
  if (cached) return cached
  const run = (async () => {
    // Busy (429) or a hiccup: asked again after a pause, twice at most.
    let data: { tracks?: SpotifyTrack[]; error?: string; v?: number } | null = null
    let status = 0
    for (let k = 0; k < 3; k++) {
      const res = await supabase!.functions.invoke('artist-info', { body: { find: 'track', q: terms } })
      data = res.data
      status = res.error ? (((res.error as { context?: unknown }).context as Response | undefined)?.status ?? -1) : 200
      if (status !== 429 && status !== -1 && status < 500) break
      if (k < 2) await pause(k ? 20000 : 8000)
    }
    if (status !== 200) {
      // 400: a function from before song lookups (it wants an artist's name). 403/404: no admin, no function.
      if (status === 400) spotifyState = 'old'
      else if (status === 403 || status === 404) spotifyState = 'off'
      else {
        spotifyMissed++
        spotifyWhy = WHY[status] ?? (status === -1 ? 'mạng lỗi hoặc không gọi được hàm artist-info' : `hàm artist-info báo lỗi ${status}`)
        spotifyAsked.delete(key)
      }
      return []
    }
    if (data?.error) {
      spotifyState = 'off'
      return []
    }
    if (!Array.isArray(data?.tracks) || (data.v ?? 0) < 4) {
      spotifyState = 'old'
      return []
    }
    spotifyState = 'ok'
    spotifyVersion = data.v ?? 4
    return (data.tracks as SpotifyTrack[]).filter((t) => t.name).map(fromSpotify)
  })().catch(() => [] as Entry[])
  spotifyAsked.set(key, run)
  return run
}

/** The same recording on both: same name (guests aside), a shared artist, lengths within a few seconds. */
function sameSong(a: Found, b: Found) {
  if (bare(a.title) !== bare(b.title)) return false
  const theirs = new Set(b.artists.map(fold))
  if (!a.artists.some((x) => theirs.has(fold(x)))) return false
  return !a.duration || !b.duration || Math.abs(a.duration - b.duration) <= 4
}

/**
 * Best matches first (at most `limit`); empty when nothing fits at all. The same song on another release (its single,
 * the album, an EP) is another match: `limit` 0 keeps them all.
 */
export async function identify(c: Clues, limit = 4): Promise<Found[]> {
  const main = c.artists[0] ?? ''
  const terms = [
    main && c.title ? `${c.title} ${main}` : '',
    // The file name as it is: works whichever side the artist is on.
    fold(c.text).split(' ').slice(0, 10).join(' '),
    c.title,
  ].filter((t, i, all) => t.trim().length > 1 && all.findIndex((x) => fold(x) === fold(t)) === i)

  // Spotify, asked once for all the searches while Apple Music is looked through.
  const spotify = spotifySongs(terms.slice(0, 3))

  const seen = new Map<string, Found>()
  const add = (list: Entry[], into = seen) => {
    for (const e of list) {
      const key = `${fold(e.trackName)}|${fold(e.artistName)}|${fold(e.collectionName ?? '')}`
      if (into.has(key)) continue
      const m = score(e, c)
      // Not this song: another title by the same singer, or (when the singer is sure) someone else's.
      if (m.title < 0.5 || (c.firmArtist && !m.named)) continue
      into.set(key, toFound(e, m.s))
    }
  }
  // First the singer's whole list (shared by every file of theirs), then the song itself.
  if (main) add(await catalogue(main).catch(() => []))
  for (const term of [...seen.values()].some((f) => f.score >= SURE) ? [] : terms) {
    add(await lookup(term))
    // Sure enough already: no need to ask again.
    if ([...seen.values()].some((f) => f.score >= SURE)) break
  }
  const apple = [...seen.values()]
  const fromSp = new Map<string, Found>()
  add(await spotify, fromSp)
  // A song Spotify and Apple Music both list alike: Spotify's details (as on its pages), Apple Music's genre (Spotify
  // has none for songs), and surer. Either one alone counts as before.
  const both = new Set<Found>()
  const merged = [...fromSp.values()].map((sp) => {
    const twins = apple.filter((a) => sameSong(sp, a))
    if (!twins.length) return sp
    twins.forEach((a) => both.add(a))
    const best = twins.reduce((x, y) => (y.score > x.score ? y : x))
    return {
      ...sp,
      genre: best.genre,
      artwork: sp.artwork || best.artwork,
      score: Math.round(Math.min(1, Math.max(sp.score, best.score) + 0.1) * 100) / 100,
      source: 'both' as const,
    }
  })
  return [...merged, ...apple.filter((a) => !both.has(a))]
    .filter((f) => f.score >= 0.35)
    .sort((a, b) => b.score - a.score || (a.album ? 0 : 1) - (b.album ? 0 : 1))
    .slice(0, limit || undefined)
}

/**
 * How sure the best result is: 'sure' when it scores high and nothing close names another song or another
 * artist (a cover of the same name, say); 'likely' when it's worth a glance; 'none' when nothing fits.
 */
export function certainty(found: Found[]): 'sure' | 'likely' | 'none' {
  const [best, ...rest] = found
  if (!best || best.score < LIKELY) return 'none'
  const same = (f: Found) => fold(f.title) === fold(best.title) && fold(f.artists[0] ?? '') === fold(best.artists[0] ?? '')
  const rival = rest.find((f) => !same(f) && best.score - f.score < 0.12)
  return best.score >= SURE && !rival ? 'sure' : 'likely'
}

/** Sure: filled in and added on its own. */
export const SURE = 0.8
/** Likely: filled in, but someone should glance at it. */
export const LIKELY = 0.6

/** Apple Music's genre → Spotifree's. */
export function genreFrom(name: string): string {
  const g = fold(name)
  if (/hip hop|rap/.test(g)) return 'rap'
  if (/r b|soul/.test(g)) return 'rnb'
  if (/dance|electronic|house|edm/.test(g)) return 'edm'
  if (/indie|alternative|rock/.test(g)) return 'indie'
  if (/soundtrack/.test(g)) return 'ost'
  if (/singer|songwriter|folk|acoustic/.test(g)) return 'acoustic'
  if (/ballad/.test(g)) return 'ballad'
  if (/pop|vietnamese|asia/.test(g)) return 'vpop'
  return ''
}

/** A song's name without its guests, folded: "Gội Đầu (feat. Hà Lê)" → "goi dau". */
export const bare = (s: string) => fold(s.replace(FEAT, ''))

/**
 * Apple Music's genre name for a song already on Spotifree ('' when Apple doesn't have it for sure: the
 * name and one of the artists must both match). Looks through the artist's songs first (one lookup
 * covers all of their songs), then searches the song itself. Throws only when iTunes keeps refusing.
 */
export async function itunesGenre(title: string, artists: string[]): Promise<string> {
  const mine = bare(title)
  const plain = fold(mine.replace(VERSION, ' '))
  const names = artists.map(fold).filter(Boolean)
  if (!mine || !names.length) return ''
  const pick = (list: Entry[]) =>
    list.find((e) => {
      const name = bare(e.trackName)
      const sameName = name === mine || fold(name.replace(VERSION, ' ')) === plain
      return sameName && !!e.primaryGenreName && splitCredit(e.artistName).some((a) => names.includes(fold(a)))
    })?.primaryGenreName ?? ''
  return pick(await catalogue(artists[0])) || pick(await lookup(`${artists[0]} ${title}`))
}

export type ReleaseKind = 'Album' | 'EP' | 'Đĩa đơn'
/** "Suýt 1 - EP" → EP, "… - Single" → Đĩa đơn, anything else → Album (Spotify's are named alike in fromSpotify). */
const kindOf = (collection: string): ReleaseKind =>
  / - EP$/i.test(collection) ? 'EP' : / - Single$/i.test(collection) ? 'Đĩa đơn' : 'Album'

/**
 * What a release already on Spotifree is: an album, an EP or a single, as Spotify has it (an EP is what
 * Spotify lists as a single of 4 songs or more), else as Apple Music names it ("Suýt 1 - EP", "… - Single").
 * Both are given when found, to see where they agree. Releases shared by several artists ("VSTRA, Tyronee,
 * TGSN") are found by any of them. Throws only when Apple Music keeps refusing.
 */
export async function releaseType(
  title: string,
  artist: string,
): Promise<{ kind: ReleaseKind | ''; spotify?: ReleaseKind; apple?: ReleaseKind }> {
  const want = fold(title)
  const names = splitCredit(artist).map(fold).filter(Boolean)
  if (!want || !names.length) return { kind: '' }
  const pick = (list: Entry[]) =>
    list.find(
      (e) =>
        !!e.collectionName &&
        fold(e.collectionName.replace(/ - (EP|Single)$/i, '')) === want &&
        splitCredit(e.collectionArtistName || e.artistName).some((a) => names.includes(fold(a))),
    )
  const first = splitCredit(artist)[0] ?? artist
  const [onSpotify, onApple] = await Promise.all([
    spotifySongs([`album:"${title}" artist:"${first}"`, `${title} ${first}`]).then(pick),
    catalogue(first).then(pick),
  ])
  const spotify = onSpotify?.collectionName ? kindOf(onSpotify.collectionName) : undefined
  const apple = onApple?.collectionName ? kindOf(onApple.collectionName) : undefined
  return { kind: spotify ?? apple ?? '', spotify, apple }
}

/** The cover as a file to upload; null if it can't be fetched. */
export async function fetchArtwork(url: string): Promise<Blob | null> {
  if (!url) return null
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    return blob.type.startsWith('image/') ? blob : null
  } catch {
    return null
  }
}
