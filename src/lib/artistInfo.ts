import { fold } from './songMatch'

/**
 * Studio → Nghệ sĩ: who an artist is and what they look like, found from their name (and their songs on
 * Spotifree, to tell namesakes apart). Information only, never music:
 * - Deezer (Vietnamese and international, from veterans to Gen Z newcomers): the artist's photo, releases
 *   and most played songs. Asked through public/deezer-bridge.html, see scripts/build-deezer-bridge.mjs.
 * - Vietnamese Wikipedia: the "about" text and a wide photo for the top of the artist page.
 * - TheAudioDB: wide photos of international artists.
 */

export interface Candidate {
  id: number
  name: string
  /** 1000×1000 photo, or null when Deezer has none. */
  picture: string | null
  fans: number
  albums: number
}

export interface Match {
  /** The artist, when their songs (or an unmistakable name) say so. */
  sure: Candidate | null
  /** Who it might be, best first, when it isn't sure. */
  candidates: Candidate[]
}

export interface ArtistInfo {
  picture: string | null
  /** A wide photo; `copy` false when its site doesn't let it be downloaded (then it's linked). */
  banner: { url: string; copy: boolean } | null
  bio: string | null
  bioFrom: 'wikipedia' | 'catalogue' | null
  /** Their Deezer page mixes namesakes, so its photo and releases were left out. */
  mixed: boolean
}

// ---------- Deezer, through the sandboxed bridge ----------

interface DzArtist {
  id: number
  name: string
  picture_xl?: string
  nb_fan?: number
  nb_album?: number
}
interface DzTrack {
  id: number
  title: string
  artist: DzArtist
  /** Everyone on the track, featured artists included (only when asked for the track itself). */
  contributors?: DzArtist[]
}
interface DzAlbum {
  title: string
  release_date?: string
  record_type?: string
  genre_id?: number
}

let bridge: Promise<Window | null> | null = null
let asked = 0
const waiting = new Map<number, (data: unknown) => void>()
let queue: Promise<unknown> = Promise.resolve()
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

function openBridge(): Promise<Window | null> {
  bridge ??= new Promise((resolve) => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts')
    frame.hidden = true
    frame.title = 'Deezer'
    frame.src = `${import.meta.env.BASE_URL}deezer-bridge.html`
    const give = setTimeout(() => {
      bridge = null
      frame.remove()
      resolve(null)
    }, 12_000)
    window.addEventListener('message', (e) => {
      if (!frame.contentWindow || e.source !== frame.contentWindow || !e.data || typeof e.data !== 'object') return
      if (e.data.ready) {
        clearTimeout(give)
        resolve(frame.contentWindow)
        return
      }
      waiting.get(e.data.id)?.(e.data.data)
      waiting.delete(e.data.id)
    })
    document.body.appendChild(frame)
  })
  return bridge
}

/** One read-only Deezer API call, a few at a time (Deezer allows 50 every 5 seconds). */
function deezer<T>(path: string): Promise<T | null> {
  const run = async (): Promise<T | null> => {
    const win = await openBridge()
    if (!win) return null
    for (let k = 0; k < 3; k++) {
      const id = ++asked
      const data = await new Promise<unknown>((resolve) => {
        waiting.set(id, resolve)
        win.postMessage({ id, path }, '*')
      })
      await pause(150)
      const err = (data as { error?: { code?: number } } | null)?.error
      if (data && !err) return data as T
      if (err?.code !== 4) return null // only "too many requests" is worth asking again
      await pause(2500 * (k + 1))
    }
    return null
  }
  const next = queue.then(run, run)
  queue = next.catch(() => {})
  return next
}

const enc = encodeURIComponent
const picture = (a: DzArtist) => (a.picture_xl && !a.picture_xl.includes('/artist//') ? a.picture_xl : null)
const toCandidate = (a: DzArtist): Candidate => ({
  id: a.id,
  name: a.name,
  picture: picture(a),
  fans: a.nb_fan ?? 0,
  albums: a.nb_album ?? 0,
})
const has = (hay: string, needle: string) => !!needle && ` ${hay} `.includes(` ${needle} `)
/** "Baby (feat. marzuz)" → "baby", "Trả Cho Anh - Remix" → "tra cho anh". */
const core = (s: string) =>
  fold(
    s
      .replace(/\s*[([].*$/, '')
      .replace(/\s+[-–—]\s.*$/, '')
      .replace(/\s+(ft|feat)\.?\s.*$/i, '')
      .trim(),
  )

/**
 * Which Deezer artist this is. Their songs decide: an artist is sure when one of `titles` (their songs on
 * Spotifree) is theirs on Deezer. Without that, names that fit are offered to choose from.
 */
export async function matchArtist(name: string, titles: string[] = []): Promise<Match> {
  const f = fold(name)
  if (!f) return { sure: null, candidates: [] }
  const fits = (n: string) => {
    const g = fold(n)
    return g === f || (f.length >= 3 && g.length >= 3 && (has(g, f) || has(f, g)))
  }
  const found = await deezer<{ data?: DzArtist[] }>(`search/artist?q=${enc(name)}&limit=10`)
  const near = new Map<number, Candidate>()
  for (const a of found?.data ?? []) if (fits(a.name)) near.set(a.id, toCandidate(a))

  const hits = new Map<number, number>()
  const hit = (a: DzArtist) => {
    if (!near.has(a.id)) near.set(a.id, toCandidate(a))
    hits.set(a.id, (hits.get(a.id) ?? 0) + 1)
  }
  for (const t of [...new Set(titles.map((t) => t.trim()).filter(Boolean))].slice(0, 3)) {
    const res = await deezer<{ data?: DzTrack[] }>(`search?q=${enc(`${t} ${name}`)}&limit=15`)
    const same = (res?.data ?? []).filter((x) => x.artist && core(t) && core(x.title) === core(t))
    for (const x of same) if (fits(x.artist.name)) hit(x.artist)
    // A guest ("feat.") or a remixer isn't the track's artist: they're among its contributors.
    if (!hits.size)
      for (const x of same.slice(0, 2)) {
        const track = await deezer<DzTrack>(`track/${x.id}?limit=1`)
        for (const a of track?.contributors ?? []) if (fits(a.name)) hit(a)
        if (hits.size) break
      }
    if (hits.size) break
  }

  const exact = (c: Candidate) => (fold(c.name) === f ? 1 : 0)
  const ranked = [...near.values()].sort((a, b) => (hits.get(b.id) ?? 0) - (hits.get(a.id) ?? 0) || exact(b) - exact(a) || b.fans - a.fans)
  const best = ranked[0]
  if (best && hits.get(best.id)) {
    // Track results carry no fan or album counts: fetch them for the card.
    if (!best.fans) {
      const full = await deezer<DzArtist>(`artist/${best.id}?limit=1`)
      if (full) Object.assign(best, toCandidate(full))
    }
    return { sure: best, candidates: ranked.slice(0, 4) }
  }
  return { sure: null, candidates: ranked.slice(0, 4) }
}

// ---------- Wikipedia ----------

const MUSIC = /ca sĩ|rapper|nhạc sĩ|nhóm nhạc|ban nhạc|nhà sản xuất âm nhạc|\bdj\b|nghệ sĩ|ca khúc|album|hát/i
const NOT_ONE = /có thể là|có thể chỉ|có thể đề cập|trang định hướng/i
const KINDS = ['ca sĩ', 'rapper', 'nhạc sĩ', 'ban nhạc', 'nhóm nhạc', 'ca sĩ Việt Nam', 'nghệ sĩ', 'nhà sản xuất âm nhạc']

interface WikiPage {
  title: string
  missing?: boolean
  description?: string
  extract?: string
  thumbnail?: { source: string; width: number; height: number }
  pageprops?: { disambiguation?: string }
}

async function wikipedia(names: string[]) {
  const asked = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
  const titles = asked.flatMap((n) => [n, ...KINDS.map((k) => `${n} (${k})`)]).slice(0, 50)
  const url =
    'https://vi.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&redirects=1' +
    '&prop=extracts|pageimages|description|pageprops&ppprop=disambiguation&exintro=1&explaintext=1' +
    `&piprop=thumbnail&pithumbsize=1600&titles=${enc(titles.join('|'))}`
  const res = await fetch(url).catch(() => null)
  if (!res?.ok) return null
  const q = (
    (await res.json().catch(() => null)) as {
      query?: { pages?: WikiPage[]; redirects?: { from: string; to: string }[]; normalized?: { from: string; to: string }[] }
    } | null
  )?.query
  if (!q?.pages) return null
  // The page each asked title ended up on, in the order asked: the plain name first.
  const to = new Map<string, string>()
  for (const r of [...(q.normalized ?? []), ...(q.redirects ?? [])]) to.set(r.from, to.get(r.to) ?? r.to)
  const final = (t: string) => {
    let x = t
    for (let i = 0; i < 3 && to.has(x); i++) x = to.get(x)!
    return x
  }
  const pages = new Map(q.pages.map((p) => [p.title, p]))
  for (const t of titles) {
    const p = pages.get(final(t))
    if (!p || p.missing || p.pageprops?.disambiguation !== undefined || !p.extract) continue
    const head = `${p.description ?? ''} ${p.extract.slice(0, 400)}`
    if (NOT_ONE.test(p.extract.slice(0, 200)) || !MUSIC.test(head)) continue
    return p
  }
  return null
}

/** The first paragraphs of the article, about 1,000 characters, without cutting a sentence. */
function intro(text: string) {
  const paras = text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 40)
  let out = ''
  for (const p of paras) {
    if (out && out.length + p.length > 1200) break
    out += (out ? '\n\n' : '') + p
  }
  if (out.length > 1600) {
    const cut = out.slice(0, 1600)
    out = cut.slice(0, Math.max(cut.lastIndexOf('. '), 400) + 1)
  }
  return out
}

// ---------- TheAudioDB ----------

async function audioDb(name: string) {
  const res = await fetch(`https://www.theaudiodb.com/api/v1/json/123/search.php?s=${enc(name)}`).catch(() => null)
  if (!res?.ok) return null
  const a = ((await res.json().catch(() => null)) as { artists?: { strArtist: string; strArtistFanart?: string | null }[] | null } | null)
    ?.artists?.[0]
  return a && fold(a.strArtist) === fold(name) ? a : null
}

// ---------- the "about" text from their releases ----------

const GENRES: Record<number, string> = {
  116: 'rap/hip-hop',
  132: 'pop',
  152: 'rock',
  165: 'R&B',
  106: 'nhạc điện tử',
  113: 'dance',
  85: 'alternative',
  98: 'nhạc cổ điển',
  129: 'jazz',
  466: 'folk',
  173: 'nhạc phim',
  144: 'reggae',
  153: 'blues',
  84: 'country',
  464: 'metal',
  169: 'soul & funk',
  197: 'latin',
}

const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} và ${xs[xs.length - 1]}`)

/** A few plain facts from the artist's releases: genre, since when, how many, which ones, their hits. */
function catalogueBio(name: string, albums: DzAlbum[], top: DzTrack[]): string | null {
  const real = albums.filter((a) => a.record_type !== 'compile')
  if (!real.length) return null
  const year = (a: DzAlbum) => Number(a.release_date?.slice(0, 4)) || 0
  const big = real.filter((a) => a.record_type === 'album' || a.record_type === 'ep')
  const bigTitles = new Set(big.map((a) => fold(a.title)))
  // A single named like the album it came before is the same release.
  const singles = real.filter((a) => a.record_type === 'single' && !bigTitles.has(fold(a.title)))
  const count = (type: string) => new Set(real.filter((a) => a.record_type === type).map((a) => fold(a.title))).size
  const years = real.map(year).filter((y) => y > 1900)
  const first = years.length ? Math.min(...years) : 0
  const genres = new Map<string, number>()
  for (const a of real) {
    const g = GENRES[a.genre_id ?? 0]
    if (g) genres.set(g, (genres.get(g) ?? 0) + 1)
  }
  const genre = [...genres].sort((a, b) => b[1] - a[1])[0]?.[0]

  const lines: string[] = []
  const made = [
    count('album') && `${count('album')} album`,
    count('ep') && `${count('ep')} EP`,
    singles.length && `${new Set(singles.map((a) => fold(a.title))).size} đĩa đơn`,
  ].filter((x): x is string => !!x)
  lines.push(
    `${name} là nghệ sĩ${genre ? ` ${genre}` : ''}${first ? `, phát hành nhạc từ năm ${first}` : ''}.` +
      (made.length ? ` Đến nay đã ra mắt ${and(made)}.` : ''),
  )
  const seen = new Set<string>()
  const releases = [...big]
    .sort((a, b) => (b.release_date ?? '').localeCompare(a.release_date ?? ''))
    .filter((a) => !seen.has(fold(a.title)) && !!seen.add(fold(a.title)))
    .slice(0, 6)
    .map((a) => (year(a) ? `${a.title} (${year(a)})` : a.title))
  if (releases.length) lines.push(`Album và EP: ${releases.join(', ')}.`)
  const songs = [...new Set(top.map((t) => t.title.replace(/\s*\((feat|ft)\.?[^)]*\)/i, '').trim()))].slice(0, 5)
  if (songs.length) lines.push(`Bài hát nổi bật: ${songs.join(', ')}.`)
  return lines.join('\n\n')
}

/** Letters only Vietnamese uses (not the á, é, ó… of Spanish or French). */
const VIETNAMESE = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i

/**
 * Photo, wide photo and "about" text for this artist (`c` = who they are on Deezer, when known; `titles` =
 * their songs on Spotifree). Deezer sometimes keeps namesakes on one page (a Vietnamese "Tage" among a
 * foreign one's 70 albums): when a Vietnamese artist's Deezer page has many releases and few of them are
 * Vietnamese, that page's photo and releases aren't used.
 */
export async function artistDetails(name: string, c: Candidate | null, titles: string[] = []): Promise<ArtistInfo> {
  const [wiki, adb, albums, top] = await Promise.all([
    wikipedia(c && fold(c.name) !== fold(name) ? [name, c.name] : [name]).catch(() => null),
    // Only well-known artists are there, and only under their exact name.
    c && c.fans >= 20_000 ? audioDb(c.name).catch(() => null) : Promise.resolve(null),
    c ? deezer<{ data?: DzAlbum[] }>(`artist/${c.id}/albums?limit=100`) : Promise.resolve(null),
    c ? deezer<{ data?: DzTrack[] }>(`artist/${c.id}/top?limit=8`) : Promise.resolve(null),
  ])
  const photo = wiki?.thumbnail
  const wide = photo && photo.width >= 900 && photo.width >= photo.height * 1.4 ? photo.source : null
  const fromWiki = wiki?.extract ? intro(wiki.extract) : ''
  const releases = albums?.data ?? []
  const vietnamese = releases.filter((a) => VIETNAMESE.test(a.title)).length
  const mixed = titles.some((t) => VIETNAMESE.test(t)) && releases.length >= 25 && vietnamese < releases.length * 0.25
  const fromReleases = c && !mixed ? catalogueBio(name, releases, top?.data ?? []) : null
  return {
    picture: (!mixed && c?.picture) || (photo && !wide ? photo.source : null),
    banner: wide ? { url: wide, copy: true } : adb?.strArtistFanart ? { url: adb.strArtistFanart, copy: false } : null,
    bio: fromWiki ? `${fromWiki}\n\nNguồn: Wikipedia` : fromReleases,
    bioFrom: fromWiki ? 'wikipedia' : fromReleases ? 'catalogue' : null,
    mixed,
  }
}

/** A picture from the web as a file to upload, or null when it can't be had. */
export async function imageFile(url: string, name: string): Promise<File | null> {
  const res = await fetch(url).catch(() => null)
  if (!res?.ok) return null
  const blob = await res.blob()
  if (!blob.type.startsWith('image/') || blob.size < 1000) return null
  const slug = fold(name).replace(/ /g, '-') || 'artist'
  return new File([blob], `${slug}.${blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: blob.type })
}

/** "12345" → "12,3 N". */
export function fansLabel(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} Tr`
  if (n >= 1e3) return `${(n / 1e3).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} N`
  return String(n)
}
