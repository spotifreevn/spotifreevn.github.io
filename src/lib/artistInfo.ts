import { fold } from './songMatch'
import { supabase } from './supabase'

/**
 * Studio → Nghệ sĩ: who an artist is and what they look like, from Spotify and YouTube's official APIs,
 * through the Supabase function supabase/functions/artist-info (it holds the keys; Studio admins only).
 * Information only, never music. Studio asks Spotify only (the user chose no YouTube): the artist, recognised by
 * one of their songs on Spotifree (featured artists too), and their photo. Spotify's API has no "about" text.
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
  /** Why nothing came from YouTube: no key, today's quota used up, or the key / API not working. */
  youtubeIssue: 'off' | 'quota' | 'key' | null
  /** The function's version: missing on the first one, which doesn't tell why YouTube gave nothing. */
  v?: number
}

/** The function isn't set up yet (not deployed, or keys missing): what's missing, for the setup card. */
export class NotReady extends Error {
  missing: string[]
  constructor(missing: string[]) {
    super('artist-info not ready')
    this.missing = missing
  }
}

/** Looks the artist up on Spotify only (the user's choice: no YouTube). `spotifyId`: the candidate picked by hand. */
export async function lookupArtist(name: string, titles: string[] = [], spotifyId?: string): Promise<Lookup> {
  const { data, error } = await supabase!.functions.invoke('artist-info', { body: { name, titles, spotifyId, youtube: false } })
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
  return {
    sure: res.sure ?? null,
    candidates: res.candidates ?? [],
    youtube: res.youtube ?? null,
    youtubeIssue: res.youtubeIssue ?? null,
    v: res.v,
  }
}

/** Why nothing new could be filled for this artist, in Vietnamese. */
export function whyNothing(missingPhoto: boolean, look: Lookup): string {
  return missingPhoto && !look.sure?.picture ? 'Đã nhận ra. Spotify chưa có ảnh của nghệ sĩ này.' : 'Đã nhận ra, không có gì mới để điền'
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

/**
 * What a picture looks like, as 64 bits (difference hash of its centre square): the same photo saved again or
 * resized gives (nearly) the same bits, another photo gives very different ones. Null when it can't be read.
 */
export async function pictureHash(url: string): Promise<bigint | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const bmp = await createImageBitmap(await res.blob())
    const side = Math.min(bmp.width, bmp.height)
    // Drawn at 72×64 first and averaged in 8×8 blocks: a straight shrink to 9×8 would only sample a few pixels.
    const c = document.createElement('canvas')
    c.width = 72
    c.height = 64
    const x = c.getContext('2d', { willReadFrequently: true })!
    x.imageSmoothingQuality = 'high'
    x.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 72, 64)
    bmp.close()
    const d = x.getImageData(0, 0, 72, 64).data
    const cell = (cx: number, cy: number) => {
      let sum = 0
      for (let y = cy * 8; y < cy * 8 + 8; y++)
        for (let i = cx * 8; i < cx * 8 + 8; i++) {
          const p = (y * 72 + i) * 4
          sum += d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114
        }
      return sum
    }
    let h = 0n
    for (let cy = 0; cy < 8; cy++) for (let cx = 0; cx < 8; cx++) h = (h << 1n) | (cell(cx, cy) > cell(cx + 1, cy) ? 1n : 0n)
    return h
  } catch {
    return null
  }
}

/** How many of the 64 bits differ: 0–10 the same photo, 20+ another one. */
export function hashDistance(a: bigint, b: bigint) {
  let x = a ^ b
  let n = 0
  while (x) {
    n += Number(x & 1n)
    x >>= 1n
  }
  return n
}
