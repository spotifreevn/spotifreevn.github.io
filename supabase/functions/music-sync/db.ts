/** The sync's database access, on Supabase (service role, so row-level security doesn't apply). */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Cache, MbArtist, MbMatch, MbReleaseGroup, ProviderId } from './providers.ts'
import { fold } from './providers.ts'
import type { AlbumRow, ChartRow, Db, EntryRow, ImportRequest, ProviderPatch, ReviewRow, Row, Settings, Studio, TaskId } from './sync.ts'

const CHUNK = 100
const chunks = <T>(list: T[], size = CHUNK) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size))

function check<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`)
  return res.data
}

const now = () => new Date().toISOString()

export function supabaseDb(db: SupabaseClient): Db {
  /** Rows whose column is in `values`, in chunks (URLs have a length limit). */
  async function inChunks<T>(
    what: string,
    values: string[],
    query: (part: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  ) {
    const out: T[] = []
    for (const part of chunks([...new Set(values)])) out.push(...(check(await query(part), what) as T[]))
    return out
  }

  return {
    async settings() {
      const data = check(
        await db.from('music_settings').select('storefronts, chart_size, musicbrainz_per_run').eq('id', 1).maybeSingle(),
        'settings',
      )
      return (data as Settings | null) ?? { storefronts: ['vn', 'us'], chart_size: 50, musicbrainz_per_run: 20 }
    },

    async mappings(provider, kind, externalIds) {
      const rows = await inChunks<{ external_id: string; entity_id: string }>('mappings', externalIds, (part) =>
        db.from('music_external_ids').select('external_id, entity_id').eq('provider', provider).eq('kind', kind).in('external_id', part),
      )
      return new Map(rows.map((r) => [r.external_id, r.entity_id]))
    },

    async externalIds(provider, kind, entityIds) {
      const rows = await inChunks<{ external_id: string; entity_id: string }>('external ids', entityIds, (part) =>
        db.from('music_external_ids').select('external_id, entity_id').eq('provider', provider).eq('kind', kind).in('entity_id', part),
      )
      return new Map(rows.map((r) => [r.entity_id, r.external_id]))
    },

    async saveMappings(rows) {
      for (const part of chunks(rows, 500))
        check(
          await db.from('music_external_ids').upsert(part, { onConflict: 'provider,kind,external_id', ignoreDuplicates: true }),
          'save mappings',
        )
    },

    async upsert(table, rows: Row[]) {
      for (const part of chunks(rows, 200)) check(await db.from(table).upsert(part, { onConflict: 'id' }), `save ${table}`)
    },

    async replaceChart(chart: ChartRow, entries: EntryRow[]) {
      check(await db.from('music_charts').upsert({ ...chart, updated_at: now() }, { onConflict: 'id' }), 'save chart')
      check(await db.from('music_chart_entries').delete().eq('chart_id', chart.id), 'clear chart')
      if (entries.length)
        check(await db.from('music_chart_entries').insert(entries.map((e) => ({ ...e, chart_id: chart.id }))), 'save chart entries')
    },

    async chartArtistIds(chartId, limit) {
      const rows = check(
        await db
          .from('music_chart_entries')
          .select('artist_id')
          .eq('chart_id', chartId)
          .not('artist_id', 'is', null)
          .order('position')
          .limit(limit),
        'chart artists',
      ) as { artist_id: string }[]
      return rows.map((r) => r.artist_id)
    },

    async requestTasks(ids: TaskId[]) {
      check(await db.from('music_sync_tasks').update({ next_run_at: now() }).in('id', ids).eq('enabled', true), 'request tasks')
    },

    async artistsDue(chartArtistIds, staleBefore, limit) {
      const cols = 'id, followed, storefront'
      type R = { id: string; followed: boolean; storefront: string | null }
      const due = `albums_synced_at.is.null,albums_synced_at.lt."${staleBefore}"`
      const followed = check(
        await db
          .from('music_artists')
          .select(cols)
          .eq('followed', true)
          .or(due)
          .order('albums_synced_at', { ascending: true, nullsFirst: true })
          .limit(limit),
        'followed artists',
      ) as R[]
      const charting = await inChunks<R>('chart artists due', chartArtistIds, (part) =>
        db.from('music_artists').select(cols).in('id', part).eq('followed', false).or(due),
      )
      return [...followed, ...charting].slice(0, limit)
    },

    async markArtistsSynced(ids) {
      for (const part of chunks(ids))
        check(await db.from('music_artists').update({ albums_synced_at: now() }).in('id', part), 'artists synced')
    },

    async followedArtistIds() {
      const rows = check(await db.from('music_artists').select('id').eq('followed', true).limit(1000), 'followed') as { id: string }[]
      return rows.map((r) => r.id)
    },

    async recentAlbums(artistIds, since, limit) {
      const rows = await inChunks<AlbumRow>('recent albums', artistIds, (part) =>
        db
          .from('music_albums')
          .select('id, title, artist_id, artist_name, release_date, external_url')
          .in('artist_id', part)
          .gte('release_date', since)
          .order('release_date', { ascending: false })
          .limit(limit),
      )
      return rows.sort((a, b) => (b.release_date ?? '').localeCompare(a.release_date ?? '')).slice(0, limit)
    },

    async albumsDue(limit) {
      return check(
        await db
          .from('music_albums')
          .select('id')
          .is('tracks_synced_at', null)
          .order('release_date', { ascending: false, nullsFirst: false })
          .limit(limit),
        'albums due',
      ) as { id: string }[]
    },

    async markAlbumsSynced(ids) {
      for (const part of chunks(ids))
        check(await db.from('music_albums').update({ tracks_synced_at: now() }).in('id', part), 'albums synced')
    },

    async artistsNeedingMusicbrainz(limit) {
      if (limit <= 0) return []
      return check(
        await db.from('music_artists').select('id, name').is('mb_checked_at', null).order('created_at').limit(limit),
        'artists to check',
      ) as { id: string; name: string }[]
    },

    async setArtistMusicbrainz(id, info: MbArtist | null) {
      const patch: Record<string, unknown> = { mb_checked_at: now() }
      if (info)
        Object.assign(patch, {
          mbid: info.mbid,
          country: info.country ?? null,
          artist_type: info.type ?? null,
          aliases: info.aliases,
          alias_keys: [...new Set(info.aliases.map(fold).filter(Boolean))],
        })
      check(await db.from('music_artists').update(patch).eq('id', id), 'artist musicbrainz')
    },

    async albumsNeedingMusicbrainz(limit) {
      if (limit <= 0) return []
      const rows = check(
        await db
          .from('music_albums')
          .select('id, title, artist_name, artist:music_artists(mbid)')
          .is('mb_checked_at', null)
          .order('created_at')
          .limit(limit),
        'albums to check',
      ) as unknown as { id: string; title: string; artist_name: string; artist: { mbid: string | null } | null }[]
      return rows.map((r) => ({ id: r.id, title: r.title, artist_name: r.artist_name, artist_mbid: r.artist?.mbid ?? null }))
    },

    async setAlbumMusicbrainz(id, info: MbReleaseGroup | null) {
      const patch: Record<string, unknown> = { mb_checked_at: now() }
      if (info) Object.assign(patch, { mbid: info.mbid, release_type: info.type ?? null })
      check(await db.from('music_albums').update(patch).eq('id', id), 'album musicbrainz')
    },

    async tracksNeedingMusicbrainz(limit) {
      if (limit <= 0) return []
      return check(
        await db
          .from('music_tracks')
          .select('id, title, artist_name, duration_ms')
          .is('mb_checked_at', null)
          .order('created_at')
          .limit(limit),
        'tracks to check',
      ) as { id: string; title: string; artist_name: string; duration_ms: number | null }[]
    },

    async setMusicbrainz(id, match: MbMatch | null) {
      const checked = { mb_checked_at: now() }
      if (!match) {
        check(await db.from('music_tracks').update(checked).eq('id', id), 'musicbrainz')
        return { conflictWith: null }
      }
      if (match.isrc) {
        const other = check(
          await db.from('music_tracks').select('id').eq('isrc', match.isrc).neq('id', id).limit(1).maybeSingle(),
          'isrc',
        ) as { id: string } | null
        if (other) {
          // The same recording is already in the catalog: keep both, flag it, don't merge.
          check(
            await db
              .from('music_tracks')
              .update({ ...checked, mbid: match.mbid })
              .eq('id', id),
            'musicbrainz',
          )
          return { conflictWith: other.id }
        }
      }
      check(
        await db
          .from('music_tracks')
          .update({ ...checked, mbid: match.mbid, isrc: match.isrc ?? null })
          .eq('id', id),
        'musicbrainz',
      )
      return { conflictWith: null }
    },

    async studio(): Promise<Studio> {
      const [artists, albums, songs, credits] = await Promise.all([
        db.from('artists').select('id, name'),
        db.from('albums').select('id, title, artist_id'),
        db.from('songs').select('id, title, duration'),
        db.from('song_artists').select('song_id, artist_id, position').order('position'),
      ])
      const byId = new Map<string, string[]>()
      for (const c of check(credits, 'studio credits') as { song_id: string; artist_id: string }[])
        byId.set(c.song_id, [...(byId.get(c.song_id) ?? []), c.artist_id])
      return {
        artists: check(artists, 'studio artists') as Studio['artists'],
        albums: check(albums, 'studio albums') as Studio['albums'],
        songs: (check(songs, 'studio songs') as { id: string; title: string; duration: number | null }[]).map((s) => ({
          ...s,
          artist_ids: byId.get(s.id) ?? [],
        })),
      }
    },

    async catalogArtistsByKeys(keys) {
      if (!keys.length) return []
      type R = { id: string; name: string; search: string; alias_keys: string[]; local_artist_id: string | null }
      const cols = 'id, name, search, alias_keys, local_artist_id'
      const byName = await inChunks<R>('catalog artists', keys, (part) => db.from('music_artists').select(cols).in('search', part))
      const byAlias = await inChunks<R>('catalog artists (aliases)', keys, (part) =>
        db.from('music_artists').select(cols).overlaps('alias_keys', part),
      )
      return [...new Map([...byName, ...byAlias].map((r) => [r.id, r])).values()]
    },

    async catalogAlbumsOf(artistIds) {
      return inChunks<{ id: string; title: string; artist_id: string; local_album_id: string | null }>(
        'catalog albums',
        artistIds,
        (part) => db.from('music_albums').select('id, title, artist_id, local_album_id').in('artist_id', part),
      )
    },

    async tracksByMatchKeys(keys) {
      return inChunks('match tracks', keys, (part) =>
        db.from('music_tracks').select('id, title, artist_id, duration_ms, match_key, local_song_id').in('match_key', part),
      )
    },

    async link(table, id, localId) {
      const column = table === 'music_artists' ? 'local_artist_id' : table === 'music_albums' ? 'local_album_id' : 'local_song_id'
      check(
        await db
          .from(table)
          .update({ [column]: localId })
          .eq('id', id),
        'link to Studio',
      )
    },

    async review(row: ReviewRow) {
      check(await db.from('music_review').upsert(row, { onConflict: 'kind,entity_id,reason', ignoreDuplicates: true }), 'review')
    },

    async pendingImports(limit) {
      return check(
        await db
          .from('music_import_requests')
          .select('id, kind, external_id, storefront, name')
          .eq('status', 'pending')
          .order('id')
          .limit(limit),
        'imports',
      ) as ImportRequest[]
    },

    async finishImport(id, status, entityId, error) {
      check(
        await db.from('music_import_requests').update({ status, entity_id: entityId, error, done_at: now() }).eq('id', id),
        'finish import',
      )
    },

    async provider(id: ProviderId, patch: ProviderPatch) {
      const at = now()
      check(
        await db
          .from('music_providers')
          .update({
            status: patch.status,
            last_sync_at: at,
            ...(patch.error !== undefined ? { last_error: patch.error } : {}),
            ...(patch.success ? { last_success_at: at } : {}),
          })
          .eq('id', id),
        'provider status',
      )
    },
  }
}

/** Provider responses in music_api_cache (server only). A failing cache never fails the sync. */
export function supabaseCache(db: SupabaseClient): Cache {
  return {
    async get(key) {
      const { data } = await db.from('music_api_cache').select('body').eq('key', key).gt('expires_at', now()).maybeSingle()
      return data ? (data as { body: unknown }).body : undefined
    },
    async set(key, body, ttlSeconds) {
      await db.from('music_api_cache').upsert({
        key,
        body,
        fetched_at: now(),
        expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
      })
    },
  }
}
