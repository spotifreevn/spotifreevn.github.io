import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { albumById, tracks as catalogTracks } from '../data/catalog'
import { useLibrary } from '../store/library'
import { useSettings } from '../store/settings'
import { getTrack } from '../store/tracks'
import type { Track } from '../types'

/**
 * Smart transitions, part 2: the listener's taste, learnt on this device. A song
 * listened to the end counts for it (and its artists and genre); a song skipped
 * in its first seconds counts against. Likes and followed artists count too.
 * Nothing leaves the device.
 */

interface Stat {
  /** Listened through (or nearly). */
  done: number
  /** Skipped early. */
  skip: number
  last: number
}

export const useTaste = create<{ tracks: Record<string, Stat> }>()(persist(() => ({ tracks: {} }), { name: 'spotifree-taste' }))

/** Called when a song stops being the current one, with how far it got. */
export function recordListen(id: string, time: number, duration: number) {
  if (!id || !duration || useSettings.getState().privateSession) return
  const part = time / duration
  const done = part >= 0.6 || duration - time < 20
  const skip = !done && time < 30 && part < 0.4
  if (!done && !skip) return
  useTaste.setState((s) => {
    const cur = s.tracks[id] ?? { done: 0, skip: 0, last: 0 }
    return {
      tracks: { ...s.tracks, [id]: { done: cur.done + (done ? 1 : 0), skip: cur.skip + (skip ? 1 : 0), last: Date.now() } },
    }
  })
}

const artistsOf = (t: Track) => t.artistIds ?? [t.artistId]
const genreOf = (t: Track) => (t.albumId ? albumById[t.albumId]?.genre : undefined)

export interface TasteProfile {
  /** -1…1 for a candidate song: how much this listener is likely to enjoy it. */
  score: (t: Track) => number
}

/** Build the listener's profile once per pick (cheap: a pass over likes and history). */
export function tasteProfile(): TasteProfile {
  const artist = new Map<string, number>()
  const genre = new Map<string, number>()
  const bump = (m: Map<string, number>, k: string | undefined, v: number) => k && m.set(k, (m.get(k) ?? 0) + v)
  const { liked, followedArtists, savedAlbums } = useLibrary.getState()
  const likedIds = new Set(liked.map((l) => l.id))
  for (const l of liked) {
    const t = getTrack(l.id)
    if (!t) continue
    for (const a of artistsOf(t)) bump(artist, a, 1)
    bump(genre, genreOf(t), 0.5)
  }
  for (const a of followedArtists) bump(artist, a, 2)
  for (const al of savedAlbums) bump(genre, albumById[al]?.genre, 0.5)
  const stats = useTaste.getState().tracks
  for (const [id, s] of Object.entries(stats)) {
    const t = getTrack(id)
    if (!t) continue
    const v = 0.5 * s.done - 0.7 * s.skip
    for (const a of artistsOf(t)) bump(artist, a, v)
    bump(genre, genreOf(t), v * 0.4)
  }
  return {
    score: (t) => {
      const s = stats[t.id]
      const own = s ? Math.min(0.6, 0.2 * s.done) - 0.5 * s.skip : 0
      const a = Math.max(...artistsOf(t).map((x) => artist.get(x) ?? 0))
      const g = genre.get(genreOf(t) ?? '') ?? 0
      const like = likedIds.has(t.id) ? 0.4 : 0
      return Math.tanh(own + like + 0.35 * a + 0.2 * g)
    },
  }
}

/** Playable songs from the catalog (uploads, Creative Commons, music videos). */
export const playableTracks = () => catalogTracks.filter((t) => t.src || t.youtubeId)
export { artistsOf, genreOf }
