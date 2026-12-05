import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config'

/** Supabase client, or null when the project isn't configured yet. */
export const supabase: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_ANON_KEY ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null

export interface DbArtist {
  id: string
  name: string
  kind: 'solo' | 'group' | 'band'
  image_url: string | null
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
  created_at: string
}
export interface DbSong {
  id: string
  title: string
  album_id: string | null
  audio_url: string
  audio_path: string
  cover_url: string | null
  cover_path: string | null
  duration: number | null
  year: number | null
  genre: string | null
  track_number: number | null
  created_at: string
}
export interface DbSongArtist {
  song_id: string
  artist_id: string
  position: number
}

export const KIND_LABEL: Record<DbArtist['kind'], string> = {
  solo: 'Nghệ sĩ',
  group: 'Nhóm nhạc',
  band: 'Ban nhạc',
}
