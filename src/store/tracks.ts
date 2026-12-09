import { useMemo } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { catalogTrackById } from '../data/catalog'
import type { Track } from '../types'

interface TracksState {
  /** Tracks the user added from their own computer (stored in IndexedDB). */
  local: Track[]
  /** Track durations in seconds, measured from the audio files and cached. */
  durations: Record<string, number>
  /** Spotify songs that were queued or liked here (id "sp:…"), so the player and the library can show them. */
  spotify: Record<string, Track>
  setLocal: (local: Track[]) => void
  addSpotify: (list: Track[]) => void
  setDuration: (id: string, seconds: number) => void
}

const SPOTIFY_KEEP = 1500

export const useTrackStore = create<TracksState>()(
  persist(
    (set) => ({
      local: [],
      durations: {},
      spotify: {},
      setLocal: (local) => set({ local }),
      addSpotify: (list) =>
        set((s) => {
          const spotify = { ...s.spotify }
          for (const tk of list) {
            delete spotify[tk.id]
            spotify[tk.id] = tk
          }
          // Keep the most recent ones (oldest first in the object).
          const keys = Object.keys(spotify)
          for (const k of keys.slice(0, Math.max(0, keys.length - SPOTIFY_KEEP))) delete spotify[k]
          return { spotify }
        }),
      setDuration: (id, seconds) => set((s) => ({ durations: { ...s.durations, [id]: seconds } })),
    }),
    { name: 'spotifree-tracks', partialize: (s) => ({ durations: s.durations, spotify: s.spotify }) },
  ),
)

export function getTrack(id: string): Track | undefined {
  const s = useTrackStore.getState()
  return catalogTrackById[id] ?? s.spotify[id] ?? s.local.find((t) => t.id === id)
}

export function useTrack(id: string | null | undefined) {
  const local = useTrackStore((s) => s.local)
  const spotify = useTrackStore((s) => (id ? s.spotify[id] : undefined))
  if (!id) return undefined
  return catalogTrackById[id] ?? spotify ?? local.find((t) => t.id === id)
}

export function useTracks(ids: string[]) {
  const local = useTrackStore((s) => s.local)
  const spotify = useTrackStore((s) => s.spotify)
  return useMemo(() => {
    const localById = new Map(local.map((t) => [t.id, t]))
    return ids.map((id) => catalogTrackById[id] ?? spotify[id] ?? localById.get(id)).filter((t): t is Track => !!t)
  }, [ids, local, spotify])
}

export function useDuration(id: string) {
  const measured = useTrackStore((s) => s.durations[id])
  const spotify = useTrackStore((s) => s.spotify[id]?.duration)
  return measured ?? catalogTrackById[id]?.duration ?? spotify
}

// ---- Duration probing: read metadata of a few files at a time ----
const pending = new Set<string>()
const waiting: Track[] = []
let active = 0

export function ensureDurations(list: Track[]) {
  const { durations } = useTrackStore.getState()
  for (const t of list) {
    if (t.duration || !t.src || durations[t.id] || pending.has(t.id)) continue
    pending.add(t.id)
    waiting.push(t)
  }
  pump()
}

function pump() {
  while (active < 3 && waiting.length) {
    const t = waiting.shift()!
    active++
    const a = new Audio()
    a.preload = 'metadata'
    const done = () => {
      a.onloadedmetadata = null
      a.onerror = null
      a.removeAttribute('src')
      active--
      pump()
    }
    a.onloadedmetadata = () => {
      if (isFinite(a.duration)) useTrackStore.getState().setDuration(t.id, a.duration)
      done()
    }
    a.onerror = () => {
      pending.delete(t.id)
      done()
    }
    a.src = t.src
  }
}
