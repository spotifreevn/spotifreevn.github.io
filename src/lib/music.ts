import { get as idbGet, set as idbSet } from 'idb-keyval'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { supabase } from './supabase'
import { normalize } from './format'

/**
 * The music catalog synced from music APIs (supabase/music-catalog.sql, Edge Function music-sync):
 * charts, new releases, artists, albums and songs as METADATA. Spotifree can't play these songs in
 * full: a track is 'metadata' (details only), 'preview' (the provider's 30-second sample, played
 * next to its "Listen on Apple Music" badge) or, one day, 'stream' (a licensed source).
 */

export type Availability = 'metadata' | 'preview' | 'stream'

export interface MusicTrack {
  id: string
  title: string
  artist_id: string | null
  artist_name: string
  album_id: string | null
  album_title: string | null
  track_number: number | null
  disc_number: number | null
  duration_ms: number | null
  release_date: string | null
  genre: string | null
  explicit: boolean
  isrc: string | null
  artwork_url: string | null
  preview_url: string | null
  preview_source: string | null
  external_url: string | null
  availability: Availability
  /** Detail pages only (and only once music-catalog.sql is up to date). */
  version?: Version
  mbid?: string | null
  local_song_id?: string | null
}

/** Which recording: the original or another version. Different versions are never merged. */
export type Version = 'original' | 'remix' | 'live' | 'acoustic' | 'instrumental' | 'remastered' | 'other'
export const VERSION_NAMES: Record<Version, string> = {
  original: 'Bản gốc',
  remix: 'Remix',
  live: 'Trực tiếp',
  acoustic: 'Acoustic',
  instrumental: 'Không lời',
  remastered: 'Remaster',
  other: 'Phiên bản khác',
}
export interface MusicAlbum {
  id: string
  title: string
  artist_id: string | null
  artist_name: string
  kind: 'Album' | 'EP' | 'Đĩa đơn'
  release_date: string | null
  artwork_url: string | null
  track_count: number | null
  genre: string | null
  copyright: string | null
  external_url: string | null
  mbid?: string | null
  release_type?: string | null
  local_album_id?: string | null
  created_at?: string
}
export interface MusicArtist {
  id: string
  name: string
  genre: string | null
  image_url: string | null
  external_url: string | null
  mbid?: string | null
  country?: string | null
  artist_type?: string | null
  aliases?: string[]
  followed?: boolean
  local_artist_id?: string | null
}
export interface ChartEntry {
  position: number
  name: string
  artist_name: string | null
  external_url: string | null
  track: MusicTrack | null
  album: MusicAlbum | null
  artist: MusicArtist | null
}
export interface Chart {
  id: string
  provider: 'apple' | string
  storefront: string
  kind: 'songs' | 'albums' | 'artists'
  title: string
  source_url: string | null
  updated_at: string
  entries: ChartEntry[]
}

const TRACK_COLS =
  'id, title, artist_id, artist_name, album_id, album_title, track_number, disc_number, duration_ms, release_date, genre, explicit, isrc, artwork_url, preview_url, preview_source, external_url, availability'
const ALBUM_COLS = 'id, title, artist_id, artist_name, kind, release_date, artwork_url, track_count, genre, copyright, external_url'
const ARTIST_COLS = 'id, name, genre, image_url, external_url'

/** Apple's official "Listen on Apple Music" badge, Vietnamese. Previews must sit next to it. */
export const APPLE_BADGE = 'https://toolbox.marketingtools.apple.com/api/v2/badges/listen-on-apple-music/badge/vi-vn'

/** Same folding as the sync's `search` column: lowercase, no accents, words only. */
export const fold = (s: string) =>
  normalize(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Tables not created yet (music-catalog.sql not run): the feature is simply off. */
const missingTable = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|could not find the table/i.test(e.message ?? ''))

// ---------- charts (home, Bảng xếp hạng) ----------

export type LoadState = 'idle' | 'loading' | 'ready' | 'empty' | 'error' | 'off'

interface MusicState {
  state: LoadState
  charts: Record<string, Chart>
  /** Showing the copy saved on this device because the server didn't answer. */
  stale: boolean
  load: (force?: boolean) => Promise<void>
}

const CACHE_KEY = 'spotifree-music-charts'

export const useMusic = create<MusicState>()((set, get) => ({
  state: 'idle',
  charts: {},
  stale: false,
  load: async (force = false) => {
    if (!supabase) return set({ state: 'off' })
    const { state } = get()
    if (state === 'loading' || (!force && (state === 'ready' || state === 'empty' || state === 'off'))) return
    set({ state: 'loading' })
    const db = supabase
    const timeout = new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), 10000))
    const fresh = Promise.race([
      Promise.all([
        db.from('music_charts').select('id, provider, storefront, kind, title, source_url, updated_at'),
        db
          .from('music_chart_entries')
          .select(
            `chart_id, position, name, artist_name, external_url, track:music_tracks(${TRACK_COLS}), album:music_albums(${ALBUM_COLS}), artist:music_artists(${ARTIST_COLS})`,
          )
          .lte('position', 50)
          .order('position')
          .limit(2000),
      ]),
      timeout,
    ]).catch(() => 'error' as const)
    // Meanwhile the last good copy, so the page fills at once (and still does offline). A storage
    // that doesn't answer (private mode, a database being cleared) is given 1.5 s, then ignored.
    if (!Object.keys(get().charts).length) {
      const saved = await Promise.race([
        idbGet<Record<string, Chart>>(CACHE_KEY).catch(() => undefined),
        new Promise<undefined>((r) => setTimeout(() => r(undefined), 1500)),
      ])
      if (saved && Object.keys(saved).length && get().state === 'loading') set({ charts: saved, stale: true })
    }
    const res = await fresh
    if (res === 'timeout' || res === 'error' || res[0].error || res[1].error) {
      if (res !== 'timeout' && res !== 'error' && (missingTable(res[0].error) || missingTable(res[1].error))) return set({ state: 'off' })
      // Keep showing the saved copy if there is one.
      return set({ state: Object.keys(get().charts).length ? 'ready' : 'error' })
    }
    const charts: Record<string, Chart> = {}
    for (const c of res[0].data as Omit<Chart, 'entries'>[]) charts[c.id] = { ...c, entries: [] }
    for (const e of res[1].data as unknown as (ChartEntry & { chart_id: string })[]) {
      const { chart_id, ...entry } = e
      charts[chart_id]?.entries.push(entry)
    }
    for (const c of Object.values(charts)) c.entries.sort((a, b) => a.position - b.position)
    const has = Object.values(charts).some((c) => c.entries.length)
    set({ charts, state: has ? 'ready' : 'empty', stale: false })
    if (has) void idbSet(CACHE_KEY, charts).catch(() => {})
  },
}))

/** Loads the charts once (shared by every component that asks). */
export function useCharts() {
  const s = useMusic()
  useEffect(() => {
    void useMusic.getState().load()
  }, [])
  return s
}

export const chartId = (provider: string, storefront: string, what: string) => `${provider}:${storefront}:${what}`

/** Storefronts that have charts, Vietnam first. */
export function storefrontsOf(charts: Record<string, Chart>) {
  const list = [
    ...new Set(
      Object.values(charts)
        .filter((c) => c.provider === 'apple')
        .map((c) => c.storefront),
    ),
  ]
  return list.sort((a, b) => (a === 'vn' ? -1 : b === 'vn' ? 1 : a.localeCompare(b)))
}

export const STOREFRONT_NAMES: Record<string, string> = {
  vn: 'Việt Nam',
  us: 'Mỹ',
  gb: 'Anh',
  kr: 'Hàn Quốc',
  jp: 'Nhật Bản',
  th: 'Thái Lan',
  sg: 'Singapore',
  ph: 'Philippines',
  global: 'Toàn cầu',
}

// ---------- one album, one artist, search ----------

type Remote<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'off' } | { state: 'ready'; data: T }

function useRemote<T>(key: string, fetcher: () => Promise<T>): Remote<T> & { retry: () => void } {
  const [result, setResult] = useState<{ key: string; value: Remote<T> }>({ key: '', value: { state: 'loading' } })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    fetcher().then(
      (data) => live && setResult({ key, value: { state: 'ready', data } }),
      (e: unknown) =>
        live &&
        setResult({
          key,
          value: e === OFF ? { state: 'off' } : { state: 'error', message: e instanceof Error ? e.message : 'Không tải được' },
        }),
    )
    return () => {
      live = false
    }
  }, [key, attempt])
  const value: Remote<T> = result.key === key ? result.value : { state: 'loading' }
  return { ...value, retry: () => setAttempt((n) => n + 1) }
}

const OFF = Symbol('off')
function must<T>(res: { data: T | null; error: { code?: string; message: string } | null }): T {
  if (missingTable(res.error)) throw OFF
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

export interface AlbumDetail {
  album: MusicAlbum
  tracks: MusicTrack[]
  artist: MusicArtist | null
  more: MusicAlbum[]
}

export function useMusicAlbum(id: string) {
  return useRemote<AlbumDetail | null>(`album:${id}`, async () => {
    if (!supabase) throw OFF
    const album = must(await supabase.from('music_albums').select('*').eq('id', id).maybeSingle()) as MusicAlbum | null
    if (!album) return null
    const [tracks, artist, more] = await Promise.all([
      supabase.from('music_tracks').select('*').eq('album_id', id).order('disc_number').order('track_number'),
      album.artist_id ? supabase.from('music_artists').select('*').eq('id', album.artist_id).maybeSingle() : null,
      album.artist_id
        ? supabase
            .from('music_albums')
            .select(ALBUM_COLS)
            .eq('artist_id', album.artist_id)
            .neq('id', id)
            .order('release_date', { ascending: false })
            .limit(12)
        : null,
    ])
    return {
      album,
      tracks: must(tracks) as MusicTrack[],
      artist: artist ? (must(artist) as MusicArtist | null) : null,
      more: more ? (must(more) as MusicAlbum[]) : [],
    }
  })
}

export interface ArtistDetail {
  artist: MusicArtist
  albums: MusicAlbum[]
  tracks: MusicTrack[]
}

export function useMusicArtist(id: string) {
  return useRemote<ArtistDetail | null>(`artist:${id}`, async () => {
    if (!supabase) throw OFF
    const artist = must(await supabase.from('music_artists').select('*').eq('id', id).maybeSingle()) as MusicArtist | null
    if (!artist) return null
    const [albums, tracks] = await Promise.all([
      supabase.from('music_albums').select(ALBUM_COLS).eq('artist_id', id).order('release_date', { ascending: false }).limit(200),
      supabase.from('music_tracks').select(TRACK_COLS).eq('artist_id', id).order('release_date', { ascending: false }).limit(60),
    ])
    return { artist, albums: must(albums) as MusicAlbum[], tracks: must(tracks) as MusicTrack[] }
  })
}

export interface SearchResult {
  tracks: MusicTrack[]
  albums: MusicAlbum[]
  artists: MusicArtist[]
}

/** Songs, albums and artists from the synced catalog whose name contains the words typed. */
export function useMusicSearch(q: string) {
  const needle = fold(q)
  return useRemote<SearchResult>(`search:${needle}`, async () => {
    if (!supabase || needle.length < 2) return { tracks: [], albums: [], artists: [] }
    const like = `%${needle.replace(/ /g, '%')}%`
    const [tracks, albums, artists] = await Promise.all([
      supabase.from('music_tracks').select(TRACK_COLS).ilike('search', like).order('release_date', { ascending: false }).limit(10),
      supabase.from('music_albums').select(ALBUM_COLS).ilike('search', like).order('release_date', { ascending: false }).limit(12),
      supabase.from('music_artists').select(ARTIST_COLS).ilike('search', like).limit(12),
    ])
    return { tracks: must(tracks) as MusicTrack[], albums: must(albums) as MusicAlbum[], artists: must(artists) as MusicArtist[] }
  })
}

export interface TrackDetail {
  track: MusicTrack
  album: MusicAlbum | null
  artist: MusicArtist | null
  /** Other recordings of the same song (remix, live, the single…), never merged with this one. */
  others: MusicTrack[]
  /** The same recording uploaded in Studio, playable in full on Spotifree. */
  local: { songId: string; albumPath: string } | null
}

export function useMusicTrack(id: string) {
  return useRemote<TrackDetail | null>(`track:${id}`, async () => {
    if (!supabase) throw OFF
    const track = must(await supabase.from('music_tracks').select('*').eq('id', id).maybeSingle()) as
      (MusicTrack & { match_key?: string }) | null
    if (!track) return null
    const [album, artist, others, local] = await Promise.all([
      track.album_id ? supabase.from('music_albums').select('*').eq('id', track.album_id).maybeSingle() : null,
      track.artist_id ? supabase.from('music_artists').select('*').eq('id', track.artist_id).maybeSingle() : null,
      track.artist_id
        ? supabase
            .from('music_tracks')
            .select(TRACK_COLS)
            .eq('artist_id', track.artist_id)
            .ilike('search', `${baseTitle(track.title)}%`)
            .neq('id', id)
            .order('release_date', { ascending: false })
            .limit(12)
        : null,
      track.local_song_id ? supabase.from('songs').select('id, album_id').eq('id', track.local_song_id).maybeSingle() : null,
    ])
    const song = local && !local.error ? (local.data as { id: string; album_id: string | null } | null) : null
    return {
      track,
      album: album ? (must(album) as MusicAlbum | null) : null,
      artist: artist ? (must(artist) as MusicArtist | null) : null,
      // The same song name once brackets and " - Live" are set aside, not any title that starts alike.
      others: others ? (must(others) as MusicTrack[]).filter((t) => baseTitle(t.title) === baseTitle(track.title)) : [],
      local: song ? { songId: song.id, albumPath: song.album_id ? `/album/db-al-${song.album_id}` : `/album/db-single-${song.id}` } : null,
    }
  })
}

/** "Lạc Trôi (Triple D Remix)", "Lạc Trôi - Live" → "lac troi". */
const baseTitle = (title: string) => fold(title.replace(/\s*[([].*$/, '').replace(/\s[-–]\s.*$/, ''))

export type BrowseKind = 'artists' | 'albums' | 'tracks'
export type BrowseOrder = 'new' | 'name'

/** A page of the whole catalog: newest first or A–Z. */
export function useMusicBrowse(kind: BrowseKind, order: BrowseOrder, page: number, pageSize = 48) {
  return useRemote<{ rows: (MusicArtist | MusicAlbum | MusicTrack)[]; more: boolean }>(`browse:${kind}:${order}:${page}`, async () => {
    if (!supabase) throw OFF
    const table = kind === 'artists' ? 'music_artists' : kind === 'albums' ? 'music_albums' : 'music_tracks'
    const cols = kind === 'artists' ? ARTIST_COLS : kind === 'albums' ? ALBUM_COLS : TRACK_COLS
    const nameCol = kind === 'artists' ? 'name' : 'title'
    let q = supabase.from(table).select(cols)
    q = order === 'name' ? q.order(nameCol) : q.order('created_at', { ascending: false }).order(nameCol)
    // One more than a page tells whether there is a next one.
    const rows = must(await q.range(page * pageSize, page * pageSize + pageSize)) as unknown as (MusicArtist | MusicAlbum | MusicTrack)[]
    return { rows: rows.slice(0, pageSize), more: rows.length > pageSize }
  })
}

/** Albums and artists most recently added to the catalog (Khám phá). */
export function useMusicRecent() {
  return useRemote<{ albums: MusicAlbum[]; followed: MusicArtist[] }>('recent', async () => {
    if (!supabase) throw OFF
    const [albums, followed] = await Promise.all([
      supabase.from('music_albums').select(ALBUM_COLS).order('created_at', { ascending: false }).limit(24),
      supabase.from('music_artists').select('*').eq('followed', true).order('name').limit(30),
    ])
    return {
      albums: must(albums) as MusicAlbum[],
      // Before the database has "followed", there are simply none.
      followed: followed.error ? [] : (followed.data as MusicArtist[]),
    }
  })
}

/** Country codes MusicBrainz gives, in Vietnamese for the common ones. */
export const COUNTRY_NAMES: Record<string, string> = {
  VN: 'Việt Nam',
  US: 'Mỹ',
  GB: 'Anh',
  KR: 'Hàn Quốc',
  JP: 'Nhật Bản',
  TH: 'Thái Lan',
  SG: 'Singapore',
  PH: 'Philippines',
  CA: 'Canada',
  AU: 'Úc',
  FR: 'Pháp',
  DE: 'Đức',
  CN: 'Trung Quốc',
  TW: 'Đài Loan',
  HK: 'Hồng Kông',
  SE: 'Thụy Điển',
  XW: 'Toàn cầu',
}
export const ARTIST_TYPES: Record<string, string> = {
  Person: 'Ca sĩ / nghệ sĩ',
  Group: 'Nhóm nhạc',
  Orchestra: 'Dàn nhạc',
  Choir: 'Hợp xướng',
  Character: 'Nhân vật',
}

// ---------- small helpers ----------

export const year = (date: string | null) => (date ? date.slice(0, 4) : '')

/** "7 tháng 12, 2026" */
export const longDate = (date: string | null) =>
  date ? new Date(`${date}T00:00:00`).toLocaleDateString('vi-VN', { day: 'numeric', month: 'long', year: 'numeric' }) : ''

/** "1 giờ 31 phút" / "3 phút 32 giây": the length of an album. */
export function totalLength(seconds: number) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.round(seconds % 60)
  return h ? `${h} giờ ${m} phút` : `${m} phút${s ? ` ${s} giây` : ''}`
}

/** "5 giờ trước", for when a chart was updated. */
export function ago(iso: string) {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const min = Math.max(0, Math.round((Date.now() - t) / 60000))
  if (min < 1) return 'vừa xong'
  if (min < 60) return `${min} phút trước`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} giờ trước`
  return `${Math.round(h / 24)} ngày trước`
}
