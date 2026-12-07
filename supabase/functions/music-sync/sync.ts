/**
 * The catalog sync, in four tasks that each run on their own schedule:
 *   charts    Apple Music's most-played songs and albums per storefront, with song, album and artist details
 *   artists   the releases of followed artists (everything) and of charting artists (the latest)
 *   albums    the track list of every album that doesn't have one yet
 *   metadata  MusicBrainz ids, country, aliases, release types and ISRCs; links to Studio's own data
 * plus imports an admin asked for (an artist, album or song found with iTunes Search).
 *
 * Every row is keyed by its provider id (music_external_ids), so running again updates what is there
 * instead of adding duplicates. A run has a time budget (Http's deadline): a task stops cleanly when
 * it is used up and says it has more to do; the next run carries on where it stopped.
 */
import {
  appleAlbumFrom,
  appleArtistFrom,
  appleArtistOf,
  appleChart,
  appleTrackFrom,
  fold,
  Http,
  itunesLookup,
  matchKey,
  musicbrainzArtist,
  musicbrainzRecording,
  musicbrainzReleaseGroup,
  OutOfTime,
  versionOf,
  type ItunesResult,
  type MbArtist,
  type MbMatch,
  type MbReleaseGroup,
  type NAlbum,
  type NArtist,
  type NTrack,
  type ProviderId,
} from './providers.ts'

export type TaskId = 'charts' | 'artists' | 'albums' | 'metadata'
export const TASKS: TaskId[] = ['charts', 'artists', 'albums', 'metadata']

type Kind = 'artist' | 'album' | 'track'
type Table = 'music_artists' | 'music_albums' | 'music_tracks'
export type Row = Record<string, string | number | boolean | string[] | null>

export interface Settings {
  storefronts: string[]
  chart_size: number
  musicbrainz_per_run: number
}
export interface ChartRow {
  id: string
  provider: string
  storefront: string
  kind: 'songs' | 'albums' | 'artists'
  title: string
  source_url: string | null
}
export interface EntryRow {
  position: number
  track_id: string | null
  album_id: string | null
  artist_id: string | null
  name: string
  artist_name: string | null
  external_url: string | null
}
export interface RunStats {
  artists: number
  albums: number
  tracks: number
  newArtists: number
  newAlbums: number
  newTracks: number
  errors: { job: string; message: string }[]
  log: string[]
}
export interface ProviderPatch {
  status: 'ok' | 'error' | 'idle'
  error?: string | null
  success?: boolean
}
export interface ImportRequest {
  id: number
  kind: 'artist' | 'album' | 'track'
  external_id: string
  storefront: string
  name: string | null
}
export interface ReviewRow {
  kind: Kind
  entity_id: string
  reason: 'local_artist' | 'local_album' | 'local_song' | 'isrc'
  title: string
  detail: string
  candidates: { id: string; name: string }[]
}
export interface Studio {
  artists: { id: string; name: string }[]
  albums: { id: string; title: string; artist_id: string }[]
  /** Songs with their artists in credit order; duration in seconds. */
  songs: { id: string; title: string; duration: number | null; artist_ids: string[] }[]
}
export interface AlbumRow {
  id: string
  title: string
  artist_id: string | null
  artist_name: string
  release_date: string | null
  external_url: string | null
}

/** Everything the sync needs from the database (Supabase in the function, memory in the local check). */
export interface Db {
  settings(): Promise<Settings>
  /** provider id → catalog id, for the ids given. */
  mappings(provider: string, kind: Kind, externalIds: string[]): Promise<Map<string, string>>
  /** catalog id → provider id. */
  externalIds(provider: string, kind: Kind, entityIds: string[]): Promise<Map<string, string>>
  saveMappings(rows: { provider: string; kind: Kind; external_id: string; entity_id: string; url: string | null }[]): Promise<void>
  upsert(table: Table, rows: Row[]): Promise<void>
  replaceChart(chart: ChartRow, entries: EntryRow[]): Promise<void>
  chartArtistIds(chartId: string, limit: number): Promise<string[]>
  /** Asks for tasks to run as soon as possible (after an import, new albums to list…). */
  requestTasks(ids: TaskId[]): Promise<void>

  /** Followed artists not synced since `staleBefore` (never synced first), then the chart artists given. */
  artistsDue(
    chartArtistIds: string[],
    staleBefore: string,
    limit: number,
  ): Promise<{ id: string; followed: boolean; storefront: string | null }[]>
  markArtistsSynced(ids: string[]): Promise<void>
  followedArtistIds(): Promise<string[]>
  recentAlbums(artistIds: string[], since: string, limit: number): Promise<AlbumRow[]>

  /** Albums without a track list yet, newest first. */
  albumsDue(limit: number): Promise<{ id: string }[]>
  markAlbumsSynced(ids: string[]): Promise<void>

  artistsNeedingMusicbrainz(limit: number): Promise<{ id: string; name: string }[]>
  setArtistMusicbrainz(id: string, info: MbArtist | null): Promise<void>
  albumsNeedingMusicbrainz(limit: number): Promise<{ id: string; title: string; artist_name: string; artist_mbid: string | null }[]>
  setAlbumMusicbrainz(id: string, info: MbReleaseGroup | null): Promise<void>
  tracksNeedingMusicbrainz(limit: number): Promise<{ id: string; title: string; artist_name: string; duration_ms: number | null }[]>
  /** The id of the track that already has this ISRC, if another one does (same recording, another release). */
  setMusicbrainz(id: string, match: MbMatch | null): Promise<{ conflictWith: string | null }>

  studio(): Promise<Studio>
  catalogArtistsByKeys(
    keys: string[],
  ): Promise<{ id: string; name: string; search: string; alias_keys: string[]; local_artist_id: string | null }[]>
  catalogAlbumsOf(artistIds: string[]): Promise<{ id: string; title: string; artist_id: string; local_album_id: string | null }[]>
  tracksByMatchKeys(
    keys: string[],
  ): Promise<
    { id: string; title: string; artist_id: string | null; duration_ms: number | null; match_key: string; local_song_id: string | null }[]
  >
  link(table: Table, id: string, localId: string): Promise<void>
  /** Adds to "Cần xác minh" unless the same item is already there (open, linked or dismissed). */
  review(row: ReviewRow): Promise<void>

  pendingImports(limit: number): Promise<ImportRequest[]>
  finishImport(id: number, status: 'done' | 'failed', entityId: string | null, error: string | null): Promise<void>

  provider(id: ProviderId, patch: ProviderPatch): Promise<void>
}

const now = () => new Date().toISOString()
const uuid = () => crypto.randomUUID()
const nonNull = <T>(x: T | null | undefined): x is T => x !== null && x !== undefined
const uniqueBy = <T>(list: T[], key: (x: T) => string) => [...new Map(list.map((x) => [key(x), x])).values()]
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Countries Spotifree shows, in Vietnamese. Others fall back to their code. */
export const STOREFRONT_NAMES: Record<string, string> = {
  vn: 'Việt Nam',
  us: 'Mỹ',
  gb: 'Anh',
  kr: 'Hàn Quốc',
  jp: 'Nhật Bản',
  th: 'Thái Lan',
  sg: 'Singapore',
  ph: 'Philippines',
}
const placeOf = (sf: string) => STOREFRONT_NAMES[sf] ?? sf.toUpperCase()

export class Sync {
  stats: RunStats = { artists: 0, albums: 0, tracks: 0, newArtists: 0, newAlbums: 0, newTracks: 0, errors: [], log: [] }
  http: Http
  private db: Db

  constructor(db: Db, http: Http) {
    this.db = db
    this.http = http
  }

  log(line: string) {
    this.stats.log.push(line)
  }
  private fail(job: string, e: unknown) {
    this.stats.errors.push({ job, message: message(e) })
  }

  /**
   * Imports first (an admin is waiting for them), then the task. Returns whether the task has work
   * left for the next run.
   */
  async run(task: TaskId | 'imports'): Promise<{ hasMore: boolean }> {
    const settings = await this.db.settings()
    await this.imports()
    let hasMore = false
    try {
      if (task === 'charts') hasMore = await this.charts(settings)
      else if (task === 'artists') hasMore = await this.artists(settings)
      else if (task === 'albums') hasMore = await this.albums(settings)
      else if (task === 'metadata') hasMore = await this.metadata(settings)
    } catch (e) {
      if (e instanceof OutOfTime) hasMore = true
      else this.fail(task, e)
    }
    // Cheap (database only) and what makes new rows point at Studio's: after every task.
    if (task !== 'metadata' && this.http.hasTime(8000)) {
      try {
        await this.linkStudio()
      } catch (e) {
        this.fail('studio', e)
      }
    }
    if (hasMore) this.log('Còn việc chưa xong: lượt sau làm tiếp.')
    return { hasMore }
  }

  // ---------- saving (dedupe by provider id) ----------

  private async ids(kind: Kind, list: { externalId: string; url?: string }[]) {
    const known = await this.db.mappings(
      'apple',
      kind,
      list.map((x) => x.externalId),
    )
    const fresh: { provider: string; kind: Kind; external_id: string; entity_id: string; url: string | null }[] = []
    for (const x of list) {
      if (known.has(x.externalId)) continue
      const id = uuid()
      known.set(x.externalId, id)
      fresh.push({ provider: 'apple', kind, external_id: x.externalId, entity_id: id, url: x.url ?? null })
    }
    return { known, fresh }
  }

  /**
   * Artists by Apple id. `partial`: only a name is known (an album or song credits them); existing
   * artists are then left as they are rather than losing their genre. `followed`: an admin imported
   * them, so all their releases are (re)fetched.
   */
  async saveArtists(list: NArtist[], opts: { partial?: boolean; followed?: boolean; storefront?: string } = {}) {
    const artists = uniqueBy(
      list.filter((a) => a.name),
      (a) => a.externalId,
    )
    if (!artists.length) return new Map<string, string>()
    const { known, fresh } = await this.ids('artist', artists)
    const isFresh = new Set(fresh.map((f) => f.external_id))
    const rows = artists
      .filter((a) => !opts.partial || isFresh.has(a.externalId))
      .map((a) => {
        const row: Row = {
          id: known.get(a.externalId)!,
          name: a.name,
          external_url: a.url ?? null,
          search: fold(a.name),
          updated_at: now(),
        }
        if (!opts.partial) row.genre = a.genre ?? null
        if (opts.followed) {
          row.followed = true
          row.albums_synced_at = null
        }
        if (opts.storefront) row.storefront = opts.storefront
        return row
      })
    if (rows.length) await this.db.upsert('music_artists', rows)
    // Mappings after the rows: a failed upsert must not leave ids pointing at nothing.
    await this.db.saveMappings(fresh)
    this.stats.artists += rows.length
    this.stats.newArtists += fresh.length
    return known
  }

  /** Catalog ids for provider artist ids, including artists saved in earlier runs. */
  private async artistIds(extIds: (string | undefined)[], known: Map<string, string>) {
    const missing = [...new Set(extIds.filter(nonNull))].filter((x) => !known.has(x))
    if (missing.length) for (const [k, v] of await this.db.mappings('apple', 'artist', missing)) known.set(k, v)
    return known
  }

  async saveAlbums(list: NAlbum[], artists: Map<string, string>) {
    const albums = uniqueBy(
      list.filter((a) => a.title),
      (a) => a.externalId,
    )
    if (!albums.length) return new Map<string, string>()
    await this.artistIds(
      albums.map((a) => a.artistExternalId),
      artists,
    )
    const { known, fresh } = await this.ids('album', albums)
    await this.db.upsert(
      'music_albums',
      albums.map((a) => ({
        id: known.get(a.externalId)!,
        title: a.title,
        artist_id: (a.artistExternalId && artists.get(a.artistExternalId)) || null,
        artist_name: a.artistName,
        kind: a.kind,
        release_date: a.releaseDate ?? null,
        artwork_url: a.artworkUrl ?? null,
        track_count: a.trackCount ?? null,
        genre: a.genre ?? null,
        copyright: a.copyright ?? null,
        external_url: a.url ?? null,
        search: fold(`${a.title} ${a.artistName}`),
        updated_at: now(),
      })),
    )
    await this.db.saveMappings(fresh)
    this.stats.albums += albums.length
    this.stats.newAlbums += fresh.length
    return known
  }

  async saveTracks(list: NTrack[], artists: Map<string, string>, albums: Map<string, string>) {
    const tracks = uniqueBy(
      list.filter((t) => t.title),
      (t) => t.externalId,
    )
    if (!tracks.length) return new Map<string, string>()
    await this.artistIds(
      tracks.map((t) => t.artistExternalId),
      artists,
    )
    const missingAlbums = [...new Set(tracks.map((t) => t.albumExternalId).filter(nonNull))].filter((x) => !albums.has(x))
    if (missingAlbums.length) for (const [k, v] of await this.db.mappings('apple', 'album', missingAlbums)) albums.set(k, v)
    const { known, fresh } = await this.ids('track', tracks)
    await this.db.upsert(
      'music_tracks',
      tracks.map((t) => ({
        id: known.get(t.externalId)!,
        title: t.title,
        artist_id: (t.artistExternalId && artists.get(t.artistExternalId)) || null,
        artist_name: t.artistName,
        album_id: (t.albumExternalId && albums.get(t.albumExternalId)) || null,
        album_title: t.albumTitle ?? null,
        track_number: t.trackNumber ?? null,
        disc_number: t.discNumber ?? null,
        duration_ms: t.durationMs ?? null,
        release_date: t.releaseDate ?? null,
        genre: t.genre ?? null,
        explicit: t.explicit,
        artwork_url: t.artworkUrl ?? null,
        preview_url: t.previewUrl ?? null,
        preview_source: t.previewUrl ? 'apple' : null,
        external_url: t.url ?? null,
        // A provider sample is all Spotifree may play of these; never 'stream'.
        availability: t.previewUrl ? 'preview' : 'metadata',
        version: versionOf(t.title),
        search: fold(`${t.title} ${t.artistName}`),
        match_key: matchKey(t.title, t.artistName),
        updated_at: now(),
      })),
    )
    await this.db.saveMappings(fresh)
    this.stats.tracks += tracks.length
    this.stats.newTracks += fresh.length
    return known
  }

  /** Albums with their track lists, from an iTunes lookup with entity=song: albums, songs, and who made them. */
  private async saveAlbumResults(results: ItunesResult[]) {
    const albums = results.map(appleAlbumFrom).filter(nonNull)
    const tracks = results.map(appleTrackFrom).filter(nonNull)
    const artists = await this.saveArtists(results.map(appleArtistOf).filter(nonNull), { partial: true })
    const albumMap = await this.saveAlbums(albums, artists)
    const trackMap = await this.saveTracks(tracks, artists, albumMap)
    return { albumMap, trackMap, albums, tracks }
  }

  // ---------- imports (Studio → Nguồn dữ liệu → Tìm và nhập) ----------

  async imports() {
    const list = await this.db.pendingImports(5)
    for (const r of list) {
      if (!this.http.hasTime()) break
      try {
        const id = await this.importOne(r)
        await this.db.finishImport(r.id, 'done', id, null)
        this.log(`Đã nhập ${r.kind === 'artist' ? 'nghệ sĩ' : r.kind === 'album' ? 'album' : 'bài hát'}: ${r.name ?? r.external_id}`)
      } catch (e) {
        if (e instanceof OutOfTime) break
        await this.db.finishImport(r.id, 'failed', null, message(e))
        this.fail(`import:${r.external_id}`, e)
      }
    }
  }

  private async importOne(r: ImportRequest): Promise<string> {
    if (r.kind === 'artist') {
      const artist = (await itunesLookup(this.http, [r.external_id], r.storefront)).map(appleArtistFrom).find(nonNull)
      if (!artist) throw new Error('Không tìm thấy nghệ sĩ này trên iTunes')
      const map = await this.saveArtists([artist], { followed: true, storefront: r.storefront })
      // All their albums: the artists task, then the albums task for the track lists.
      await this.db.requestTasks(['artists'])
      return map.get(artist.externalId)!
    }
    let albumId = r.external_id
    let trackExt: string | null = null
    if (r.kind === 'track') {
      const track = (await itunesLookup(this.http, [r.external_id], r.storefront)).map(appleTrackFrom).find(nonNull)
      if (!track) throw new Error('Không tìm thấy bài hát này trên iTunes')
      if (!track.albumExternalId) throw new Error('Bài hát này không thuộc album nào trên iTunes')
      albumId = track.albumExternalId
      trackExt = track.externalId
    }
    const results = await itunesLookup(this.http, [albumId], r.storefront, { entity: 'song' })
    const { albumMap, trackMap } = await this.saveAlbumResults(results)
    const album = albumMap.get(albumId)
    if (!album) throw new Error('Không tìm thấy album này trên iTunes')
    await this.db.markAlbumsSynced([album])
    if (trackExt) {
      const t = trackMap.get(trackExt)
      if (!t) throw new Error('Không tìm thấy bài hát này trong album trên iTunes')
      return t
    }
    return album
  }

  // ---------- charts ----------

  /** Apple's most-played songs and albums for each storefront, with song, album and artist details. */
  async charts(settings: Settings) {
    let failed = 0
    let hasMore = false
    for (const sf of settings.storefronts) {
      try {
        await this.storefront(sf, settings.chart_size)
      } catch (e) {
        if (e instanceof OutOfTime) {
          hasMore = true
          break
        }
        failed++
        this.fail(`charts:${sf}`, e)
      }
    }
    const ok = failed < settings.storefronts.length
    await this.db.provider('apple', { status: ok ? 'ok' : 'error', error: failed ? this.stats.errors.at(-1)?.message : null, success: ok })
    // Albums new to the catalog get their track lists in the albums task, straight after.
    if (this.stats.newAlbums) await this.db.requestTasks(['albums'])
    return hasMore
  }

  async storefront(sf: string, size: number) {
    const songsFeed = await appleChart(this.http, sf, 'songs', size)
    const albumsFeed = await appleChart(this.http, sf, 'albums', Math.min(size, 50))
    const songs = (
      await itunesLookup(
        this.http,
        songsFeed.items.map((i) => i.id),
        sf,
      )
    )
      .map(appleTrackFrom)
      .filter(nonNull)
    // The charting albums and the release of every charting song (track lists come later, albums task).
    const albumIds = [...albumsFeed.items.map((i) => i.id), ...songs.map((t) => t.albumExternalId).filter(nonNull)]
    const albums = (await itunesLookup(this.http, albumIds, sf)).map(appleAlbumFrom).filter(nonNull)
    const artistIds = [...songs, ...albums].map((x) => x.artistExternalId).filter(nonNull)
    const artistList = (await itunesLookup(this.http, artistIds, sf)).map(appleArtistFrom).filter(nonNull)

    const artists = await this.saveArtists(artistList, { storefront: sf })
    const albumMap = await this.saveAlbums(albums, artists)
    const trackMap = await this.saveTracks(songs, artists, albumMap)

    await this.db.replaceChart(
      {
        id: `apple:${sf}:songs`,
        provider: 'apple',
        storefront: sf,
        kind: 'songs',
        title: `Top bài hát ${placeOf(sf)}`,
        source_url: songsFeed.url,
      },
      songsFeed.items.map((item, i) => {
        const t = songs.find((s) => s.externalId === item.id)
        return {
          position: i + 1,
          track_id: trackMap.get(item.id) ?? null,
          album_id: (t?.albumExternalId && albumMap.get(t.albumExternalId)) || null,
          artist_id: (item.artistId && artists.get(item.artistId)) || null,
          name: item.name,
          artist_name: item.artistName,
          external_url: item.url ?? null,
        }
      }),
    )
    await this.db.replaceChart(
      {
        id: `apple:${sf}:albums`,
        provider: 'apple',
        storefront: sf,
        kind: 'albums',
        title: `Top album ${placeOf(sf)}`,
        source_url: albumsFeed.url,
      },
      albumsFeed.items.map((item, i) => ({
        position: i + 1,
        track_id: null,
        album_id: albumMap.get(item.id) ?? null,
        artist_id: (item.artistId && artists.get(item.artistId)) || null,
        name: item.name,
        artist_name: item.artistName,
        external_url: item.url ?? null,
      })),
    )
    // Artists, in the order they first appear on the songs chart.
    const seen = new Set<string>()
    const artistEntries: EntryRow[] = []
    for (const item of songsFeed.items) {
      const id = item.artistId && artists.get(item.artistId)
      if (!id || seen.has(id)) continue
      seen.add(id)
      const a = artistList.find((x) => x.externalId === item.artistId)
      artistEntries.push({
        position: artistEntries.length + 1,
        track_id: null,
        album_id: null,
        artist_id: id,
        name: a?.name ?? item.artistName,
        artist_name: null,
        external_url: a?.url ?? null,
      })
    }
    await this.db.replaceChart(
      {
        id: `apple:${sf}:artists`,
        provider: 'apple',
        storefront: sf,
        kind: 'artists',
        title: `Nghệ sĩ nổi bật ${placeOf(sf)}`,
        source_url: songsFeed.url,
      },
      artistEntries,
    )
    this.log(
      `Apple ${sf}: ${songsFeed.items.length} bài, ${albumsFeed.items.length} album, ${artistEntries.length} nghệ sĩ trên bảng xếp hạng`,
    )
  }

  // ---------- artists: their releases ----------

  /**
   * Followed artists: everything they released (iTunes gives up to 200 albums each). Charting artists:
   * their latest releases. About once a day for each; then the "Mới phát hành" lists.
   */
  async artists(settings: Settings) {
    const stale = new Date(Date.now() - 20 * 3600_000).toISOString()
    const chartArtists: { id: string; sf: string }[] = []
    for (const [n, sf] of settings.storefronts.entries())
      for (const id of await this.db.chartArtistIds(`apple:${sf}:artists`, n === 0 ? 30 : 15)) chartArtists.push({ id, sf })
    const sfOf = new Map(chartArtists.reverse().map((a) => [a.id, a.sf]))
    const due = await this.db.artistsDue([...sfOf.keys()], stale, 300)
    const ext = await this.db.externalIds(
      'apple',
      'artist',
      due.map((a) => a.id),
    )
    let done = 0
    let hasMore = false
    const groups = new Map<string, { ids: string[]; followed: boolean; sf: string }>()
    for (const a of due) {
      const sf = a.storefront ?? sfOf.get(a.id) ?? settings.storefronts[0] ?? 'vn'
      const key = `${a.followed}|${sf}`
      if (!groups.has(key)) groups.set(key, { ids: [], followed: a.followed, sf })
      groups.get(key)!.ids.push(a.id)
    }
    outer: for (const g of [...groups.values()].sort((a, b) => Number(b.followed) - Number(a.followed))) {
      const size = g.followed ? 5 : 10
      for (let i = 0; i < g.ids.length; i += size) {
        const batch = g.ids.slice(i, i + size)
        const extIds = batch.map((id) => ext.get(id)).filter(nonNull)
        try {
          const extra: Record<string, string> = g.followed
            ? { entity: 'album', limit: '200' }
            : { entity: 'album', sort: 'recent', limit: '10' }
          const results = extIds.length ? await itunesLookup(this.http, extIds, g.sf, extra, size) : []
          const artists = await this.saveArtists(results.map(appleArtistFrom).filter(nonNull))
          await this.saveAlbums(results.map(appleAlbumFrom).filter(nonNull), artists)
          await this.db.markArtistsSynced(batch)
          done += batch.length
        } catch (e) {
          if (e instanceof OutOfTime) {
            hasMore = true
            break outer
          }
          this.fail(`artists:${g.sf}`, e)
          // Don't retry these forever in a loop: they come back with the next interval.
          await this.db.markArtistsSynced(batch)
        }
      }
    }
    this.log(`Nghệ sĩ: cập nhật bản phát hành của ${done}/${due.length} nghệ sĩ, ${this.stats.newAlbums} album mới`)
    await this.newReleases(settings, chartArtists)
    if (this.stats.newAlbums) await this.db.requestTasks(['albums'])
    await this.db.provider('apple', {
      status: this.stats.errors.length ? 'error' : 'ok',
      error: this.stats.errors.at(-1)?.message ?? null,
      success: done > 0,
    })
    return hasMore
  }

  /** "Mới phát hành": the last 120 days of releases by each storefront's charting artists (and followed ones, first storefront). */
  private async newReleases(settings: Settings, chartArtists: { id: string; sf: string }[]) {
    const since = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10)
    const followed = await this.db.followedArtistIds()
    for (const [n, sf] of settings.storefronts.entries()) {
      const ids = [...new Set([...chartArtists.filter((a) => a.sf === sf).map((a) => a.id), ...(n === 0 ? followed : [])])]
      if (!ids.length) continue
      const recent = await this.db.recentAlbums(ids, since, 150)
      // One entry per title and artist: clean/explicit and deluxe editions stay in the catalog but are listed once.
      const ordered = uniqueBy(
        [...recent].sort((a, b) => (a.release_date ?? '').localeCompare(b.release_date ?? '')),
        (a) => `${fold(a.title)}|${a.artist_id ?? fold(a.artist_name)}`,
      )
        .sort((a, b) => (b.release_date ?? '').localeCompare(a.release_date ?? ''))
        .slice(0, 40)
      await this.db.replaceChart(
        {
          id: `apple:${sf}:new-albums`,
          provider: 'apple',
          storefront: sf,
          kind: 'albums',
          title: `Mới phát hành ${placeOf(sf)}`,
          source_url: null,
        },
        ordered.map((a, i) => ({
          position: i + 1,
          track_id: null,
          album_id: a.id,
          artist_id: a.artist_id,
          name: a.title,
          artist_name: a.artist_name,
          external_url: a.external_url,
        })),
      )
      this.log(`Mới phát hành ${sf}: ${ordered.length} bản phát hành`)
    }
  }

  // ---------- albums: track lists ----------

  async albums(settings: Settings) {
    let done = 0
    let hasMore = false
    const [first = 'vn', ...others] = settings.storefronts
    for (;;) {
      if (!this.http.hasTime()) {
        hasMore = true
        break
      }
      const due = await this.db.albumsDue(10)
      if (!due.length) break
      const ext = await this.db.externalIds(
        'apple',
        'album',
        due.map((a) => a.id),
      )
      try {
        let results = await itunesLookup(this.http, [...ext.values()], first, { entity: 'song' }, 10)
        // Albums not sold in the first storefront: try the next one once.
        const found = new Set(
          results
            .map(appleAlbumFrom)
            .filter(nonNull)
            .map((a) => a.externalId),
        )
        const missing = [...ext.values()].filter((x) => !found.has(x))
        if (missing.length && others.length)
          results = [...results, ...(await itunesLookup(this.http, missing, others[0], { entity: 'song' }, 10))]
        await this.saveAlbumResults(results)
      } catch (e) {
        if (e instanceof OutOfTime) {
          hasMore = true
          break
        }
        this.fail('albums', e)
      }
      // Found or not, these are done until the next interval: no endless retries.
      await this.db.markAlbumsSynced(due.map((a) => a.id))
      done += due.length
    }
    this.log(`Album: lấy danh sách bài của ${done} album, ${this.stats.newTracks} bài mới`)
    return hasMore
  }

  // ---------- metadata: MusicBrainz, links to Studio ----------

  async metadata(settings: Settings) {
    await this.linkStudio()
    const n = settings.musicbrainz_per_run
    if (n <= 0) {
      this.log('MusicBrainz: đang tắt (0 mỗi lượt)')
      return false
    }
    let full = false
    let matched = { artists: 0, albums: 0, tracks: 0 }
    let checked = { artists: 0, albums: 0, tracks: 0 }
    try {
      const artists = await this.db.artistsNeedingMusicbrainz(n)
      full ||= artists.length === n
      for (const a of artists) {
        const info = await musicbrainzArtist(this.http, a.name)
        await this.db.setArtistMusicbrainz(a.id, info)
        checked.artists++
        if (info) matched.artists++
      }
      const albums = await this.db.albumsNeedingMusicbrainz(n)
      full ||= albums.length === n
      for (const a of albums) {
        const info = await musicbrainzReleaseGroup(this.http, a.title, a.artist_name, a.artist_mbid)
        await this.db.setAlbumMusicbrainz(a.id, info)
        checked.albums++
        if (info) matched.albums++
      }
      const tracks = await this.db.tracksNeedingMusicbrainz(n)
      full ||= tracks.length === n
      for (const t of tracks) {
        const match = await musicbrainzRecording(this.http, t.title, t.artist_name, t.duration_ms ?? undefined)
        const { conflictWith } = await this.db.setMusicbrainz(t.id, match)
        checked.tracks++
        if (match) matched.tracks++
        if (conflictWith && match?.isrc)
          await this.db.review({
            kind: 'track',
            entity_id: t.id,
            reason: 'isrc',
            title: `${t.title} — ${t.artist_name}`,
            detail: `Cùng mã ISRC ${match.isrc} với một bài khác trong kho (cùng bản thu, khác bản phát hành?). Không gộp tự động.`,
            candidates: [{ id: conflictWith, name: 'Bài có cùng ISRC' }],
          })
      }
      await this.db.provider('musicbrainz', { status: 'ok', error: null, success: true })
    } catch (e) {
      if (e instanceof OutOfTime) full = true
      else {
        await this.db.provider('musicbrainz', { status: 'error', error: message(e) })
        throw e
      }
    } finally {
      this.log(
        `MusicBrainz: nghệ sĩ ${matched.artists}/${checked.artists}, album ${matched.albums}/${checked.albums}, bài ${matched.tracks}/${checked.tracks} khớp chắc chắn`,
      )
    }
    return full
  }

  /**
   * Points catalog rows at Studio's own artists, albums and songs when they are the same:
   *  - an artist with the same name (or a MusicBrainz alias) as exactly one Studio artist;
   *  - an album of a linked artist with the same title;
   *  - a song of a linked artist with the same title and a length within 3 seconds.
   * Anything less certain goes to "Cần xác minh". Studio's data is only read.
   */
  async linkStudio() {
    const studio = await this.db.studio()
    let links = 0
    let reviews = 0
    // Artists.
    const localByKey = new Map<string, { id: string; name: string }[]>()
    for (const a of studio.artists) {
      const k = fold(a.name)
      if (k) localByKey.set(k, [...(localByKey.get(k) ?? []), a])
    }
    const catalogArtists = await this.db.catalogArtistsByKeys([...localByKey.keys()])
    const localOf = new Map<string, string>() // catalog artist → Studio artist
    for (const a of catalogArtists) {
      if (a.local_artist_id) {
        localOf.set(a.id, a.local_artist_id)
        continue
      }
      const cands = uniqueBy(
        [a.search, ...a.alias_keys].flatMap((k) => localByKey.get(k) ?? []),
        (x) => x.id,
      )
      if (cands.length === 1) {
        await this.db.link('music_artists', a.id, cands[0].id)
        localOf.set(a.id, cands[0].id)
        links++
      } else if (cands.length > 1) {
        await this.db.review({
          kind: 'artist',
          entity_id: a.id,
          reason: 'local_artist',
          title: a.name,
          detail: 'Trùng tên với nhiều nghệ sĩ trong Studio.',
          candidates: cands.map((c) => ({ id: c.id, name: c.name })),
        })
        reviews++
      }
    }
    // Albums of linked artists.
    if (localOf.size) {
      const localAlbums = new Map<string, { id: string; title: string }[]>()
      for (const al of studio.albums) {
        const k = `${fold(al.title)}|${al.artist_id}`
        localAlbums.set(k, [...(localAlbums.get(k) ?? []), al])
      }
      for (const ca of await this.db.catalogAlbumsOf([...localOf.keys()])) {
        if (ca.local_album_id) continue
        const cands = localAlbums.get(`${fold(ca.title)}|${localOf.get(ca.artist_id)}`) ?? []
        if (cands.length === 1) {
          await this.db.link('music_albums', ca.id, cands[0].id)
          links++
        } else if (cands.length > 1) {
          await this.db.review({
            kind: 'album',
            entity_id: ca.id,
            reason: 'local_album',
            title: ca.title,
            detail: 'Studio có nhiều album cùng tên của nghệ sĩ này.',
            candidates: cands.map((c) => ({ id: c.id, name: c.title })),
          })
          reviews++
        }
      }
    }
    // Songs: same title and artist; the same length decides, otherwise someone has to look.
    const artistName = new Map(studio.artists.map((a) => [a.id, a.name]))
    const keysOf = (s: Studio['songs'][number]) =>
      s.artist_ids.map((id) => matchKey(s.title, artistName.get(id) ?? '')).filter((k) => !k.endsWith('|'))
    const tracks = await this.db.tracksByMatchKeys([...new Set(studio.songs.flatMap(keysOf))])
    const byKey = new Map<string, typeof tracks>()
    for (const t of tracks) byKey.set(t.match_key, [...(byKey.get(t.match_key) ?? []), t])
    const sure = new Map<string, Set<string>>() // track → songs
    const maybe = new Map<string, { track: (typeof tracks)[number]; songs: Map<string, string> }>()
    for (const s of studio.songs) {
      for (const t of keysOf(s).flatMap((k) => byKey.get(k) ?? [])) {
        if (t.local_song_id) continue
        // The catalog song's artist must be one of the Studio song's artists.
        const local = t.artist_id ? localOf.get(t.artist_id) : undefined
        if (!local || !s.artist_ids.includes(local)) continue
        const close = s.duration !== null && t.duration_ms !== null && Math.abs(s.duration * 1000 - t.duration_ms) <= 3000
        if (close) sure.set(t.id, (sure.get(t.id) ?? new Set()).add(s.id))
        else {
          const m = maybe.get(t.id) ?? { track: t, songs: new Map() }
          m.songs.set(s.id, s.title)
          maybe.set(t.id, m)
        }
      }
    }
    for (const [trackId, songs] of sure) {
      if (songs.size === 1) {
        await this.db.link('music_tracks', trackId, [...songs][0])
        links++
        maybe.delete(trackId)
      } else {
        const m = maybe.get(trackId) ?? { track: tracks.find((t) => t.id === trackId)!, songs: new Map() }
        for (const id of songs) m.songs.set(id, studio.songs.find((x) => x.id === id)?.title ?? '')
        maybe.set(trackId, m)
      }
    }
    for (const { track, songs } of maybe.values()) {
      await this.db.review({
        kind: 'track',
        entity_id: track.id,
        reason: 'local_song',
        title: track.title,
        detail:
          songs.size > 1
            ? 'Có nhiều bài trong Studio cùng tên và cùng nghệ sĩ.'
            : 'Cùng tên và nghệ sĩ với một bài trong Studio, nhưng thời lượng khác (có thể là phiên bản khác).',
        candidates: [...songs].map(([id, name]) => ({ id, name })),
      })
      reviews++
    }
    if (links || reviews) this.log(`Studio: liên kết ${links} mục trùng với dữ liệu đã nhập tay, ${reviews} mục cần xác minh`)
  }
}
