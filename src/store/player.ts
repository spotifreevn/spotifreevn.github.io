import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { isExternal, openExternal, spotifyContextUrl, spotifyTrackUrl } from '../lib/external'
import type { ContextType, PlayContext } from '../types'
import { useLibrary } from './library'
import { getTrack, useTrackStore } from './tracks'
import { toast } from './ui'

/** The single audio element that plays everything: free (Creative Commons) and local tracks. */
export const audio = new Audio()
audio.preload = 'auto'

/** Position and length of whatever is playing, in seconds. */
export const currentTime = () => audio.currentTime
export const currentDuration = () => useProgress.getState().duration

export type RepeatMode = 'off' | 'all' | 'one'

interface PlayerState {
  /** Play order (shuffled when shuffle is on). */
  queue: string[]
  /** The context's original order. */
  baseQueue: string[]
  index: number
  /** Tracks added with "Thêm vào hàng đợi"; they play before the queue continues. */
  userQueue: string[]
  currentId: string | null
  context: PlayContext | null
  shuffle: boolean
  repeat: RepeatMode
  volume: number
  muted: boolean

  playContext: (ids: string[], startIndex: number | undefined, context: PlayContext) => void
  playContextOrToggle: (ids: string[], context: PlayContext) => void
  toggle: () => void
  next: (auto?: boolean) => void
  prev: () => void
  seek: (seconds: number) => void
  setVolume: (v: number) => void
  toggleMute: () => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  addToQueue: (id: string) => void
  removeFromUserQueue: (i: number) => void
  clearUserQueue: () => void
  jumpTo: (index: number) => void
  playFromUserQueue: (i: number) => void
}

/** Fast-changing playback state, kept out of the persisted store. */
export const useProgress = create<{
  currentTime: number
  duration: number
  isPlaying: boolean
}>()(() => ({
  currentTime: 0,
  duration: 0,
  isPlaying: false,
}))

const RECENT_TYPES: ContextType[] = ['album', 'artist', 'playlist', 'liked', 'local', 'genre']

function shuffled<T>(arr: T[]) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function load(id: string, autoplay: boolean) {
  const t = getTrack(id)
  if (!t || isExternal(t)) return
  useProgress.setState({ currentTime: 0, duration: useTrackStore.getState().durations[id] ?? t.duration ?? 0 })
  audio.src = t.src
  if (autoplay) audio.play().catch(() => {})
  updateMediaSession(id)
}

export const usePlayer = create<PlayerState>()(
  persist(
    (set, get) => ({
      queue: [],
      baseQueue: [],
      index: -1,
      userQueue: [],
      currentId: null,
      context: null,
      shuffle: false,
      repeat: 'off',
      volume: 0.7,
      muted: false,

      playContext: (allIds, startIndex, context) => {
        if (!allIds.length) return
        const remember = () => RECENT_TYPES.includes(context.type) && useLibrary.getState().pushRecent(context)

        // Vietnamese songs open in Spotify (full song with lyrics, free with ads).
        const clicked = startIndex !== undefined ? getTrack(allIds[startIndex]) : undefined
        if (clicked && isExternal(clicked)) {
          openExternal(spotifyTrackUrl(clicked))
          return void remember()
        }
        const ids = allIds.filter((id) => !isExternal(getTrack(id)))
        if (!ids.length) {
          openExternal(spotifyContextUrl(context, getTrack(allIds[0])))
          return void remember()
        }
        if (startIndex !== undefined) startIndex = Math.max(0, ids.indexOf(allIds[startIndex]))

        const { shuffle } = get()
        const start = startIndex ?? (shuffle ? Math.floor(Math.random() * ids.length) : 0)
        const queue = shuffle ? [ids[start], ...shuffled(ids.filter((_, i) => i !== start))] : [...ids]
        const index = shuffle ? 0 : start
        set({ baseQueue: [...ids], queue, index, currentId: queue[index], context })
        load(queue[index], true)
        remember()
      },

      playContextOrToggle: (ids, context) => {
        const s = get()
        if (s.currentId && s.context?.type === context.type && s.context.id === context.id) s.toggle()
        else s.playContext(ids, undefined, context)
      },

      toggle: () => {
        const { currentId } = get()
        if (!currentId) return
        if (!audio.src) load(currentId, true)
        else if (audio.paused) audio.play().catch(() => {})
        else audio.pause()
      },

      next: (auto = false) => {
        const s = get()
        if (auto && s.repeat === 'one') {
          audio.currentTime = 0
          audio.play().catch(() => {})
          return
        }
        if (s.userQueue.length) {
          const [id, ...rest] = s.userQueue
          set({ userQueue: rest, currentId: id })
          load(id, true)
          return
        }
        if (!s.queue.length) return
        const index = s.index + 1
        if (index >= s.queue.length) {
          // End of the context: wrap around, and only keep playing when repeat is on.
          set({ index: 0, currentId: s.queue[0] })
          load(s.queue[0], s.repeat !== 'off')
          return
        }
        set({ index, currentId: s.queue[index] })
        load(s.queue[index], true)
      },

      prev: () => {
        const s = get()
        if (currentTime() > 3) {
          get().seek(0)
          return
        }
        // Playing an item from the user queue: go back to where the context was.
        if (s.currentId !== s.queue[s.index] && s.queue[s.index]) {
          set({ currentId: s.queue[s.index] })
          load(s.queue[s.index], true)
          return
        }
        if (s.index <= 0) {
          get().seek(0)
          return
        }
        const index = s.index - 1
        set({ index, currentId: s.queue[index] })
        load(s.queue[index], true)
      },

      seek: (seconds) => {
        audio.currentTime = seconds
        useProgress.setState({ currentTime: seconds })
      },

      setVolume: (v) => {
        audio.volume = v
        audio.muted = false
        set({ volume: v, muted: false })
      },

      toggleMute: () => {
        const muted = !get().muted
        audio.muted = muted
        set({ muted })
      },

      toggleShuffle: () => {
        const s = get()
        const shuffle = !s.shuffle
        if (!s.queue.length) return set({ shuffle })
        const cur = s.queue[s.index]
        if (shuffle) {
          const at = s.baseQueue.indexOf(cur)
          const rest = s.baseQueue.filter((_, i) => i !== at)
          set({ shuffle, queue: [cur, ...shuffled(rest)], index: 0 })
        } else {
          set({ shuffle, queue: [...s.baseQueue], index: Math.max(0, s.baseQueue.indexOf(cur)) })
        }
      },

      cycleRepeat: () => set((s) => ({ repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off' })),

      addToQueue: (id) => {
        if (isExternal(getTrack(id))) return toast('Bài hát Việt mở trong Spotify, không thêm vào hàng đợi được')
        set((s) => ({ userQueue: [...s.userQueue, id] }))
      },
      removeFromUserQueue: (i) => set((s) => ({ userQueue: s.userQueue.filter((_, j) => j !== i) })),
      clearUserQueue: () => set({ userQueue: [] }),

      jumpTo: (index) => {
        const id = get().queue[index]
        if (!id) return
        set({ index, currentId: id })
        load(id, true)
      },

      playFromUserQueue: (i) => {
        const s = get()
        const id = s.userQueue[i]
        if (!id) return
        set({ userQueue: s.userQueue.slice(i + 1), currentId: id })
        load(id, true)
      },
    }),
    {
      name: 'spotifree-player',
      partialize: (s) => ({
        queue: s.queue,
        baseQueue: s.baseQueue,
        index: s.index,
        userQueue: s.userQueue,
        currentId: s.currentId,
        context: s.context,
        shuffle: s.shuffle,
        repeat: s.repeat,
        volume: s.volume,
        muted: s.muted,
      }),
    },
  ),
)

/** Next track that will play, for "Tiếp theo" displays. */
export function useUpNext() {
  return usePlayer((s) => s.userQueue[0] ?? s.queue[s.index + 1] ?? (s.repeat === 'all' ? s.queue[0] : undefined))
}

/** Whether the given context is the one loaded / currently playing. */
export function useContextState(type: ContextType, id: string) {
  const active = usePlayer((s) => s.context?.type === type && s.context.id === id && !!s.currentId)
  const isPlaying = useProgress((s) => s.isPlaying)
  return { active, playing: active && isPlaying }
}

function updateMediaSession(id: string) {
  if (!('mediaSession' in navigator)) return
  const t = getTrack(id)
  if (!t) return
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artistName,
    album: t.albumTitle ?? '',
  })
}

/** Wire the audio element to the stores. Call once, after local tracks are loaded. */
export function initAudio() {
  const s = usePlayer.getState()
  audio.volume = s.volume
  audio.muted = s.muted

  // Restore the last track (paused), like Spotify does on launch.
  const last = s.currentId ? getTrack(s.currentId) : undefined
  if (last && !isExternal(last)) {
    load(last.id, false)
  } else if (s.currentId) {
    usePlayer.setState({ currentId: null })
  }

  audio.addEventListener('timeupdate', () => useProgress.setState({ currentTime: audio.currentTime }))
  audio.addEventListener('loadedmetadata', () => {
    if (!isFinite(audio.duration)) return
    useProgress.setState({ duration: audio.duration })
    const id = usePlayer.getState().currentId
    if (id) useTrackStore.getState().setDuration(id, audio.duration)
  })
  audio.addEventListener('play', () => useProgress.setState({ isPlaying: true }))
  audio.addEventListener('pause', () => useProgress.setState({ isPlaying: false }))
  audio.addEventListener('ended', () => usePlayer.getState().next(true))
  audio.addEventListener('error', () => {
    if (audio.getAttribute('src')) toast('Không phát được bài hát này. Kiểm tra kết nối mạng.')
  })

  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession
    ms.setActionHandler('play', () => usePlayer.getState().toggle())
    ms.setActionHandler('pause', () => usePlayer.getState().toggle())
    ms.setActionHandler('previoustrack', () => usePlayer.getState().prev())
    ms.setActionHandler('nexttrack', () => usePlayer.getState().next())
    ms.setActionHandler('seekto', (d) => {
      if (d.seekTime != null) usePlayer.getState().seek(d.seekTime)
    })
  }
}
