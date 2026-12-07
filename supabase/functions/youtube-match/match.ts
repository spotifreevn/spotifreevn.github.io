/**
 * Finding a song's official video on YouTube (YouTube Data API v3, free with a Google API key).
 *
 * Only videos the artist or YouTube itself put up count:
 *   - "<Artist> - Topic": the auto-generated channel YouTube Music makes from what the label delivers
 *     (the album recording, "Provided to YouTube by …");
 *   - the artist's own channel ("Sơn Tùng M-TP Official", "SOOBIN") or their VEVO channel.
 * Re-uploads, covers, karaoke, remixes, sped-up and other versions are left out, and so is anything
 * YouTube won't play in an embedded player (embedding off, age-restricted, blocked in the region).
 * Plain fetch only: runs in the Edge Function (Deno) and in Node for the tests.
 */

const API = 'https://www.googleapis.com/youtube/v3'

export interface SongQuery {
  title: string
  artist: string
  /** Seconds, when known: a video much shorter or longer is another recording. */
  duration?: number
}

export interface Candidate {
  id: string
  title: string
  channel: string
  /** From videos.list; missing before it is asked. */
  duration?: number
  playable?: boolean
}

export type Trust = 'topic' | 'vevo' | 'artist'

export interface Pick {
  id: string
  channel: string
  trust: Trust
  score: number
}

/** Lowercase, no Vietnamese accents, words only: "Sơn Tùng M-TP" → "son tung m tp". */
export function fold(s: string) {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Every name in a credit: "OSAD & Hà An Huy", "A, B", "A feat. B", "A x B". */
export function artistNames(credit: string) {
  return credit
    .split(/\s*(?:&|,|;|\s+feat\.?\s+|\s+ft\.?\s+|\s+featuring\s+|\s+x\s+|\s+và\s+|\s+with\s+)\s*/i)
    .map((n) => n.trim())
    .filter(Boolean)
}

/** The song's own name: without "(feat. …)", "[ft. …]", "(From …)". */
export function baseTitle(title: string) {
  return title
    .replace(/\s*[([](?:feat|ft|featuring|with|from|từ phim)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+[-–]\s+(?:feat|ft)\.?\s.*$/i, '')
    .trim()
}

/** Words that mark another version or not the song at all, unless the song's own title has them. */
const NOT_THE_SONG = [
  'cover',
  'karaoke',
  'remix',
  'rmx',
  'live',
  'lofi',
  'lo fi',
  'sped up',
  'speed up',
  'slowed',
  'reverb',
  '8d',
  'nightcore',
  'instrumental',
  'beat',
  'reaction',
  'tutorial',
  'huong dan',
  'hop am',
  'tone nam',
  'tone nu',
  'piano',
  'guitar',
  'violin',
  'acoustic',
  '1 hour',
  '1 gio',
  'playlist',
  'tong hop',
  'mashup',
  'lien khuc',
  'full album',
  'vinahouse',
  'house lak',
  'remake',
  'parody',
  'teaser',
  'trailer',
  'behind the scenes',
  'making',
  'dance practice',
  'choreography',
  'fancam',
  'shorts',
  'concert',
  'performance',
  'san khau',
  'version',
  'ver',
  'extended',
  'edit',
  'mix',
  'loop',
  'ringtone',
  'nhac chuong',
  'vietsub',
  'lyrics vietsub',
  'dance cover',
]

const has = (hay: string, word: string) => ` ${hay} `.includes(` ${word} `)

/** "taylorswiftvevo" → "taylorswift", "son tung m tp official" → "sontungmtp". */
function channelCore(channel: string) {
  let c = fold(channel).replace(/ /g, '')
  for (let i = 0; i < 3; i++) c = c.replace(/(officialchannel|official|offical|channel|music|vevo|topic|tv|mv)$/, '')
  return c
}

/** How far a channel is the artist's own (or YouTube's for them); null when it isn't. */
export function channelTrust(channel: string, credit: string): Trust | null {
  const c = fold(channel)
  const core = channelCore(channel)
  if (!core) return null
  // The same name once "Official", "Music", "VEVO", "- Topic"… are taken off; never just containing it
  // ("Karaoke Sơn Tùng M-TP Beat", "Sơn Tùng Fanclub" are not his).
  if (!artistNames(credit).some((n) => channelCore(n) === core)) return null
  if (/ topic$/.test(c)) return 'topic'
  if (/vevo$/.test(c)) return 'vevo'
  return 'artist'
}

/** Score a candidate for the song, or null when it isn't the song from an official channel. */
export function scoreCandidate(v: Candidate, song: SongQuery): Pick | null {
  if (v.playable === false) return null
  const trust = channelTrust(v.channel, song.artist)
  if (!trust) return null
  const title = fold(baseTitle(song.title))
  const vt = fold(v.title)
  if (!title || !has(vt, title)) return null
  const songWords = fold(song.title)
  if (NOT_THE_SONG.some((w) => has(vt, w) && !has(songWords, w))) return null
  let score = trust === 'topic' ? 100 : trust === 'vevo' ? 90 : 85
  if (v.duration !== undefined) {
    if (v.duration < 45 || v.duration > 15 * 60) return null
    if (song.duration) {
      const diff = v.duration - song.duration
      // The label's own recording runs the same length; a music video may add an intro and an outro.
      if (trust === 'topic' ? Math.abs(diff) > 12 : diff < -15 || diff > 150) return null
      score -= Math.min(40, Math.abs(diff) / 3)
    }
  }
  if (vt === title) score += 6
  if (has(vt, 'official')) score += 3
  return { id: v.id, channel: v.channel, trust, score }
}

/** The best candidate, or null. */
export function bestMatch(candidates: Candidate[], song: SongQuery): Pick | null {
  let best: Pick | null = null
  for (const c of candidates) {
    const p = scoreCandidate(c, song)
    if (p && (!best || p.score > best.score)) best = p
  }
  return best
}

/** "PT3M41S" → 221. */
export function isoSeconds(iso: string | undefined) {
  const m = iso?.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/)
  if (!m) return undefined
  return (+(m[1] ?? 0) * 24 + +(m[2] ?? 0)) * 3600 + +(m[3] ?? 0) * 60 + +(m[4] ?? 0)
}

export class QuotaError extends Error {
  constructor() {
    super('YouTube Data API: hết hạn mức hôm nay')
  }
}
export class KeyError extends Error {
  constructor(message: string) {
    super(`YouTube Data API: ${message}`)
  }
}

type Fetch = typeof fetch

async function call(fetcher: Fetch, path: string, params: Record<string, string>, key: string) {
  const url = `${API}/${path}?${new URLSearchParams({ ...params, key })}`
  const res = await fetcher(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
  const body = (await res.json().catch(() => ({}))) as {
    items?: unknown[]
    error?: { message?: string; errors?: { reason?: string }[] }
  }
  if (res.ok) return body.items ?? []
  const reason = body.error?.errors?.[0]?.reason ?? ''
  if (/quotaExceeded|dailyLimitExceeded|rateLimitExceeded/.test(reason)) throw new QuotaError()
  if (res.status === 400 || res.status === 403) throw new KeyError(body.error?.message ?? `HTTP ${res.status}`)
  throw new Error(`YouTube Data API: HTTP ${res.status}`)
}

interface SearchItem {
  id?: { videoId?: string }
  snippet?: { title?: string; channelTitle?: string; liveBroadcastContent?: string }
}
interface VideoItem {
  id: string
  snippet?: { title?: string; channelTitle?: string; liveBroadcastContent?: string }
  contentDetails?: {
    duration?: string
    regionRestriction?: { allowed?: string[]; blocked?: string[] }
    contentRating?: { ytRating?: string }
  }
  status?: { embeddable?: boolean; privacyStatus?: string; uploadStatus?: string }
}

/** "&#39;" and friends in search snippets. */
const unescape = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')

/** Whether YouTube would play this video in an embedded player in the region. */
function playableIn(v: VideoItem, region: string) {
  const r = v.contentDetails?.regionRestriction
  if (r?.blocked?.includes(region)) return false
  if (r?.allowed && !r.allowed.includes(region)) return false
  if (v.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted') return false
  if (v.status?.embeddable === false) return false
  if (v.status?.privacyStatus && v.status.privacyStatus !== 'public') return false
  if (v.status?.uploadStatus && v.status.uploadStatus !== 'processed') return false
  return v.snippet?.liveBroadcastContent ? v.snippet.liveBroadcastContent === 'none' : true
}

/** Details of videos by id (1 unit for up to 50): duration and whether they can play here. */
export async function videoDetails(ids: string[], key: string, region = 'VN', fetcher: Fetch = fetch): Promise<Candidate[]> {
  if (!ids.length) return []
  const items = (await call(
    fetcher,
    'videos',
    { part: 'snippet,contentDetails,status', id: ids.join(','), maxResults: '50' },
    key,
  )) as VideoItem[]
  return items.map((v) => ({
    id: v.id,
    title: unescape(v.snippet?.title ?? ''),
    channel: v.snippet?.channelTitle ?? '',
    duration: isoSeconds(v.contentDetails?.duration),
    playable: playableIn(v, region),
  }))
}

export interface FindResult {
  pick: Pick | null
  /** Quota units spent (search 100, videos 1). */
  units: number
}

/**
 * Search YouTube for the song and pick its official video. At most two searches (200 units of the
 * 10,000 a day): the plain one, then one aimed at the label's recording if the first finds nothing.
 */
export async function findOfficialVideo(song: SongQuery, key: string, region = 'VN', fetcher: Fetch = fetch): Promise<FindResult> {
  const title = baseTitle(song.title)
  const main = artistNames(song.artist)[0] ?? song.artist
  const queries = [`${main} ${title}`, `${title} ${main} official audio`]
  let units = 0
  const seen = new Set<string>()
  for (const q of queries) {
    const items = (await call(
      fetcher,
      'search',
      {
        part: 'snippet',
        q,
        type: 'video',
        maxResults: '10',
        videoEmbeddable: 'true',
        videoSyndicated: 'true',
        regionCode: region,
        safeSearch: 'none',
      },
      key,
    )) as SearchItem[]
    units += 100
    // Only what could be the song from an official channel is worth a detail lookup.
    const shortlist = items
      .map((i) => ({
        id: i.id?.videoId ?? '',
        title: unescape(i.snippet?.title ?? ''),
        channel: i.snippet?.channelTitle ?? '',
        live: i.snippet?.liveBroadcastContent,
      }))
      .filter((c) => c.id && !seen.has(c.id) && (!c.live || c.live === 'none') && scoreCandidate(c, song))
    for (const c of shortlist) seen.add(c.id)
    if (shortlist.length) {
      const details = await videoDetails(
        shortlist.map((c) => c.id),
        key,
        region,
        fetcher,
      )
      units += 1
      const pick = bestMatch(details, song)
      if (pick) return { pick, units }
    }
  }
  return { pick: null, units }
}
