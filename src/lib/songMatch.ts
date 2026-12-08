/**
 * Studio → "Nhận diện tự động": works out which song an uploaded MP3 is, from whatever it carries
 * (tags, a YouTube-style file name like "SƠN TÙNG M-TP | CHÚNG TA CỦA TƯƠNG LAI | OFFICIAL MV.mp3"),
 * and its length. It looks the song up in the Apple Music catalogue (the public iTunes Search API)
 * for the details only: the name with its proper accents, the artists, the album, the year, the
 * genre, the track number and the cover. Never the music.
 *
 * Each result gets a score: how well its name, its artists and its length fit the file.
 */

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
}

/** What we know about the file. */
export interface Clues {
  /** Name as read from the tag or the file name (may still hold the artist). */
  title: string
  artists: string[]
  /** The whole file name, cleaned: every word that might name the song or the artist. */
  text: string
  duration: number | null
}

// iTunes Search allows about 20 lookups a minute: one at a time, a little apart.
let queue: Promise<unknown> = Promise.resolve()
let last = 0
const GAP = 3100

function lookup(term: string): Promise<Entry[]> {
  const run = async (): Promise<Entry[]> => {
    const wait = last + GAP - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    last = Date.now()
    const url = `${API}?term=${encodeURIComponent(term)}&entity=song&country=VN&limit=12`
    let res = await fetch(url)
    // Too many lookups: wait a little and try once more.
    if (res.status === 403 || res.status === 429) {
      await new Promise((r) => setTimeout(r, 30_000))
      last = Date.now()
      res = await fetch(url)
    }
    if (!res.ok) throw new Error(`iTunes ${res.status}`)
    const data = (await res.json()) as { results?: Entry[] }
    return (data.results ?? []).filter((r) => r.kind === 'song' && r.trackName)
  }
  const next = queue.then(run, run)
  queue = next.catch(() => {})
  return next
}

/** "VSTRA & Tyronee" / "Obito, Shiki & VSTRA" → names. */
export const splitCredit = (s: string) =>
  s
    .split(/\s*(?:,|&|\bx\b|\bvà\b|\bfeat\.?|\bft\.?)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean)

const has = (hay: string, needle: string) => !!needle && ` ${hay} `.includes(` ${needle} `)
const words = (s: string) => s.split(' ').filter(Boolean)

function score(e: Entry, c: Clues): number {
  const hay = fold(`${c.text} ${c.title} ${c.artists.join(' ')}`)
  const name = fold(e.trackName.replace(/\s*[([](feat|ft|with)\.?[^)\]]*[)\]]/gi, ''))
  const plain = fold(name.replace(VERSION, ' '))
  const credits = splitCredit(e.artistName).map(fold)

  // Name: the same as ours, or found word for word in the file name.
  const mine = fold(c.title)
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
  const ours = c.artists.map(fold).filter(Boolean)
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
      .trim() !== c.title.toLowerCase().trim()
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

  return Math.max(0, Math.min(1, 0.5 * title + 0.3 * artist + 0.2 * length - 0.3 * extra - accentMiss))
}

function toFound(e: Entry, s: number): Found {
  const rawAlbum = (e.collectionName ?? '').trim()
  const single = / - Single$/i.test(rawAlbum)
  const album = single ? '' : rawAlbum.replace(/ - EP$/i, '').trim()
  return {
    title: e.trackName.trim(),
    artists: splitCredit(e.artistName),
    album,
    albumArtist: album ? (e.collectionArtistName ?? e.artistName).trim() : '',
    year: e.releaseDate?.slice(0, 4) ?? '',
    genre: e.primaryGenreName ?? '',
    track: album ? e.trackNumber : undefined,
    duration: e.trackTimeMillis ? Math.round(e.trackTimeMillis / 1000) : null,
    artwork: (e.artworkUrl100 ?? '').replace(/\/\d+x\d+bb\.(jpg|png)$/, '/1000x1000bb.jpg'),
    score: Math.round(s * 100) / 100,
    url: e.trackViewUrl ?? '',
  }
}

/** Best matches first (at most 4); empty when nothing fits at all. */
export async function identify(c: Clues): Promise<Found[]> {
  const main = c.artists[0] ?? ''
  const terms = [
    main && c.title ? `${c.title} ${main}` : '',
    // The file name as it is: works whichever side the artist is on.
    fold(c.text).split(' ').slice(0, 10).join(' '),
    c.title,
  ].filter((t, i, all) => t.trim().length > 1 && all.findIndex((x) => fold(x) === fold(t)) === i)

  const seen = new Map<string, Found>()
  for (const term of terms) {
    for (const e of await lookup(term)) {
      const key = `${fold(e.trackName)}|${fold(e.artistName)}|${fold(e.collectionName ?? '')}`
      if (!seen.has(key)) seen.set(key, toFound(e, score(e, c)))
    }
    // Sure enough already: no need to ask again.
    if ([...seen.values()].some((f) => f.score >= SURE)) break
  }
  return [...seen.values()]
    .filter((f) => f.score >= 0.35)
    .sort((a, b) => b.score - a.score || (a.album ? 0 : 1) - (b.album ? 0 : 1))
    .slice(0, 4)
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
