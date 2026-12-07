// Runs the music catalog sync against the real APIs (iTunes, Apple charts, MusicBrainz) with an
// in-memory database, task by task with the same time budget as the Edge Function, twice, to check
// that nothing is duplicated. Studio's data is read (read only) from Supabase with the public key in
// .env, so linking to it is tested on the real thing. Nothing is written to Supabase.
//
//   node scripts/music-sync-check.ts [storefronts=vn] [chartSize=25] [import term] [out.json]
import { readFile, writeFile } from 'node:fs/promises'
import { fold, Http, itunesSearch, appleArtistFrom, versionOf, type Cache } from '../supabase/functions/music-sync/providers.ts'
import {
  Sync,
  type ChartRow,
  type Db,
  type EntryRow,
  type ImportRequest,
  type ReviewRow,
  type Row,
  type Studio,
  type TaskId,
} from '../supabase/functions/music-sync/sync.ts'

const [storefronts = 'vn', size = '25', importTerm = '', out] = process.argv.slice(2)
const BUDGET_MS = 125_000

// ---------- Studio, read only ----------
const env = Object.fromEntries(
  (await readFile('.env', 'utf8').catch(() => ''))
    .split('\n')
    .map((l) => l.trim().match(/^([A-Z_]+)=(.*)$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => [m[1], m[2]]),
)
async function readStudio(): Promise<Studio> {
  const base = env.VITE_SUPABASE_URL
  const key = env.VITE_SUPABASE_ANON_KEY
  if (!base || !key) return { artists: [], albums: [], songs: [] }
  const get = async (q: string) => (await fetch(`${base}/rest/v1/${q}`, { headers: { apikey: key } })).json()
  const [artists, albums, songs, credits] = await Promise.all([
    get('artists?select=id,name'),
    get('albums?select=id,title,artist_id'),
    get('songs?select=id,title,duration'),
    get('song_artists?select=song_id,artist_id,position&order=position'),
  ])
  const by = new Map<string, string[]>()
  for (const c of credits as { song_id: string; artist_id: string }[]) by.set(c.song_id, [...(by.get(c.song_id) ?? []), c.artist_id])
  return {
    artists,
    albums,
    songs: (songs as { id: string; title: string; duration: number | null }[]).map((s) => ({ ...s, artist_ids: by.get(s.id) ?? [] })),
  }
}
const studio = await readStudio()

// ---------- memory database ----------
type Tables = Record<'music_artists' | 'music_albums' | 'music_tracks', Map<string, Row>>
const tables: Tables = { music_artists: new Map(), music_albums: new Map(), music_tracks: new Map() }
const mappings = new Map<string, string>() // provider|kind|external → entity
const charts = new Map<string, { chart: ChartRow; entries: EntryRow[] }>()
const reviews = new Map<string, ReviewRow>()
const imports: (ImportRequest & { status: string; entity_id?: string | null; error?: string | null })[] = []
const due = new Set<TaskId>()
const providers: Record<string, unknown> = {}
const nowIso = () => new Date().toISOString()
const rows = (t: keyof Tables) => [...tables[t].values()]

const memoryDb: Db = {
  async settings() {
    return { storefronts: storefronts.split(','), chart_size: Number(size), musicbrainz_per_run: 10 }
  },
  async mappings(provider, kind, ids) {
    const m = new Map<string, string>()
    for (const id of ids) {
      const e = mappings.get(`${provider}|${kind}|${id}`)
      if (e) m.set(id, e)
    }
    return m
  },
  async externalIds(provider, kind, entityIds) {
    const want = new Set(entityIds)
    const m = new Map<string, string>()
    for (const [k, v] of mappings) {
      const [p, kd, ext] = k.split('|')
      if (p === provider && kd === kind && want.has(v)) m.set(v, ext)
    }
    return m
  },
  async saveMappings(list) {
    for (const r of list) {
      const key = `${r.provider}|${r.kind}|${r.external_id}`
      if (!mappings.has(key)) mappings.set(key, r.entity_id)
    }
  },
  async upsert(table, list) {
    for (const r of list) {
      const old = tables[table].get(String(r.id))
      tables[table].set(String(r.id), { created_at: nowIso(), ...old, ...r })
    }
  },
  async replaceChart(chart, entries) {
    charts.set(chart.id, { chart, entries })
  },
  async chartArtistIds(id, limit) {
    return (charts.get(id)?.entries ?? [])
      .map((e) => e.artist_id)
      .filter((x): x is string => !!x)
      .slice(0, limit)
  },
  async requestTasks(ids) {
    for (const id of ids) due.add(id)
  },
  async artistsDue(chartIds, staleBefore, limit) {
    const stale = (a: Row) => !a.albums_synced_at || String(a.albums_synced_at) < staleBefore
    const followed = rows('music_artists').filter((a) => a.followed && stale(a))
    const charting = chartIds.map((id) => tables.music_artists.get(id)).filter((a): a is Row => !!a && !a.followed && stale(a))
    return [...followed, ...charting]
      .slice(0, limit)
      .map((a) => ({ id: String(a.id), followed: !!a.followed, storefront: (a.storefront as string) ?? null }))
  },
  async markArtistsSynced(ids) {
    for (const id of ids) tables.music_artists.get(id)!.albums_synced_at = nowIso()
  },
  async followedArtistIds() {
    return rows('music_artists')
      .filter((a) => a.followed)
      .map((a) => String(a.id))
  },
  async recentAlbums(ids, since, limit) {
    const want = new Set(ids)
    return rows('music_albums')
      .filter((a) => want.has(String(a.artist_id)) && String(a.release_date ?? '') >= since)
      .sort((a, b) => String(b.release_date).localeCompare(String(a.release_date)))
      .slice(0, limit)
      .map((a) => ({
        id: String(a.id),
        title: String(a.title),
        artist_id: (a.artist_id as string) ?? null,
        artist_name: String(a.artist_name),
        release_date: (a.release_date as string) ?? null,
        external_url: (a.external_url as string) ?? null,
      }))
  },
  async albumsDue(limit) {
    return rows('music_albums')
      .filter((a) => !a.tracks_synced_at)
      .sort((a, b) => String(b.release_date ?? '').localeCompare(String(a.release_date ?? '')))
      .slice(0, limit)
      .map((a) => ({ id: String(a.id) }))
  },
  async markAlbumsSynced(ids) {
    for (const id of ids) tables.music_albums.get(id)!.tracks_synced_at = nowIso()
  },
  async artistsNeedingMusicbrainz(limit) {
    return rows('music_artists')
      .filter((a) => !a.mb_checked_at)
      .slice(0, limit)
      .map((a) => ({ id: String(a.id), name: String(a.name) }))
  },
  async setArtistMusicbrainz(id, info) {
    const a = tables.music_artists.get(id)!
    a.mb_checked_at = nowIso()
    if (info)
      Object.assign(a, {
        mbid: info.mbid,
        country: info.country ?? null,
        artist_type: info.type ?? null,
        aliases: info.aliases,
        alias_keys: info.aliases.map(fold),
      })
  },
  async albumsNeedingMusicbrainz(limit) {
    return rows('music_albums')
      .filter((a) => !a.mb_checked_at)
      .slice(0, limit)
      .map((a) => ({
        id: String(a.id),
        title: String(a.title),
        artist_name: String(a.artist_name),
        artist_mbid: (tables.music_artists.get(String(a.artist_id))?.mbid as string) ?? null,
      }))
  },
  async setAlbumMusicbrainz(id, info) {
    const a = tables.music_albums.get(id)!
    a.mb_checked_at = nowIso()
    if (info) Object.assign(a, { mbid: info.mbid, release_type: info.type ?? null })
  },
  async tracksNeedingMusicbrainz(limit) {
    return rows('music_tracks')
      .filter((t) => !t.mb_checked_at)
      .slice(0, limit)
      .map((t) => ({
        id: String(t.id),
        title: String(t.title),
        artist_name: String(t.artist_name),
        duration_ms: (t.duration_ms as number) ?? null,
      }))
  },
  async setMusicbrainz(id, match) {
    const t = tables.music_tracks.get(id)!
    t.mb_checked_at = nowIso()
    if (!match) return { conflictWith: null }
    t.mbid = match.mbid
    if (match.isrc) {
      const other = rows('music_tracks').find((x) => x.isrc === match.isrc && x.id !== id)
      if (other) return { conflictWith: String(other.id) }
      t.isrc = match.isrc
    }
    return { conflictWith: null }
  },
  async studio() {
    return studio
  },
  async catalogArtistsByKeys(keys) {
    const want = new Set(keys)
    return rows('music_artists')
      .filter((a) => want.has(String(a.search)) || ((a.alias_keys as string[]) ?? []).some((k) => want.has(k)))
      .map((a) => ({
        id: String(a.id),
        name: String(a.name),
        search: String(a.search),
        alias_keys: (a.alias_keys as string[]) ?? [],
        local_artist_id: (a.local_artist_id as string) ?? null,
      }))
  },
  async catalogAlbumsOf(ids) {
    const want = new Set(ids)
    return rows('music_albums')
      .filter((a) => want.has(String(a.artist_id)))
      .map((a) => ({
        id: String(a.id),
        title: String(a.title),
        artist_id: String(a.artist_id),
        local_album_id: (a.local_album_id as string) ?? null,
      }))
  },
  async tracksByMatchKeys(keys) {
    const want = new Set(keys)
    return rows('music_tracks')
      .filter((t) => want.has(String(t.match_key)))
      .map((t) => ({
        id: String(t.id),
        title: String(t.title),
        artist_id: (t.artist_id as string) ?? null,
        duration_ms: (t.duration_ms as number) ?? null,
        match_key: String(t.match_key),
        local_song_id: (t.local_song_id as string) ?? null,
      }))
  },
  async link(table, id, localId) {
    const col = table === 'music_artists' ? 'local_artist_id' : table === 'music_albums' ? 'local_album_id' : 'local_song_id'
    tables[table].get(id)![col] = localId
  },
  async review(r) {
    const k = `${r.kind}|${r.entity_id}|${r.reason}`
    if (!reviews.has(k)) reviews.set(k, r)
  },
  async pendingImports(limit) {
    return imports.filter((r) => r.status === 'pending').slice(0, limit)
  },
  async finishImport(id, status, entityId, error) {
    Object.assign(
      imports.find((r) => r.id === id)!,
      { status, entity_id: entityId, error },
    )
  },
  async provider(id, patch) {
    providers[id] = patch
  },
}

// A cache in memory, shared by every run: the second pass should hardly call the APIs.
const store = new Map<string, unknown>()
const cache: Cache = {
  async get(k) {
    return store.get(k)
  },
  async set(k, v) {
    store.set(k, v)
  },
}
const counts = () => ({
  artists: tables.music_artists.size,
  albums: tables.music_albums.size,
  tracks: tables.music_tracks.size,
  mappings: mappings.size,
})

let calls = 0
/** One run of a task, as the Edge Function does it: a budget, then "has more?". */
async function runOnce(task: TaskId | 'imports') {
  const http = new Http(cache, Date.now() + BUDGET_MS)
  const sync = new Sync(memoryDb, http)
  const t0 = Date.now()
  const { hasMore } = await sync.run(task)
  calls += http.stats.calls
  const s = sync.stats
  console.log(
    `  [${task}] ${((Date.now() - t0) / 1000).toFixed(0)} s, ${http.stats.calls} lần gọi API, ${http.stats.cacheHits} từ cache` +
      ` • mới: ${s.newArtists} nghệ sĩ, ${s.newAlbums} album, ${s.newTracks} bài${hasMore ? ' • còn việc' : ''}`,
  )
  for (const l of s.log) console.log('     ' + l)
  for (const e of s.errors) console.log('     LỖI ' + e.job + ': ' + e.message)
  if (Date.now() - t0 > 150_000) console.log('     SAI: lượt chạy vượt 150 giây')
  return hasMore
}
/** A task until it has nothing left (the function chains runs the same way). */
async function task(id: TaskId, maxRuns = 6) {
  for (let i = 0; i < maxRuns; i++) if (!(await runOnce(id))) return
  console.log(`     (dừng sau ${maxRuns} lượt)`)
}

async function pass(label: string) {
  console.log(`\n== ${label}`)
  await task('charts')
  await task('albums')
  await task('artists')
  await task('albums')
  await task('metadata', 1)
  console.log('  bảng:', counts())
}

await pass('Lần 1')
if (importTerm) {
  const http = new Http(cache)
  const found = (await itunesSearch(http, importTerm, 'musicArtist', storefronts.split(',')[0], 5)).map(appleArtistFrom).filter((a) => a)
  console.log(`\n== Tìm "${importTerm}" trên iTunes: ${found.map((a) => `${a!.name} (${a!.externalId})`).join(', ') || 'không có'}`)
  if (found[0]) {
    imports.push({
      id: 1,
      kind: 'artist',
      external_id: found[0].externalId,
      storefront: storefronts.split(',')[0],
      name: found[0].name,
      status: 'pending',
    })
    await runOnce('imports')
    await task('artists')
    await task('albums')
    const a = tables.music_artists.get(String(imports[0].entity_id))
    const albums = rows('music_albums').filter((x) => x.artist_id === a?.id)
    const tracks = rows('music_tracks').filter((x) => x.artist_id === a?.id)
    console.log(`  ${a?.name}: theo dõi=${a?.followed}, ${albums.length} album/đĩa đơn, ${tracks.length} bài`)
  }
}
const first = counts()
await pass('Lần 2 (không được tạo thêm gì)')
const second = counts()
const same = JSON.stringify(first) === JSON.stringify(second)
console.log(
  same ? '\nOK: không có bản ghi trùng sau lần chạy thứ hai' : `\nSAI: lần chạy thứ hai đã thêm bản ghi ${JSON.stringify(second)}`,
)

// Duplicates by provider id would show as two rows with the same Apple URL.
const dupes = (t: keyof Tables) => {
  const seen = new Map<string, number>()
  for (const r of rows(t)) if (r.external_url) seen.set(String(r.external_url), (seen.get(String(r.external_url)) ?? 0) + 1)
  return [...seen.values()].filter((n) => n > 1).length
}
console.log(`Trùng theo liên kết Apple: nghệ sĩ ${dupes('music_artists')}, album ${dupes('music_albums')}, bài ${dupes('music_tracks')}`)

const versions: Record<string, number> = {}
for (const t of rows('music_tracks')) versions[String(t.version)] = (versions[String(t.version)] ?? 0) + 1
console.log('Phiên bản:', versions)
for (const v of ['remix', 'live', 'acoustic', 'instrumental', 'remastered', 'other'])
  for (const t of rows('music_tracks')
    .filter((x) => x.version === v)
    .slice(0, 2))
    console.log(`  ${v}: ${t.title}`)
console.log(
  `Studio (${studio.artists.length} nghệ sĩ, ${studio.albums.length} album, ${studio.songs.length} bài, chỉ đọc): liên kết ` +
    `${rows('music_artists').filter((a) => a.local_artist_id).length} nghệ sĩ, ${rows('music_albums').filter((a) => a.local_album_id).length} album, ` +
    `${rows('music_tracks').filter((t) => t.local_song_id).length} bài; ${reviews.size} mục cần xác minh`,
)
for (const r of [...reviews.values()].slice(0, 6)) console.log(`  ? ${r.reason}: ${r.title} — ${r.detail}`)
console.log(
  `MusicBrainz: ${rows('music_artists').filter((a) => a.mbid).length} nghệ sĩ, ${rows('music_albums').filter((a) => a.mbid).length} album, ` +
    `${rows('music_tracks').filter((t) => t.mbid).length} bài khớp; ${rows('music_tracks').filter((t) => t.isrc).length} có ISRC`,
)
console.log(`Tổng: ${calls} lần gọi API. Trạng thái nguồn:`, providers)
console.log(
  `Thử nhận biết phiên bản: ${['Lạc Trôi (Triple D Remix)', 'Hãy Trao Cho Anh - Live', 'Live Your Life', 'Em Của Ngày Hôm Qua (feat. Beat Boy)', 'Bài Này Chill Phết (Acoustic Version)', 'Nàng Thơ - Remastered 2023'].map((t) => `${t} → ${versionOf(t)}`).join('; ')}`,
)

if (out) {
  await writeFile(
    out,
    JSON.stringify({
      music_artists: rows('music_artists'),
      music_albums: rows('music_albums'),
      music_tracks: rows('music_tracks'),
      music_charts: [...charts.values()].map((c) => ({ ...c.chart, updated_at: nowIso() })),
      music_chart_entries: [...charts.values()].flatMap((c) => c.entries.map((e) => ({ ...e, chart_id: c.chart.id }))),
      music_review: [...reviews.values()].map((r, i) => ({ id: i + 1, status: 'open', created_at: nowIso(), ...r })),
    }),
  )
  console.log('Đã ghi', out)
}
process.exit(same ? 0 : 1)
