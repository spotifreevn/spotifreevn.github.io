// Spotifree → Spotify catalog: search, artists, albums and tracks from Spotify's official Web API.
//
// Supabase → Edge Functions → Deploy a new function → name it "spotify", paste this file, Deploy.
// Then open the function → Settings → turn OFF "Verify JWT" (listeners call it without signing in;
// the app's publishable key is not a JWT) → Save.
// It uses the same secrets as artist-info: SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.
// The secret stays here: the app only ever gets the information below, never a token.
//
// GET ?op=search&q=…&type=track|artist|album|playlist&offset=0
//     ?op=artist&id=…            the artist and their first albums / singles
//     ?op=artist-albums&id=…&offset=…
//     ?op=album&id=…             the album and its tracks
//     ?op=album-tracks&id=…&offset=…
//     ?op=track&id=…
// Information only: no audio is fetched or passed on. Listening happens in Spotify's own embed player.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
}
const env = (k: string) => Deno.env.get(k) ?? ''
const API = 'https://api.spotify.com/v1'
const MARKET = 'VN'
/** Spotify's Personal tier: at most 10 results per page. */
const PAGE = 10

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS,
      'Content-Type': 'application/json',
      // Let browsers reuse answers for a while, so going back and forth costs nothing.
      'Cache-Control': status === 200 ? 'public, max-age=600' : 'no-store',
      ...extra,
    },
  })

class SpotifyError extends Error {
  status: number
  retryAfter: number
  constructor(status: number, retryAfter = 0) {
    super(`spotify_${status}`)
    this.status = status
    this.retryAfter = retryAfter
  }
}

// ---------- token (Client Credentials), reused until shortly before it expires ----------

let token: { value: string; until: number } | null = null

async function getToken(fresh = false): Promise<string> {
  if (!fresh && token && token.until > Date.now()) return token.value
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${env('SPOTIFY_CLIENT_ID')}:${env('SPOTIFY_CLIENT_SECRET')}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  })
  if (!res.ok) throw new SpotifyError(res.status === 400 || res.status === 401 ? 401 : 502)
  const data = await res.json()
  token = { value: data.access_token, until: Date.now() + (Number(data.expires_in) - 60) * 1000 }
  return token.value
}

// ---------- cache: the same question is asked of Spotify once in a while, not every time ----------

const cache = new Map<string, { at: number; ttl: number; data: unknown }>()
const MAX_CACHE = 600

function cached(key: string) {
  const hit = cache.get(key)
  if (!hit) return undefined
  if (Date.now() - hit.at > hit.ttl) {
    cache.delete(key)
    return undefined
  }
  return hit.data
}
function remember(key: string, data: unknown, ttl: number) {
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!)
  cache.set(key, { at: Date.now(), ttl, data })
}

/** GET from the Web API: a new token once on 401, one short wait on 429, then gives up with the reason. */
async function spotify(path: string): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}/${path}`, { headers: { Authorization: `Bearer ${await getToken(attempt > 0)}` } })
    if (res.ok) return res.json()
    if (res.status === 401 && attempt === 0) continue
    if (res.status === 429) {
      const wait = Number(res.headers.get('Retry-After')) || 5
      if (attempt === 0 && wait <= 2) {
        await new Promise((r) => setTimeout(r, wait * 1000))
        continue
      }
      throw new SpotifyError(429, wait)
    }
    if (res.status === 404 || res.status === 400) throw new SpotifyError(404)
    throw new SpotifyError(res.status === 403 ? 403 : 502)
  }
}

// ---------- the shapes the app gets ----------

type Img = { url: string; width: number | null; height: number | null }
/** Biggest first, as Spotify sends them; the app picks a size. */
const images = (list: any[] | undefined): Img[] =>
  (list ?? []).filter((i) => i?.url).map((i) => ({ url: i.url, width: i.width ?? null, height: i.height ?? null }))
const who = (list: any[] | undefined) => (list ?? []).map((a) => ({ id: a.id as string, name: a.name as string }))

const toArtist = (a: any) => ({
  id: a.id,
  name: a.name,
  images: images(a.images),
  genres: Array.isArray(a.genres) ? a.genres : [],
  followers: typeof a.followers?.total === 'number' ? a.followers.total : null,
  spotify_url: a.external_urls?.spotify ?? `https://open.spotify.com/artist/${a.id}`,
})

const toAlbum = (a: any) => ({
  id: a.id,
  name: a.name,
  album_type: a.album_type ?? 'album',
  artists: who(a.artists),
  images: images(a.images),
  release_date: a.release_date ?? null,
  total_tracks: a.total_tracks ?? null,
  spotify_url: a.external_urls?.spotify ?? `https://open.spotify.com/album/${a.id}`,
})

/** `album` is passed for an album's own tracks, which come without it. */
const toTrack = (t: any, album?: any) => {
  const al = t.album ?? album
  return {
    id: t.id,
    name: t.name,
    artists: who(t.artists),
    album: al ? { id: al.id, name: al.name } : null,
    album_cover: images(al?.images)[0]?.url ?? null,
    images: images(al?.images),
    duration_ms: t.duration_ms ?? 0,
    explicit: !!t.explicit,
    track_number: t.track_number ?? null,
    spotify_url: t.external_urls?.spotify ?? `https://open.spotify.com/track/${t.id}`,
    // Only when Spotify really sends one: most tracks have none any more.
    preview_url: typeof t.preview_url === 'string' && t.preview_url ? t.preview_url : null,
    // A track that can't be played in Vietnam, when Spotify says so.
    playable: t.is_playable !== false,
  }
}

const page = (p: any, map: (x: any) => unknown) => ({
  items: ((p?.items ?? []) as any[]).filter(Boolean).map(map),
  total: p?.total ?? 0,
  offset: p?.offset ?? 0,
  next: !!p?.next,
})

// ---------- what each request does ----------

const ID = /^[A-Za-z0-9]{22}$/
const TYPES = ['track', 'artist', 'album', 'playlist']
const MIN = 60_000
const HOUR = 60 * MIN

const toPlaylist = (p: any) => ({
  id: p.id,
  name: p.name,
  owner: p.owner?.display_name ?? '',
  images: images(p.images),
  total_tracks: p.items?.total ?? p.tracks?.total ?? null,
  spotify_url: p.external_urls?.spotify ?? `https://open.spotify.com/playlist/${p.id}`,
})

async function answer(url: URL) {
  const op = url.searchParams.get('op') ?? ''
  const id = url.searchParams.get('id') ?? ''
  const offset = Math.max(0, Math.min(990, Math.floor(Number(url.searchParams.get('offset')) || 0)))

  if (op === 'search') {
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
    const type = url.searchParams.get('type') ?? 'track'
    if (!q || !TYPES.includes(type)) return { status: 400, body: { error: 'bad_request' } }
    const key = `s:${type}:${offset}:${q.toLowerCase()}`
    const hit = cached(key)
    if (hit) return { status: 200, body: hit }
    const res = await spotify(`search?q=${encodeURIComponent(q)}&type=${type}&market=${MARKET}&limit=${PAGE}&offset=${offset}`)
    const map = { track: (t: any) => toTrack(t), artist: toArtist, album: toAlbum, playlist: toPlaylist }[type]!
    const body = page(res[`${type}s`], map)
    remember(key, body, 30 * MIN)
    return { status: 200, body }
  }

  if (!ID.test(id)) return { status: 400, body: { error: 'bad_request' } }
  const key = `${op}:${id}:${offset}`
  const hit = cached(key)
  if (hit) return { status: 200, body: hit }
  let body: unknown

  if (op === 'artist') {
    const [artist, albums] = await Promise.all([
      spotify(`artists/${id}`),
      spotify(`artists/${id}/albums?include_groups=album,single,compilation&market=${MARKET}&limit=${PAGE}`),
    ])
    body = { artist: toArtist(artist), albums: page(albums, toAlbum) }
  } else if (op === 'artist-albums') {
    const albums = await spotify(
      `artists/${id}/albums?include_groups=album,single,compilation&market=${MARKET}&limit=${PAGE}&offset=${offset}`,
    )
    body = page(albums, toAlbum)
  } else if (op === 'album') {
    const album = await spotify(`albums/${id}?market=${MARKET}`)
    body = { album: toAlbum(album), tracks: page(album.tracks, (t: any) => toTrack(t, album)) }
  } else if (op === 'album-tracks') {
    const [album, tracks] = await Promise.all([
      spotify(`albums/${id}?market=${MARKET}`),
      spotify(`albums/${id}/tracks?market=${MARKET}&limit=${PAGE}&offset=${offset}`),
    ])
    body = page(tracks, (t: any) => toTrack(t, album))
  } else if (op === 'track') {
    body = { track: toTrack(await spotify(`tracks/${id}?market=${MARKET}`)) }
  } else return { status: 400, body: { error: 'bad_request' } }

  remember(key, body, 6 * HOUR)
  return { status: 200, body }
}

// ---------- a light limit per visitor, so one page can't use up the account's quota ----------

const visits = new Map<string, { at: number; n: number }>()
function tooMany(ip: string) {
  const now = Date.now()
  const v = visits.get(ip)
  if (!v || now - v.at > MIN) {
    if (visits.size > 5000) visits.clear()
    visits.set(ip, { at: now, n: 1 })
    return false
  }
  return ++v.n > 90
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'GET') return json({ error: 'method' }, 405)
  if (!env('SPOTIFY_CLIENT_ID') || !env('SPOTIFY_CLIENT_SECRET')) return json({ error: 'not_ready' }, 503)

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'anon'
  if (tooMany(ip)) return json({ error: 'rate_limited', retry_after: 30 }, 429, { 'Retry-After': '30' })

  try {
    const { status, body } = await answer(new URL(req.url))
    return json(body, status)
  } catch (err) {
    if (err instanceof SpotifyError) {
      if (err.status === 429) {
        return json({ error: 'rate_limited', retry_after: err.retryAfter }, 429, { 'Retry-After': String(err.retryAfter) })
      }
      if (err.status === 404) return json({ error: 'not_found' }, 404)
      if (err.status === 401) return json({ error: 'not_ready' }, 503)
      if (err.status === 403) return json({ error: 'forbidden' }, 403)
    }
    return json({ error: 'failed' }, 502)
  }
}

Deno.serve(handle)
