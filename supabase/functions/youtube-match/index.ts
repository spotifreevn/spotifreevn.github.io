/**
 * Edge Function "youtube-match": the official YouTube video of catalog songs, so they play in full in
 * Spotifree's player through YouTube's embedded player (free; YouTube's terms: the video stays
 * visible and YouTube's ads are not blocked).
 *
 * The search runs here, with the YouTube Data API v3 (free, 10,000 units a day; a search costs 100),
 * and what it finds is kept on the song (music_tracks.youtube_id), so each song is searched once.
 *
 * Secrets (Supabase → Edge Functions → Secrets):
 *   YOUTUBE_API_KEY   A Google Cloud API key with "YouTube Data API v3" enabled (free).
 *   YOUTUBE_REGION    Optional: the country videos must play in (default VN).
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
 *
 * POST { ids: [music_tracks.id, …] }   (up to 10)
 *   → { configured, results: { [id]: { youtubeId, channel } | { youtubeId: null } | { pending: true } } }
 *     { youtubeId: null }: no official video was found (searched again after 30 days);
 *     { pending: true }: not searched in this call (the day's quota is used up, or too many at once).
 * POST { report: { id, youtubeId } }: the player couldn't play it; the video is checked again and
 *   forgotten if YouTube no longer plays it embedded, so the next request searches anew.
 * POST {} → { configured }
 */
import { findOfficialVideo, KeyError, QuotaError, videoDetails } from './match.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const MAX_IDS = 10
/** Searches in one call (each up to two YouTube searches, ~1 s each). */
const MAX_SEARCHES = 2
/** A song with no official video found is searched again after this long. */
const RETRY_NONE_DAYS = 30
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface Row {
  id: string
  title: string
  artist_name: string
  duration_ms: number | null
  youtube_id: string | null
  youtube_channel: string | null
  youtube_checked_at: string | null
}

type Result = { youtubeId: string; channel: string | null } | { youtubeId: null } | { pending: true }

/** Searches already running in this instance: two listeners asking for one song search once. */
const running = new Map<string, Promise<Result>>()
/** The day's quota ran out: no searches until this time. */
let quotaUntil = 0

function rest(path: string, init: RequestInit = {}) {
  const url = Deno.env.get('SUPABASE_URL')!
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  return fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...init.headers },
  })
}

async function save(id: string, youtubeId: string | null, channel: string | null) {
  const res = await rest(`music_tracks?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ youtube_id: youtubeId, youtube_channel: channel, youtube_checked_at: new Date().toISOString() }),
  })
  if (!res.ok) console.error('youtube-match: save', id, res.status, await res.text())
}

function search(row: Row, key: string, region: string): Promise<Result> {
  let p = running.get(row.id)
  if (!p) {
    p = (async (): Promise<Result> => {
      const { pick } = await findOfficialVideo(
        { title: row.title, artist: row.artist_name, duration: row.duration_ms ? row.duration_ms / 1000 : undefined },
        key,
        region,
      )
      await save(row.id, pick?.id ?? null, pick?.channel ?? null)
      return pick ? { youtubeId: pick.id, channel: pick.channel } : { youtubeId: null }
    })().finally(() => running.delete(row.id))
    running.set(row.id, p)
  }
  return p
}

/** Midnight Pacific time, when YouTube resets the quota (roughly: 08:00 UTC). */
function nextQuotaReset(now = Date.now()) {
  const d = new Date(now)
  d.setUTCHours(8, 0, 0, 0)
  if (d.getTime() <= now) d.setUTCDate(d.getUTCDate() + 1)
  return d.getTime()
}

async function lookup(ids: string[], key: string, region: string) {
  const res = await rest(
    `music_tracks?select=id,title,artist_name,duration_ms,youtube_id,youtube_channel,youtube_checked_at&id=in.(${ids.join(',')})`,
  )
  if (!res.ok) {
    const text = await res.text()
    // music-catalog.sql not run again yet: the columns are missing.
    if (text.includes('youtube_')) return reply(503, { configured: false, error: 'schema' })
    return reply(502, { error: `Database: HTTP ${res.status}` })
  }
  const rows = (await res.json()) as Row[]
  const results: Record<string, Result> = {}
  let searches = 0
  const stale = Date.now() - RETRY_NONE_DAYS * 86400_000
  for (const id of ids) {
    const row = rows.find((r) => r.id === id)
    if (!row) continue
    if (row.youtube_id) {
      results[id] = { youtubeId: row.youtube_id, channel: row.youtube_channel }
      continue
    }
    if (row.youtube_checked_at && Date.parse(row.youtube_checked_at) > stale) {
      results[id] = { youtubeId: null }
      continue
    }
    if (searches >= MAX_SEARCHES || Date.now() < quotaUntil) {
      results[id] = { pending: true }
      continue
    }
    searches++
    try {
      results[id] = await search(row, key, region)
    } catch (e) {
      if (e instanceof QuotaError) quotaUntil = nextQuotaReset()
      else if (e instanceof KeyError) return reply(503, { configured: false, error: e.message })
      else console.error('youtube-match:', id, e)
      results[id] = { pending: true }
    }
  }
  return reply(200, { configured: true, results })
}

async function report(id: string, youtubeId: string, key: string, region: string) {
  const res = await rest(`music_tracks?select=youtube_id&id=eq.${id}`)
  const row = res.ok ? ((await res.json()) as { youtube_id: string | null }[])[0] : undefined
  if (!row || row.youtube_id !== youtubeId) return reply(200, { configured: true, cleared: false })
  const [v] = await videoDetails([youtubeId], key, region)
  if (v?.playable) return reply(200, { configured: true, cleared: false })
  // Gone, private or no longer embeddable: forget it; the next request searches again.
  const patch = await rest(`music_tracks?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ youtube_id: null, youtube_channel: null, youtube_checked_at: null }),
  })
  return reply(200, { configured: true, cleared: patch.ok })
}

if (typeof Deno !== 'undefined')
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
    if (req.method !== 'POST') return reply(405, { error: 'Chỉ nhận POST' })
    const key = Deno.env.get('YOUTUBE_API_KEY')?.trim()
    const region = (Deno.env.get('YOUTUBE_REGION') ?? 'VN').trim().toUpperCase() || 'VN'
    const body = (await req.json().catch(() => ({}))) as { ids?: unknown; report?: { id?: unknown; youtubeId?: unknown } }
    if (!key) return reply(503, { configured: false, error: 'not_configured' })
    try {
      if (body.report) {
        const { id, youtubeId } = body.report
        if (typeof id !== 'string' || !UUID.test(id) || typeof youtubeId !== 'string' || !/^[\w-]{11}$/.test(youtubeId))
          return reply(400, { error: 'Yêu cầu không hợp lệ' })
        return await report(id, youtubeId, key, region)
      }
      const ids = Array.isArray(body.ids) ? [...new Set(body.ids.filter((i): i is string => typeof i === 'string' && UUID.test(i)))] : []
      if (!ids.length) return reply(200, { configured: true })
      return await lookup(ids.slice(0, MAX_IDS), key, region)
    } catch (e) {
      if (e instanceof KeyError) return reply(503, { configured: false, error: e.message })
      console.error('youtube-match:', e)
      return reply(500, { error: e instanceof Error ? e.message : String(e) })
    }
  })
