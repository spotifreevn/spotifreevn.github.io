/**
 * Music API providers for the catalog sync, both free and without a key: Apple (iTunes Search and
 * lookup, and the Apple Music charts feed) and MusicBrainz. HTTP with retries, per-provider pacing,
 * a cache and a time budget, and the providers' answers normalised to one shape.
 * Plain fetch only, so it runs in the Edge Function (Deno) and in Node (scripts/music-sync-check.ts).
 */

export type ProviderId = 'apple' | 'musicbrainz'

export interface Cache {
  get(key: string): Promise<unknown | undefined>
  set(key: string, body: unknown, ttlSeconds: number): Promise<void>
}

export interface HttpStats {
  calls: number
  cacheHits: number
}

/** Minimum time between two calls to the same provider (their published or observed limits). */
const MIN_INTERVAL: Record<ProviderId, number> = {
  // iTunes Search/lookup: Apple publishes "about 20 calls per minute".
  apple: 3100,
  // MusicBrainz: 1 request per second per client.
  musicbrainz: 1100,
}
/** A call is only started if this much time is left: the fetch timeout plus room to save. */
const CALL_ROOM = 22_000

const USER_AGENT = 'Spotifree/1.1 (+https://spotifreevn.github.io)'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class HttpError extends Error {
  status: number
  url: string
  constructor(status: number, url: string, message: string) {
    super(message)
    this.status = status
    this.url = url
  }
}

/** The run's time is up: stop here, save what is done, carry on in the next run. */
export class OutOfTime extends Error {
  constructor() {
    super('Hết thời gian của lượt chạy')
  }
}

/** GET JSON with a cache, a per-provider pace, a timeout, up to 3 retries and a deadline. */
export class Http {
  stats: HttpStats = { calls: 0, cacheHits: 0 }
  private last: Partial<Record<ProviderId, number>> = {}
  private cache?: Cache
  private deadline: number

  constructor(cache?: Cache, deadline = Infinity) {
    this.cache = cache
    this.deadline = deadline
  }

  /** Whether there is time for another call. */
  hasTime(room = CALL_ROOM) {
    return Date.now() + room < this.deadline
  }

  async json(provider: ProviderId, url: string, ttlSeconds: number): Promise<unknown> {
    const key = `${provider}:${url}`
    if (this.cache && ttlSeconds > 0) {
      const hit = await this.cache.get(key)
      if (hit !== undefined) {
        this.stats.cacheHits++
        return hit
      }
    }
    let lastError: unknown
    for (let attempt = 0; attempt < 4; attempt++) {
      await this.pace(provider)
      if (!this.hasTime()) throw new OutOfTime()
      this.stats.calls++
      let wait = 1500 * 3 ** attempt
      try {
        const res = await fetch(url, {
          headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(20000),
        })
        if (res.ok) {
          const body = await res.json()
          if (this.cache && ttlSeconds > 0) await this.cache.set(key, body, ttlSeconds)
          return body
        }
        const retryable = res.status === 429 || res.status === 403 || res.status >= 500
        lastError = new HttpError(res.status, url, `${provider}: HTTP ${res.status}`)
        if (!retryable) break
        const after = Number(res.headers.get('retry-after'))
        if (after > 0) wait = Math.min(after, 30) * 1000
      } catch (e) {
        lastError = e
      }
      if (attempt < 3) {
        if (!this.hasTime(CALL_ROOM + wait)) throw new OutOfTime()
        await sleep(wait)
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError))
  }

  private async pace(provider: ProviderId) {
    const wait = (this.last[provider] ?? 0) + MIN_INTERVAL[provider] - Date.now()
    if (wait > 0) await sleep(wait)
    this.last[provider] = Date.now()
  }
}

// ---------- shared shapes ----------

export type ReleaseKind = 'Album' | 'EP' | 'Đĩa đơn'
export type Version = 'original' | 'remix' | 'live' | 'acoustic' | 'instrumental' | 'remastered' | 'other'

export interface NArtist {
  externalId: string
  name: string
  genre?: string
  url?: string
}
export interface NAlbum {
  externalId: string
  title: string
  artistExternalId?: string
  artistName: string
  kind: ReleaseKind
  releaseDate?: string
  artworkUrl?: string
  trackCount?: number
  genre?: string
  copyright?: string
  url?: string
}
export interface NTrack {
  externalId: string
  title: string
  artistExternalId?: string
  artistName: string
  albumExternalId?: string
  albumTitle?: string
  trackNumber?: number
  discNumber?: number
  durationMs?: number
  releaseDate?: string
  genre?: string
  explicit: boolean
  artworkUrl?: string
  previewUrl?: string
  url?: string
}

/** Lowercase, no Vietnamese accents, words only: "Sơn Tùng M-TP" → "son tung m tp". */
export function fold(s: string) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** The first name in a credit: "OSAD & Hà An Huy", "A, B", "A feat. B", "A x B" → "OSAD". */
export function firstArtist(credit: string) {
  return credit.split(/\s*(?:&|,|;|\s+feat\.?\s+|\s+ft\.?\s+|\s+featuring\s+|\s+x\s+|\s+và\s+)\s*/i)[0] ?? credit
}

/** "title|first artist" without accents: finds a song of the same name; never used to merge recordings. */
export const matchKey = (title: string, artist: string) => `${fold(title)}|${fold(firstArtist(artist))}`

/**
 * Which version of a song a title names, from what is in brackets or after " - ":
 * "Lạc Trôi (Triple D Remix)" → remix, "Hãy Trao Cho Anh - Live" → live. A plain title is the original.
 * Words in the song's own name ("Live Your Life") don't count.
 */
export function versionOf(title: string): Version {
  const parts = [...title.matchAll(/\(([^)]*)\)|\[([^\]]*)\]|\s[-–]\s(.+)$/g)]
    .map((m) => fold(m[1] ?? m[2] ?? m[3] ?? ''))
    // "(feat. Beat Boy)", "(From 'Phim')": names, not versions.
    .filter((p) => p && !/^(feat|ft|featuring|with|from|tu phim)\b/.test(p))
  const has = (re: RegExp) => parts.some((p) => re.test(p))
  if (has(/\boriginal (mix|version)\b/)) return 'original'
  if (has(/\b(remix|rmx|mix|vinahouse|bootleg|flip)\b/)) return 'remix'
  if (has(/\bunplugged\b/)) return 'acoustic'
  if (has(/\b(live|concert|live session)\b/)) return 'live'
  if (has(/\bacoustic\b/)) return 'acoustic'
  if (has(/\b(instrumental|karaoke|backing track|beat)\b/)) return 'instrumental'
  if (has(/\bremaster(ed)?\b/)) return 'remastered'
  if (has(/\b(sped up|speed up|slowed|reverb|lofi|lo fi|8d|edit|piano version|version|ver)\b/)) return 'other'
  return 'original'
}

// ---------- Apple: charts feed, iTunes Search and lookup (no key) ----------

const APPLE_FEED = 'https://rss.marketingtools.apple.com/api/v2'
const ITUNES = 'https://itunes.apple.com'

/** Apple artwork URLs end in "/100x100bb.jpg": ask for a size that looks sharp on big screens. */
export const appleArtwork = (url: string | undefined, size = 600) => url?.replace(/\/\d+x\d+(bb)?(\.\w+)$/, `/${size}x${size}bb$2`)

/** "Name - Single" / "Name - EP" → the plain title and its kind. */
export function releaseKind(title: string, trackCount?: number): { title: string; kind: ReleaseKind } {
  const m = title.match(/^(.*?)\s+-\s+(Single|EP)$/i)
  if (m) return { title: m[1], kind: m[2].toLowerCase() === 'ep' ? 'EP' : 'Đĩa đơn' }
  if (trackCount !== undefined && trackCount <= 3) return { title, kind: 'Đĩa đơn' }
  return { title, kind: 'Album' }
}

export interface FeedItem {
  id: string
  name: string
  artistName: string
  artistId?: string
  url?: string
}
export interface Feed {
  url: string
  items: FeedItem[]
}

/** Apple Music's most-played chart for one storefront ("vn", "us", …): songs or albums. */
export async function appleChart(http: Http, storefront: string, kind: 'songs' | 'albums', size: number): Promise<Feed> {
  const url = `${APPLE_FEED}/${storefront}/music/most-played/${size}/${kind}.json`
  // The feed updates about once a day.
  const body = (await http.json('apple', url, 3 * 3600)) as { feed?: { results?: Record<string, unknown>[] } }
  const results = body.feed?.results
  if (!Array.isArray(results)) throw new Error(`apple: bảng xếp hạng ${storefront}/${kind} không có dữ liệu`)
  return {
    url,
    items: results.map((r) => ({
      id: String(r.id),
      name: String(r.name ?? ''),
      artistName: String(r.artistName ?? ''),
      artistId: r.artistId ? String(r.artistId) : undefined,
      url: r.url ? String(r.url) : undefined,
    })),
  }
}

export type ItunesResult = Record<string, unknown> & { wrapperType?: string; kind?: string }

/** iTunes lookup for many ids at once (artists, albums or songs), in batches. */
export async function itunesLookup(
  http: Http,
  ids: string[],
  storefront: string,
  extra: Record<string, string> = {},
  batch = 100,
): Promise<ItunesResult[]> {
  const out: ItunesResult[] = []
  const unique = [...new Set(ids)].filter(Boolean)
  for (let i = 0; i < unique.length; i += batch) {
    const chunk = unique.slice(i, i + batch)
    const params = new URLSearchParams({ id: chunk.join(','), country: storefront, ...extra })
    // Lookups change rarely; half a day keeps re-runs cheap and still sees new releases.
    const body = (await http.json('apple', `${ITUNES}/lookup?${params}`, 12 * 3600)) as { results?: ItunesResult[] }
    out.push(...(body.results ?? []))
  }
  return out
}

/** iTunes Search: artists, albums or songs whose name matches the words given. */
export async function itunesSearch(
  http: Http,
  term: string,
  entity: 'musicArtist' | 'album' | 'song',
  storefront: string,
  limit: number,
): Promise<ItunesResult[]> {
  const params = new URLSearchParams({ term, entity, country: storefront, media: 'music', limit: String(limit) })
  const body = (await http.json('apple', `${ITUNES}/search?${params}`, 3600)) as { results?: ItunesResult[] }
  return body.results ?? []
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const day = (v: unknown) => str(v)?.slice(0, 10)
/** Drops Apple's tracking parameter. */
const cleanUrl = (v: unknown) =>
  str(v)
    ?.replace(/([?&])uo=\d+&?/, '$1')
    .replace(/[?&]$/, '')

export function appleArtistFrom(r: ItunesResult): NArtist | null {
  if (r.wrapperType !== 'artist' || !r.artistId) return null
  return {
    externalId: String(r.artistId),
    name: String(r.artistName ?? ''),
    genre: str(r.primaryGenreName),
    url: cleanUrl(r.artistLinkUrl),
  }
}

export function appleAlbumFrom(r: ItunesResult): NAlbum | null {
  if (r.wrapperType !== 'collection' || !r.collectionId) return null
  const trackCount = num(r.trackCount)
  const { title, kind } = releaseKind(String(r.collectionName ?? ''), trackCount)
  return {
    externalId: String(r.collectionId),
    title,
    artistExternalId: r.artistId ? String(r.artistId) : undefined,
    artistName: String(r.artistName ?? ''),
    kind,
    releaseDate: day(r.releaseDate),
    artworkUrl: appleArtwork(str(r.artworkUrl100)),
    trackCount,
    genre: str(r.primaryGenreName),
    copyright: str(r.copyright),
    url: cleanUrl(r.collectionViewUrl),
  }
}

export function appleTrackFrom(r: ItunesResult): NTrack | null {
  if (r.wrapperType !== 'track' || r.kind !== 'song' || !r.trackId) return null
  return {
    externalId: String(r.trackId),
    title: String(r.trackName ?? ''),
    artistExternalId: r.artistId ? String(r.artistId) : undefined,
    artistName: String(r.artistName ?? ''),
    albumExternalId: r.collectionId ? String(r.collectionId) : undefined,
    albumTitle: str(r.collectionName) ? releaseKind(String(r.collectionName)).title : undefined,
    trackNumber: num(r.trackNumber),
    discNumber: num(r.discNumber),
    durationMs: num(r.trackTimeMillis),
    releaseDate: day(r.releaseDate),
    genre: str(r.primaryGenreName),
    explicit: r.trackExplicitness === 'explicit',
    artworkUrl: appleArtwork(str(r.artworkUrl100)),
    previewUrl: str(r.previewUrl),
    url: cleanUrl(r.trackViewUrl),
  }
}

/** An artist as an album or song names them, for artists not looked up on their own. */
export function appleArtistOf(r: ItunesResult): NArtist | null {
  if (!r.artistId || !r.artistName) return null
  return { externalId: String(r.artistId), name: String(r.artistName) }
}

// ---------- MusicBrainz (no key, 1 request per second) ----------

const MB = 'https://musicbrainz.org/ws/2'
const esc = (s: string) => s.replace(/(["\\])/g, '\\$1')
const WEEK = 7 * 24 * 3600

export interface MbMatch {
  mbid: string
  isrc?: string
}

/**
 * The MusicBrainz recording for a song, only when the match is unambiguous: same title and first artist,
 * length within 3 seconds, a top score, and no second candidate that fits as well. Returns null otherwise:
 * two recordings that merely share a name are not the same song.
 */
export async function musicbrainzRecording(
  http: Http,
  title: string,
  artist: string,
  durationMs: number | undefined,
): Promise<MbMatch | null> {
  const query = `recording:"${esc(title)}" AND artist:"${esc(firstArtist(artist))}"`
  const url = `${MB}/recording?${new URLSearchParams({ query, fmt: 'json', limit: '5' })}`
  const body = (await http.json('musicbrainz', url, WEEK)) as { recordings?: Record<string, unknown>[] }
  const want = matchKey(title, artist)
  const fits = (body.recordings ?? []).filter((r) => {
    const credit = ((r['artist-credit'] as { name?: string }[] | undefined) ?? []).map((c) => c.name ?? '').join(', ')
    const length = num(r.length)
    return (
      (num(r.score) ?? 0) >= 95 &&
      matchKey(String(r.title ?? ''), credit) === want &&
      (durationMs === undefined || length === undefined || Math.abs(length - durationMs) <= 3000)
    )
  })
  if (fits.length !== 1) return null
  const isrcs = (fits[0].isrcs as string[] | undefined) ?? []
  return { mbid: String(fits[0].id), isrc: isrcs.length === 1 ? isrcs[0] : undefined }
}

export interface MbArtist {
  mbid: string
  /** ISO country code, e.g. VN. */
  country?: string
  /** Person, Group, … */
  type?: string
  aliases: string[]
}

/**
 * The MusicBrainz artist with exactly this name (or alias), when only one fits with a top score.
 * Many artists share a name; a guess would attach someone else's details, so no guess.
 */
export async function musicbrainzArtist(http: Http, name: string): Promise<MbArtist | null> {
  const url = `${MB}/artist?${new URLSearchParams({ query: `artist:"${esc(name)}"`, fmt: 'json', limit: '5' })}`
  const body = (await http.json('musicbrainz', url, WEEK)) as { artists?: Record<string, unknown>[] }
  const want = fold(name)
  const aliasesOf = (a: Record<string, unknown>) =>
    ((a.aliases as { name?: string }[] | undefined) ?? []).map((x) => x.name ?? '').filter(Boolean)
  const fits = (body.artists ?? []).filter(
    (a) => (num(a.score) ?? 0) >= 95 && (fold(String(a.name ?? '')) === want || aliasesOf(a).some((x) => fold(x) === want)),
  )
  if (fits.length !== 1) return null
  const a = fits[0]
  return {
    mbid: String(a.id),
    country: str(a.country),
    type: str(a.type),
    aliases: [...new Set(aliasesOf(a))].slice(0, 12),
  }
}

export interface MbReleaseGroup {
  mbid: string
  /** Album, Single, EP, … */
  type?: string
}

/** The MusicBrainz release group of an album: same title, same artist (by MusicBrainz id when known), only one. */
export async function musicbrainzReleaseGroup(
  http: Http,
  title: string,
  artist: string,
  artistMbid: string | null,
): Promise<MbReleaseGroup | null> {
  const who = artistMbid ? `arid:${artistMbid}` : `artist:"${esc(firstArtist(artist))}"`
  const url = `${MB}/release-group?${new URLSearchParams({ query: `releasegroup:"${esc(title)}" AND ${who}`, fmt: 'json', limit: '5' })}`
  const body = (await http.json('musicbrainz', url, WEEK)) as { 'release-groups'?: Record<string, unknown>[] }
  const want = fold(title)
  const fits = (body['release-groups'] ?? []).filter((g) => (num(g.score) ?? 0) >= 95 && fold(String(g.title ?? '')) === want)
  if (fits.length !== 1) return null
  return { mbid: String(fits[0].id), type: str(fits[0]['primary-type']) }
}
