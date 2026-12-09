import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config'

/** Supabase client, or null when the project isn't configured yet. */
export const supabase: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? // PKCE: Google sends the listener back with a one-time code (?code=…), not tokens in the address.
      createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { flowType: 'pkce' } })
    : null

export interface DbArtist {
  id: string
  name: string
  image_url: string | null
  image_path: string | null
  /** Columns added later: missing until setup.sql has been run again. */
  banner_url?: string | null
  banner_path?: string | null
  bio?: string | null
  verified?: boolean
  created_at: string
}
export interface DbAlbum {
  id: string
  title: string
  artist_id: string
  cover_url: string | null
  cover_path: string | null
  year: number | null
  genre: string | null
  /** 'Album' | 'EP' | 'Đĩa đơn'; missing before the column was added. */
  type?: string | null
  created_at: string
}
export interface DbSong {
  id: string
  title: string
  /** Every genre, main one first (genre stays the main one). Missing until setup.sql has been run again. */
  genres?: string[] | null
  /** When the AI last sorted it into genres (Studio → Thể loại bằng AI). */
  genres_ai_at?: string | null
  album_id: string | null
  audio_url: string
  audio_path: string
  cover_url: string | null
  cover_path: string | null
  duration: number | null
  year: number | null
  genre: string | null
  track_number: number | null
  /** Play count ("lượt nghe"); missing before the column was added. */
  plays?: number
  /** Music analysis (see lib/analysis); missing before the column was added. */
  analysis?: unknown
  /** Nội dung nhạy cảm (E); missing before features.sql was run. */
  explicit?: boolean
  created_at: string
}
export interface DbSongArtist {
  song_id: string
  artist_id: string
  position: number
}
