import { create } from 'zustand'
import { usePlayer, useProgress } from '../store/player'
import { supabase } from './supabase'

/**
 * Play counts ("lượt nghe") for uploaded songs, like Spotify: a play counts
 * once a song has been listened to for 30 seconds (half of it, if shorter).
 * Skipping around doesn't add listening time; replaying counts again.
 */

/** Plays counted on this device since the catalog loaded, so numbers go up right away. */
export const usePlaysAdded = create<Record<string, number>>()(() => ({}))

/** "63.836.761" */
export const formatPlays = (n: number) => n.toLocaleString('vi-VN')

const songId = (trackId: string | null) => /^db-([0-9a-f]{8}-[0-9a-f-]{27})$/.exec(trackId ?? '')?.[1]

export function initPlayCounts() {
  if (!supabase) return
  const db = supabase
  let id: string | null = null
  let last = 0
  let listened = 0
  let counted = false

  usePlayer.subscribe((s) => {
    if (s.currentId === id) return
    id = s.currentId
    last = 0
    listened = 0
    counted = false
  })

  useProgress.subscribe((s) => {
    const t = s.currentTime
    const step = t - last
    // Back at the start (repeat, or "previous" on the same song): a new play.
    if (t < 1 && last > 5) {
      listened = 0
      counted = false
    }
    last = t
    const song = songId(id)
    if (!song || counted || !s.isPlaying || step <= 0 || step > 2) return
    listened += step
    if (listened < Math.min(30, (s.duration || 60) / 2)) return
    counted = true
    const track = id!
    void db.rpc('count_play', { song }).then(({ error }) => {
      if (!error) usePlaysAdded.setState((p) => ({ ...p, [track]: (p[track] ?? 0) + 1 }))
    })
  })
}
