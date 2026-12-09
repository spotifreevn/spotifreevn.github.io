import { fold } from './songMatch'
import { supabase } from './supabase'

/**
 * Studio → Nghệ sĩ: who an artist is and what they look like, from Spotify and YouTube's official APIs,
 * through the Supabase function supabase/functions/artist-info (it holds the keys; Studio admins only).
 * Information only, never music:
 * - Spotify (when set up; it asks for Premium): the artist, recognised by one of their songs on Spotifree
 *   (featured artists too), and their photo.
 * - YouTube: their channel (only when a video of their song is on it): wide banner and "about" text, and
 *   without Spotify, who they are and their photo too.
 */

export interface Candidate {
  /** Spotify artist id, or YouTube channel id ("UC…") when found without Spotify. */
  id: string
  source: 'spotify' | 'youtube'
  name: string
  picture: string | null
  fans: number
  genres: string[]
  url: string
}

export interface Channel {
  id: string
  title: string
  picture: string | null
  banner: string | null
  bio: string | null
  fans: number
  url: string
}

export interface Lookup {
  /** The artist, when one of their songs says so (or the one picked). */
  sure: Candidate | null
  /** Who it might be, when it isn't sure: nothing is filled in until one is picked. */
  candidates: Candidate[]
  youtube: Channel | null
}

/** The function isn't set up yet (not deployed, or keys missing): what's missing, for the setup card. */
export class NotReady extends Error {
  missing: string[]
  constructor(missing: string[]) {
    super('artist-info not ready')
    this.missing = missing
  }
}

/** Looks the artist up. `spotifyId`: the candidate picked by hand. */
export async function lookupArtist(name: string, titles: string[] = [], spotifyId?: string): Promise<Lookup> {
  const { data, error } = await supabase!.functions.invoke('artist-info', { body: { name, titles, spotifyId } })
  if (error) {
    const context = (error as { context?: unknown }).context
    if (!navigator.onLine) throw new Error('Không có mạng.')
    // 404, or no answer at all (a function that doesn't exist answers without CORS): not deployed yet.
    if (!(context instanceof Response) || context.status === 404) throw new NotReady(['artist-info'])
    if (context.status === 403) throw new Error('Chỉ quản trị viên mới tìm được thông tin nghệ sĩ.')
    const detail = ((await context.json().catch(() => null)) as { error?: string } | null)?.error
    if (detail === 'spotify_keys') throw new NotReady(['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET'])
    if (detail === 'spotify_premium') {
      throw new Error('Spotify từ chối: tài khoản tạo app Spotify cần có Premium. Kiểm tra lại gói Premium, hoặc thêm khóa YouTube.')
    }
    throw new Error('Không tìm được thông tin lúc này, thử lại sau.')
  }
  const res = data as Lookup & { error?: string; missing?: string[] }
  if (res.error === 'missing_keys') throw new NotReady(res.missing ?? [])
  return { sure: res.sure ?? null, candidates: res.candidates ?? [], youtube: res.youtube ?? null }
}

/** A picture from the web as a file to upload, or null when it can't be had. */
export async function imageFile(url: string, name: string): Promise<File | null> {
  const res = await fetch(url).catch(() => null)
  if (!res?.ok) return null
  const blob = await res.blob()
  if (!blob.type.startsWith('image/') || blob.size < 1000) return null
  const slug = fold(name).replace(/ /g, '-') || 'artist'
  return new File([blob], `${slug}.${blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: blob.type })
}

/** "12345" → "12,3 N". */
export function fansLabel(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} Tr`
  if (n >= 1e3) return `${(n / 1e3).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} N`
  return String(n)
}
