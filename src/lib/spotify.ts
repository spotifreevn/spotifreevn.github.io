/**
 * The Spotify catalog, through the Supabase function "spotify" (supabase/functions/spotify): search,
 * artists, albums and tracks from Spotify's official Web API. The app never sees a Spotify key or token.
 * Listening happens in Spotify's own embed player (SpotifyEmbed), or, for listeners signed in with Spotify
 * Premium, in Spotifree's player bar through Spotify's Web Playback SDK (lib/spotifyPlayback). Nothing from
 * Spotify is stored in Spotifree's database.
 */
import { useEffect, useState } from 'react'
import { SUPABASE_ANON_KEY as SUPABASE_KEY, SUPABASE_URL } from '../config'

export type SpImage = { url: string; width: number | null; height: number | null }
export type SpRef = { id: string; name: string }

export interface SpTrack {
  id: string
  name: string
  artists: SpRef[]
  album: SpRef | null
  album_cover: string | null
  images: SpImage[]
  duration_ms: number
  explicit: boolean
  track_number: number | null
  spotify_url: string
  /** Only when Spotify really sends one (rare now). */
  preview_url: string | null
  playable: boolean
}

export interface SpArtist {
  id: string
  name: string
  images: SpImage[]
  genres: string[]
  /** Spotify stopped sending this to Personal apps in 2026: usually null. */
  followers: number | null
  spotify_url: string
}

export interface SpAlbum {
  id: string
  name: string
  album_type: string
  artists: SpRef[]
  images: SpImage[]
  release_date: string | null
  total_tracks: number | null
  spotify_url: string
}

export interface SpPlaylist {
  id: string
  name: string
  owner: string
  images: SpImage[]
  total_tracks: number | null
  spotify_url: string
}

export interface SpPage<T> {
  items: T[]
  total: number
  offset: number
  next: boolean
}

export type SpKind = 'track' | 'artist' | 'album' | 'playlist'
export type SpItem = { track: SpTrack; artist: SpArtist; album: SpAlbum; playlist: SpPlaylist }

/** Why a request didn't work, in words for the listener. */
export class SpotifyError extends Error {
  reason: 'offline' | 'not_ready' | 'rate_limited' | 'not_found' | 'failed'
  retryAfter: number
  constructor(reason: SpotifyError['reason'], retryAfter = 0) {
    super(reason)
    this.reason = reason
    this.retryAfter = retryAfter
  }
}

export const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/

// Answers already had in this visit: going back to a page shows it at once.
const memory = new Map<string, Promise<unknown>>()

async function ask<T>(params: Record<string, string | number>): Promise<T> {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString()
  const hit = memory.get(query)
  if (hit) return hit as Promise<T>
  const run = (async () => {
    if (!SUPABASE_URL) throw new SpotifyError('not_ready')
    if (typeof navigator !== 'undefined' && !navigator.onLine) throw new SpotifyError('offline')
    let res: Response
    try {
      res = await fetch(`${SUPABASE_URL}/functions/v1/spotify?${query}`, { headers: { apikey: SUPABASE_KEY } })
    } catch {
      // No answer at all: offline, or the function isn't there (a missing function answers without CORS).
      throw new SpotifyError(navigator.onLine ? 'not_ready' : 'offline')
    }
    if (res.ok) return (await res.json()) as T
    const body = (await res.json().catch(() => null)) as { error?: string; retry_after?: number } | null
    if (res.status === 429) throw new SpotifyError('rate_limited', body?.retry_after ?? Number(res.headers.get('Retry-After')) ?? 30)
    if (res.status === 404 && body?.error === 'not_found') throw new SpotifyError('not_found')
    if (res.status === 404 || res.status === 401 || res.status === 503) throw new SpotifyError('not_ready')
    throw new SpotifyError('failed')
  })()
  memory.set(query, run)
  // A failure isn't kept: trying again really asks again.
  run.catch(() => memory.delete(query))
  return run
}

export const searchSpotify = <K extends SpKind>(q: string, type: K, offset = 0) => ask<SpPage<SpItem[K]>>({ op: 'search', q, type, offset })
export const getArtist = (id: string) => ask<{ artist: SpArtist; albums: SpPage<SpAlbum> }>({ op: 'artist', id })
export const getArtistAlbums = (id: string, offset: number) => ask<SpPage<SpAlbum>>({ op: 'artist-albums', id, offset })
export const getAlbum = (id: string) => ask<{ album: SpAlbum; tracks: SpPage<SpTrack> }>({ op: 'album', id })
export const getAlbumTracks = (id: string, offset: number) => ask<SpPage<SpTrack>>({ op: 'album-tracks', id, offset })
export const getTrack = (id: string) => ask<{ track: SpTrack }>({ op: 'track', id })

/** The picture closest to `size` px wide (Spotify sends several). */
export function pickImage(list: SpImage[] | undefined, size = 300): string | undefined {
  if (!list?.length) return undefined
  const sorted = [...list].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  return (sorted.find((i) => (i.width ?? 0) >= size) ?? sorted[sorted.length - 1]).url
}

export const spotifyArtistNames = (list: SpRef[]) => list.map((a) => a.name).join(', ')

const TYPE_NAMES: Record<string, string> = { album: 'Album', single: 'Đĩa đơn', compilation: 'Tuyển tập' }
export const albumTypeName = (type: string) => TYPE_NAMES[type] ?? 'Album'

/** What happened, for an error state. */
export function spotifyErrorText(err: unknown): string {
  const reason = err instanceof SpotifyError ? err.reason : 'failed'
  if (reason === 'offline') return 'Không có mạng. Kết nối lại rồi thử lần nữa.'
  if (reason === 'not_ready') return 'Kho nhạc chưa được bật.'
  if (reason === 'rate_limited') {
    const s = err instanceof SpotifyError && err.retryAfter > 0 ? Math.ceil(err.retryAfter) : 30
    return `Đang có quá nhiều lượt tìm. Thử lại sau khoảng ${s} giây.`
  }
  if (reason === 'not_found') return 'Không tìm thấy nội dung này.'
  return 'Không tải được dữ liệu lúc này. Thử lại sau.'
}

/** Loads once per `key` (and again on retry): { data, error, loading, retry }. */
export function useSpotify<T>(key: string | null, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string | null; data?: T; error?: unknown; tries: number }>({ key: null, tries: 0 })
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!key) return
    let live = true
    load().then(
      (data) => live && setState({ key, data, tries }),
      (error) => live && setState({ key, error, tries }),
    )
    return () => {
      live = false
    }
    // `load` is rebuilt on every render; `key` says what it loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tries])
  const current = state.key === key && state.tries === tries
  return {
    data: current ? state.data : undefined,
    error: current ? state.error : undefined,
    loading: !!key && !current,
    retry: () => setTries((n) => n + 1),
  }
}

/**
 * A list that grows with "Tải thêm": starts from `first` (the first page, already loaded) and asks
 * `loadPage(offset)` for the next ones. Starts over when `key` changes.
 */
export function useMore<T>(key: string | null, first: SpPage<T> | undefined, loadPage: (offset: number) => Promise<SpPage<T>>) {
  const [extra, setExtra] = useState<{ key: string | null; items: T[]; next: boolean | null; loading: boolean; error?: unknown }>({
    key: null,
    items: [],
    next: null,
    loading: false,
  })
  const mine = extra.key === key ? extra : { key, items: [] as T[], next: null, loading: false, error: undefined }
  const items = first ? [...first.items, ...mine.items] : []
  const hasMore = !!first && (mine.next ?? first.next)
  const more = () => {
    if (!first || mine.loading) return
    const offset = first.offset + items.length
    setExtra({ ...mine, loading: true, error: undefined })
    loadPage(offset).then(
      (p) => setExtra((s) => (s.key === key ? { key, items: [...s.items, ...p.items], next: p.next, loading: false } : s)),
      (error) => setExtra((s) => (s.key === key ? { ...s, loading: false, error } : s)),
    )
  }
  return { items, hasMore, loading: mine.loading, error: mine.error, more }
}
