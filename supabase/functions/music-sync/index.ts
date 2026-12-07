/**
 * Edge Function "music-sync": keeps the music catalog up to date from free music APIs (iTunes Search /
 * lookup and the Apple Music charts, MusicBrainz). No API key is needed.
 *
 *   { "job": "tick" } with the x-sync-token header (pg_cron via music_tick(), see music-catalog.sql):
 *       claims the task most overdue (or pending imports), answers at once and does the work in the
 *       background within the time limit; then starts the next run if more is due.
 *   { "action": "search", "term": "...", "storefront": "vn" } from a signed-in admin (Studio):
 *       iTunes Search for artists, albums and songs, marked with what the catalog already has.
 *
 * SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase; nothing
 * else is needed. The service role key never leaves this function.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { supabaseCache, supabaseDb } from './db.ts'
import { appleAlbumFrom, appleArtistFrom, appleTrackFrom, Http, itunesSearch } from './providers.ts'
import { Sync, TASKS, type TaskId } from './sync.ts'

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/**
 * Work stops starting new API calls after this (each call needs ~22 s of room), leaving time to save
 * before the Edge Function's 150-second limit.
 */
const BUDGET_MS = 125_000

/** How soon a task with work left runs again: track lists at once, MusicBrainz gently (1 request a second). */
const RETRY_MINUTES: Record<TaskId, number> = { charts: 0, artists: 0, albums: 0, metadata: 10 }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'Chỉ nhận POST' })

  const url = Deno.env.get('SUPABASE_URL')!
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const body = (await req.json().catch(() => ({}))) as { job?: string; action?: string; term?: string; storefront?: string }

  // The schedule (and "run now" in Studio, which goes through music_tick()).
  const token = req.headers.get('x-sync-token')
  if (token) {
    const { data: ok } = await service.rpc('music_check_sync_token', { token })
    if (ok !== true) return reply(401, { error: 'Token không hợp lệ' })
    const { data, error } = await service.rpc('music_claim_task')
    if (error) return reply(500, { error: `Không nhận được việc: ${error.message}` })
    const claim = (data as { run_id: number; task: string }[] | null)?.[0]
    if (!claim) return reply(200, { idle: true })
    const work = runTask(service, claim.run_id, claim.task as TaskId | 'imports')
    if (typeof EdgeRuntime !== 'undefined') {
      EdgeRuntime.waitUntil(work)
      return reply(202, { runId: claim.run_id, task: claim.task })
    }
    await work
    return reply(200, { runId: claim.run_id, task: claim.task })
  }

  // A signed-in admin.
  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!jwt) return reply(401, { error: 'Cần đăng nhập' })
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false },
  })
  const { data: user } = await asUser.auth.getUser(jwt)
  const { data: admin } = await asUser.rpc('is_admin')
  if (!user.user || admin !== true) return reply(403, { error: 'Chỉ quản trị viên mới dùng được' })

  if (body.action === 'search') {
    const term = (body.term ?? '').trim().slice(0, 100)
    const sf = /^[a-z]{2}$/.test(body.storefront ?? '') ? body.storefront! : 'vn'
    if (term.length < 2) return reply(400, { error: 'Nhập ít nhất 2 ký tự' })
    try {
      return reply(200, await search(service, term, sf))
    } catch (e) {
      return reply(502, { error: `iTunes Search không trả lời: ${e instanceof Error ? e.message : String(e)}` })
    }
  }
  return reply(400, { error: 'Yêu cầu không hợp lệ' })
})

async function runTask(service: SupabaseClient, runId: number, task: TaskId | 'imports') {
  const http = new Http(supabaseCache(service), Date.now() + BUDGET_MS)
  const sync = new Sync(supabaseDb(service), http)
  let hasMore = false
  try {
    ;({ hasMore } = await sync.run(task))
  } catch (e) {
    sync.stats.errors.push({ job: task, message: e instanceof Error ? e.message : String(e) })
  }
  const s = sync.stats
  const did = s.artists + s.albums + s.tracks > 0 || s.log.length > 0
  const status = s.errors.length === 0 ? 'success' : did ? 'partial' : 'failed'
  await service
    .from('music_sync_runs')
    .update({
      status,
      finished_at: new Date().toISOString(),
      artists: s.artists,
      albums: s.albums,
      tracks: s.tracks,
      new_artists: s.newArtists,
      new_albums: s.newAlbums,
      new_tracks: s.newTracks,
      api_calls: http.stats.calls,
      cache_hits: http.stats.cacheHits,
      errors: s.errors,
      log: s.log,
    })
    .eq('id', runId)
  if (TASKS.includes(task as TaskId))
    await service.rpc('music_finish_task', {
      p_task: task,
      p_status: status,
      p_has_more: hasMore,
      p_retry_minutes: RETRY_MINUTES[task as TaskId],
    })
  await service.from('music_api_cache').delete().lt('expires_at', new Date().toISOString())
  // Whatever else is due (the rest of this task, imports, the next task) starts now rather than at the next tick.
  await service.rpc('music_tick')
}

/** iTunes Search for Studio: artists, albums and songs, each with the catalog id if it is already there. */
async function search(service: SupabaseClient, term: string, sf: string) {
  const http = new Http(supabaseCache(service), Date.now() + 60_000)
  const artists = (await itunesSearch(http, term, 'musicArtist', sf, 10)).map(appleArtistFrom).filter((x) => x !== null)
  const albums = (await itunesSearch(http, term, 'album', sf, 15)).map(appleAlbumFrom).filter((x) => x !== null)
  const songs = (await itunesSearch(http, term, 'song', sf, 20)).map(appleTrackFrom).filter((x) => x !== null)
  const known = async (kind: string, ids: string[]) => {
    if (!ids.length) return new Map<string, string>()
    const { data } = await service
      .from('music_external_ids')
      .select('external_id, entity_id')
      .eq('provider', 'apple')
      .eq('kind', kind)
      .in('external_id', ids)
    return new Map(((data ?? []) as { external_id: string; entity_id: string }[]).map((r) => [r.external_id, r.entity_id]))
  }
  const [ka, kal, kt] = await Promise.all([
    known(
      'artist',
      artists.map((a) => a.externalId),
    ),
    known(
      'album',
      albums.map((a) => a.externalId),
    ),
    known(
      'track',
      songs.map((t) => t.externalId),
    ),
  ])
  return {
    storefront: sf,
    artists: artists.map((a) => ({ ...a, entityId: ka.get(a.externalId) ?? null })),
    albums: albums.map((a) => ({ ...a, entityId: kal.get(a.externalId) ?? null })),
    songs: songs.map((t) => ({ ...t, entityId: kt.get(t.externalId) ?? null })),
  }
}
