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
  setLocal: (local: Track[]) => void
  setDuration: (id: string, seconds: number) => void
  /** Songs from the synced catalog put in the queue (Apple Music), kept so the queue survives a reload. */
  remote: Record<string, Track>
  addRemote: (list: Track[]) => void
}

/** How many catalog songs to remember. */
const REMOTE_MAX = 400

export const useTrackStore = create<TracksState>()(
  persist(
    (set) => ({
      local: [],
      durations: {},
      setLocal: (local) => set({ local }),
      setDuration: (id, seconds) => set((s) => ({ durations: { ...s.durations, [id]: seconds } })),
      remote: {},
      addRemote: (list) =>
        set((s) => {
          const next = { ...s.remote }
          for (const t of list) {
            delete next[t.id]
            next[t.id] = t
          }
          const keys = Object.keys(next)
          for (const k of keys.slice(0, Math.max(0, keys.length - REMOTE_MAX))) delete next[k]
          return { remote: next }
        }),
    }),
    { name: 'spotifree-tracks', partialize: (s) => ({ durations: s.durations, remote: s.remote }) },
  ),
)

export function getTrack(id: string): Track | undefined {
  const s = useTrackStore.getState()
  return catalogTrackById[id] ?? s.remote[id] ?? s.local.find((t) => t.id === id)
}

export function useTrack(id: string | null | undefined) {
  const local = useTrackStore((s) => s.local)
  const remote = useTrackStore((s) => (id ? s.remote[id] : undefined))
  if (!id) return undefined
  return catalogTrackById[id] ?? remote ?? local.find((t) => t.id === id)
}

export function useTracks(ids: string[]) {
  const local = useTrackStore((s) => s.local)
  const remote = useTrackStore((s) => s.remote)
  return useMemo(() => {
    const localById = new Map(local.map((t) => [t.id, t]))
    return ids.map((id) => catalogTrackById[id] ?? remote[id] ?? localById.get(id)).filter((t): t is Track => !!t)
  }, [ids, local, remote])
}

export function useDuration(id: string) {
  const measured = useTrackStore((s) => s.durations[id])
  const remote = useTrackStore((s) => s.remote[id]?.duration)
  return measured ?? catalogTrackById[id]?.duration ?? remote
}

// ---- Duration probing: read metadata of a few files at a time ----
const pending = new Set<string>()
const waiting: Track[] = []
let active = 0

export function ensureDurations(list: Track[]) {
  const { durations } = useTrackStore.getState()
  for (const t of list) {
    if (t.duration || t.youtubeId || !t.src || durations[t.id] || pending.has(t.id)) continue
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
