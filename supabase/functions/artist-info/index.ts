// Spotifree Studio → Nghệ sĩ: who an artist is, from Spotify and YouTube's official APIs.
//
// Supabase → Edge Functions → Deploy a new function → name it "artist-info", paste this file, Deploy.
// Then Edge Functions → Secrets, one source or both:
// - SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET (developer.spotify.com → your app → Settings; Spotify
//   asks for Premium to use its Web API): name, picture, verified. Spotify's API has no bio or banner.
// - YOUTUBE_API_KEY (Google Cloud → APIs & Services → YouTube Data API v3 → API key): adds the banner and
//   the "about" from their channel.
// The keys stay in Supabase: the app and the browser never see them.
//
// Only Studio admins may call it. Asked: { name, titles: their songs on Spotifree, spotifyId?: the one
// picked }. Answers:
// - sure: the artist, when one of `titles` is theirs on Spotify (featured artists included); without
//   Spotify, when a video of one of `titles` is on a YouTube channel named like them. Otherwise
//   `candidates` to choose from, nothing filled in.
// - youtube: their channel, only when it is named like them and has one of their songs (their own releases
//   on Spotify count, for featured artists), or, for a name with no songs yet, a channel with exactly that
//   name: picture, wide banner, and its description as the "about".
// - youtubeIssue: why nothing came from YouTube ('off' no key, 'quota' today's quota used up, 'key' wrong key or
//   YouTube Data API v3 not enabled). Each artist costs 100 to 300 of the 10 000 daily units (one to three searches).
// - v: this file's version (VERSION), for Studio to ask for the update when Supabase still has an older one.
// Also { find: "track", q }: a song's details on Spotify, for Studio → Nhập hàng loạt to check against Apple Music.
// Information only: no music is fetched.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

/** This file's version, for Studio to ask for the update when Supabase still has an older one. */
const VERSION = 5
const env = (k: string) => Deno.env.get(k) ?? ''
const enc = encodeURIComponent
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const has = (hay: string, needle: string) => !!needle && ` ${hay} `.includes(` ${needle} `)
/** "Baby (feat. marzuz)" → "Baby", "Trả Cho Anh - Remix" → "Trả Cho Anh". */
const bare = (s: string) =>
  s
    .replace(/\s*[([].*$/, '')
    .replace(/\s+[-–—]\s.*$/, '')
    .replace(/\s+(ft|feat)\.?\s.*$/i, '')
    .trim()
const core = (s: string) => fold(bare(s))

interface Artist {
  /** Spotify artist id, or YouTube channel id ("UC…") when found without Spotify. */
  id: string
  source: 'spotify' | 'youtube'
  name: string
  picture: string | null
  fans: number
  genres: string[]
  url: string
}
interface Channel {
  id: string
  title: string
  picture: string | null
  banner: string | null
  bio: string | null
  fans: number
  url: string
}

// ---------- Spotify ----------

let token: { value: string; until: number } | null = null
async function spotifyToken() {
  if (token && token.until > Date.now() + 60_000) return token.value
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${env('SPOTIFY_CLIENT_ID')}:${env('SPOTIFY_CLIENT_SECRET')}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  })
  if (!res.ok) throw new Error(`spotify_login ${res.status}`)
  const data = await res.json()
  token = { value: data.access_token, until: Date.now() + data.expires_in * 1000 }
  return token.value
}

/** Searches Spotify wouldn't answer (too many at once, 429): told to Studio so "nothing found" isn't taken for "not on Spotify". */
let busy = 0

async function spotify(path: string): Promise<any> {
  for (let k = 0; k < 3; k++) {
    const res = await fetch(`https://api.spotify.com/v1/${path}`, { headers: { Authorization: `Bearer ${await spotifyToken()}` } })
    if (res.status === 429) {
      if (k === 2) break
      await new Promise((r) => setTimeout(r, Math.min(8, Number(res.headers.get('Retry-After')) || 2) * 1000))
      continue
    }
    if (res.status >= 500) {
      if (k === 2) break
      await new Promise((r) => setTimeout(r, 1000))
      continue
    }
    // 403: the app can't use the Web API (Spotify asks for Premium): go on without Spotify.
    if (res.status === 403) throw new Error('spotify_forbidden')
    return res.ok ? res.json() : null
  }
  busy++
  return null
}

const toArtist = (a: any): Artist => ({
  id: a.id,
  source: 'spotify',
  name: a.name,
  picture: a.images?.[0]?.url ?? null,
  fans: a.followers?.total ?? 0,
  genres: a.genres ?? [],
  url: a.external_urls?.spotify ?? `https://open.spotify.com/artist/${a.id}`,
})

/** A song as Spotify lists it (details only). */
const toTrack = (t: any) => ({
  name: String(t.name ?? ''),
  artists: ((t.artists ?? []) as any[]).map((a) => String(a.name ?? '')).filter(Boolean),
  album: String(t.album?.name ?? ''),
  /** 'album' | 'single' | 'compilation' (Spotify calls an EP a single with 4–6 songs). */
  albumType: String(t.album?.album_type ?? ''),
  albumTracks: Number(t.album?.total_tracks) || 0,
  albumArtists: ((t.album?.artists ?? []) as any[]).map((a) => String(a.name ?? '')).filter(Boolean),
  release: String(t.album?.release_date ?? ''),
  track: Number(t.track_number) || null,
  ms: Number(t.duration_ms) || null,
  cover: (t.album?.images?.[0]?.url as string | undefined) ?? null,
  url: String(t.external_urls?.spotify ?? ''),
})

async function findOnSpotify(name: string, titles: string[]) {
  const f = fold(name)
  const fits = (n: string) => {
    const g = fold(n)
    return g === f || (f.length >= 3 && g.length >= 3 && (has(g, f) || has(f, g)))
  }
  // Their songs decide: a track with the same name that credits this artist (main or featured).
  const hits = new Map<string, number>()
  for (const t of titles.slice(0, 3)) {
    const res = await spotify(`search?type=track&market=VN&limit=10&q=${enc(`${bare(t)} ${name}`)}`)
    for (const tr of res?.tracks?.items ?? []) {
      if (!core(t) || core(tr.name) !== core(t)) continue
      for (const a of tr.artists ?? []) if (fits(a.name)) hits.set(a.id, (hits.get(a.id) ?? 0) + 1)
    }
    if (hits.size) break
  }
  if (hits.size) {
    const id = [...hits].sort((a, b) => b[1] - a[1])[0][0]
    const a = await spotify(`artists/${id}`)
    if (a) return { sure: toArtist(a), candidates: [] as Artist[] }
  }
  const res = await spotify(`search?type=artist&market=VN&limit=8&q=${enc(name)}`)
  const candidates = ((res?.artists?.items ?? []) as any[])
    .filter((a) => fits(a.name))
    .map(toArtist)
    .sort((a, b) => Number(fold(b.name) === f) - Number(fold(a.name) === f) || b.fans - a.fans)
    .slice(0, 4)
  return { sure: null, candidates }
}

// ---------- YouTube ----------

/** Why YouTube can't answer at all: today's quota is used up, or the key is wrong / the API isn't enabled. */
class YouTubeDown extends Error {}
async function youtube(path: string): Promise<any> {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${env('YOUTUBE_API_KEY')}`)
  if (res.ok) return res.json()
  if (res.status === 400 || res.status === 403) {
    const e = (await res.json().catch(() => null))?.error
    const reason = String(e?.errors?.[0]?.reason ?? '')
    if (/quota|dailyLimit|rateLimit/i.test(reason)) throw new YouTubeDown('quota')
    if (/keyInvalid|accessNotConfigured|ipRefererBlocked|forbidden/i.test(reason) || /api key/i.test(String(e?.message ?? ''))) {
      throw new YouTubeDown('key')
    }
  }
  return null
}

/** "RPT MCK Official", "MCK - Topic" → "rpt mck", "mck". */
const channelName = (s: string) => fold(s.replace(/\s*-\s*topic$/i, '').replace(/\b(official|music|channel|tv|vevo|offical)\b/gi, ' '))
const isTopic = (s: string) => /\s-\s*topic$/i.test(s)

/** The channel description without contacts and links: what's left is about the artist. */
function aboutText(s: string) {
  const lines = s
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(
      (l) =>
        !/@|https?:\/\/|www\.|\.com\b|booking|contact|liên hệ|lien he|email|e-mail|hotline|sđt|\bsdt\b|zalo|business|management|\+?\d[\d .-]{7,}/i.test(
          l,
        ),
    )
  const text = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text.length >= 30 ? text.slice(0, 2000) : null
}

/** The latest videos a channel uploaded (1 unit a page, against 100 for a search). */
async function uploads(channelId: string): Promise<string[]> {
  const out: string[] = []
  let page = ''
  for (let k = 0; k < 2; k++) {
    const res = await youtube(`playlistItems?part=snippet&maxResults=50&playlistId=UU${channelId.slice(2)}${page && `&pageToken=${page}`}`)
    for (const v of res?.items ?? []) out.push(fold(v.snippet?.title ?? ''))
    page = res?.nextPageToken ?? ''
    if (!page) break
  }
  return out
}

/**
 * Their channel: one named like them that uploaded one of `titles` (their own releases on Spotify, then their
 * songs on Spotifree: a featured artist's songs are on the main artist's channel), or a video of one of the
 * first two on a channel named like them. With no songs at all, a channel with exactly their name, to be checked by hand.
 */
async function channelFor(names: string[], titles: string[]): Promise<{ id: string; sure: boolean } | null> {
  const wanted = new Set(names.map(fold).filter(Boolean))
  const fits = (title: string) => {
    const g = channelName(title)
    return [...wanted].some((w) => g === w || (w.length >= 3 && has(g, w)))
  }
  // Short titles ("Ma", "Em") would be found in anyone's uploads.
  const cores = [...new Set(titles.map(core))].filter((c) => c.length >= 4)

  // Channels named like them (one search), each checked against what it uploaded.
  const res = await youtube(`search?part=snippet&type=channel&maxResults=10&q=${enc(names[0])}`)
  const named = ((res?.items ?? []) as any[])
    .map((c) => ({ id: (c.snippet?.channelId ?? c.id?.channelId) as string | undefined, title: String(c.snippet?.title ?? '') }))
    .filter((c) => c.id && !isTopic(c.title) && fits(c.title))
    .sort((a, b) => Number(wanted.has(channelName(b.title))) - Number(wanted.has(channelName(a.title))))
  if (!titles.length) {
    const exact = named.find((c) => wanted.has(channelName(c.title)))
    return exact ? { id: exact.id!, sure: false } : null
  }
  for (const c of cores.length ? named.slice(0, 3) : []) {
    const up = await uploads(c.id!)
    if (up.some((v) => cores.some((t) => has(v, t)))) return { id: c.id!, sure: true }
  }

  // A video of one of their songs, on a channel named like them.
  for (const t of titles.slice(0, 2)) {
    const res = await youtube(`search?part=snippet&type=video&maxResults=8&regionCode=VN&q=${enc(`${bare(t)} ${names[0]}`)}`)
    const item = ((res?.items ?? []) as any[]).find(
      (v) => has(fold(v.snippet?.title ?? ''), core(t)) && !isTopic(v.snippet?.channelTitle ?? '') && fits(v.snippet?.channelTitle ?? ''),
    )
    if (item) return { id: item.snippet.channelId, sure: true }
  }
  return null
}

async function channel(id: string): Promise<Channel | null> {
  const res = await youtube(`channels?part=snippet,brandingSettings,statistics&id=${enc(id)}`)
  const c = res?.items?.[0]
  if (!c) return null
  const thumbs = c.snippet?.thumbnails ?? {}
  const pic: string | null = (thumbs.high ?? thumbs.medium ?? thumbs.default)?.url ?? null
  const banner: string | null = c.brandingSettings?.image?.bannerExternalUrl ?? null
  return {
    id,
    title: c.snippet?.title ?? '',
    picture: pic ? pic.replace(/=s\d+-/, '=s800-') : null,
    banner: banner ? `${banner}=w2560` : null,
    bio: aboutText(c.snippet?.description ?? ''),
    fans: Number(c.statistics?.subscriberCount) || 0,
    url: c.snippet?.customUrl ? `https://www.youtube.com/${c.snippet.customUrl}` : `https://www.youtube.com/channel/${id}`,
  }
}

/** Their own albums and singles on Spotify, newest first (none when Spotify won't say). */
async function releases(id: string): Promise<string[]> {
  const res = await spotify(`artists/${id}/albums?include_groups=album,single&market=VN&limit=10`).catch(() => null)
  return ((res?.items ?? []) as any[]).map((a) => String(a.name ?? '')).filter(Boolean)
}

/** The channel of an artist already known (found on Spotify, or picked by hand when there are no songs). */
async function findOnYouTube(names: string[], titles: string[], own: string[] = []) {
  // Their own releases first: a featured artist's songs here are on someone else's channel.
  const all = [...new Map([...own, ...titles].map((t) => [core(t), t])).values()]
  const found = await channelFor(names, all)
  return found && (found.sure || !all.length) ? channel(found.id) : null
}

/** The artist as their channel shows them: "RPT MCK Official" → "RPT MCK". */
const fromChannel = (c: Channel): Artist => ({
  id: c.id,
  source: 'youtube',
  name:
    c.title
      .replace(/\s*-\s*topic$/i, '')
      .replace(/\s+(official(\s+(music|channel))?|offical|music|channel|tv|vevo)$/i, '')
      .trim() || c.title,
  picture: c.picture,
  fans: c.fans,
  genres: [],
  url: c.url,
})

/** Without Spotify: their YouTube channel is who they are. */
async function byYouTube(name: string, titles: string[], picked: string | null) {
  if (picked && /^UC[\w-]{22}$/.test(picked)) {
    const c = await channel(picked)
    return { sure: c ? fromChannel(c) : null, candidates: [] as Artist[], youtube: c }
  }
  const found = await channelFor([name], titles)
  const c = found ? await channel(found.id) : null
  if (!c) return { sure: null, candidates: [] as Artist[], youtube: null }
  return found!.sure ? { sure: fromChannel(c), candidates: [], youtube: c } : { sure: null, candidates: [fromChannel(c)], youtube: null }
}

// ---------- the request ----------

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)

  // Studio admins only (the same check the database uses).
  const auth = req.headers.get('Authorization') ?? ''
  const apikey = env('SUPABASE_ANON_KEY') || req.headers.get('apikey') || ''
  const admin = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/is_admin`, {
    method: 'POST',
    headers: { apikey, Authorization: auth, 'Content-Type': 'application/json' },
    body: '{}',
  })
    .then((r) => (r.ok ? r.json() : false))
    .catch(() => false)
  if (admin !== true) return json({ error: 'not_admin' }, 403)

  // Spotify (both of its keys), YouTube, or both.
  const SPOTIFY_KEYS = ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET']
  const spotifyKeys = SPOTIFY_KEYS.filter((k) => env(k))
  const withYouTube = !!env('YOUTUBE_API_KEY')
  const missing = spotifyKeys.length === 1 ? SPOTIFY_KEYS.filter((k) => !env(k)) : !spotifyKeys.length && !withYouTube ? SPOTIFY_KEYS : []
  if (missing.length) return json({ error: 'missing_keys', missing })
  const withSpotify = spotifyKeys.length === 2

  const body = await req.json().catch(() => null)
  const name = String(body?.name ?? '')
    .trim()
    .slice(0, 100)
  const titles: string[] = (Array.isArray(body?.titles) ? body.titles : [])
    .map((t: unknown) => String(t).trim().slice(0, 150))
    .filter(Boolean)
    .slice(0, 5)
  // A Spotify artist id (22 letters and digits) or a YouTube channel id ("UC" + 22).
  // { youtube: false }: Spotify only (Studio's photo check), so YouTube's daily quota isn't spent.
  const askYouTube = withYouTube && body?.youtube !== false
  // Why there is nothing from YouTube, for Studio to say: 'off' no key, 'quota' used up today, 'key' key or API not working.
  let youtubeIssue: 'off' | 'quota' | 'key' | null = withYouTube ? null : 'off'
  const viaYouTube = async <T>(f: () => Promise<T>): Promise<T | null> => {
    try {
      return await f()
    } catch (err) {
      if (err instanceof YouTubeDown) youtubeIssue = err.message as 'quota' | 'key'
      return null
    }
  }
  const answer = (a: object) => json({ ...a, youtubeIssue, v: VERSION })
  const picked = typeof body?.spotifyId === 'string' && /^([A-Za-z0-9]{22}|UC[\w-]{22})$/.test(body.spotifyId) ? body.spotifyId : null

  // Studio → Nhập hàng loạt: { find: 'track', q: [up to 3 searches] } → Spotify's details of the songs found
  // (name, artists, album, release, track number, length, cover), for Studio to check against Apple Music.
  if (body?.find === 'track') {
    if (!withSpotify) return json({ error: 'missing_keys', missing: SPOTIFY_KEYS })
    const qs: string[] = (Array.isArray(body.q) ? body.q : [body.q])
      .map((q: unknown) =>
        String(q ?? '')
          .trim()
          .slice(0, 200),
      )
      .filter(Boolean)
      .slice(0, 3)
    try {
      const found = new Map<string, unknown>()
      busy = 0
      for (const q of qs) {
        const res = await spotify(`search?type=track&market=VN&limit=10&q=${enc(q)}`)
        for (const t of (res?.tracks?.items ?? []) as any[]) if (t?.id && !found.has(t.id)) found.set(t.id, toTrack(t))
      }
      // Spotify answered none of the searches: busy, not "not on Spotify".
      if (busy && busy === qs.length) return json({ error: 'spotify_busy', v: VERSION }, 429)
      return json({ tracks: [...found.values()], busy, v: VERSION })
    } catch (err) {
      const msg = String((err as Error)?.message ?? err)
      return json(
        { error: msg === 'spotify_forbidden' ? 'spotify_premium' : msg.startsWith('spotify_login') ? 'spotify_keys' : 'failed' },
        502,
      )
    }
  }

  if (!name) return json({ error: 'no_name' }, 400)

  try {
    const none = { sure: null, candidates: [], youtube: null }
    if (!withSpotify && !askYouTube) return json({ error: 'missing_keys', missing: SPOTIFY_KEYS })
    if (!askYouTube && picked?.startsWith('UC')) return answer(none)
    if (!withSpotify || picked?.startsWith('UC')) {
      return answer(withYouTube ? ((await viaYouTube(() => byYouTube(name, titles, picked))) ?? none) : none)
    }
    let sure: Artist | null = null
    let candidates: Artist[] = []
    try {
      if (picked) {
        const a = await spotify(`artists/${picked}`)
        sure = a ? toArtist(a) : null
      } else ({ sure, candidates } = await findOnSpotify(name, titles))
    } catch (err) {
      if ((err as Error)?.message !== 'spotify_forbidden') throw err
      if (!askYouTube) return json({ error: 'spotify_premium' }, 502)
      return answer((await viaYouTube(() => byYouTube(name, titles, null))) ?? none)
    }
    // YouTube only for who it is: the artist found, or the one picked.
    const own = sure && askYouTube ? await releases(sure.id) : []
    const yt = sure && askYouTube ? await viaYouTube(() => findOnYouTube([name, sure!.name], titles, own)) : null
    return answer({ sure, candidates, youtube: yt })
  } catch (err) {
    const msg = String((err as Error)?.message ?? err)
    return json({ error: msg.startsWith('spotify_login') ? 'spotify_keys' : 'failed', detail: msg.slice(0, 200) }, 502)
  }
}

Deno.serve(handle)
