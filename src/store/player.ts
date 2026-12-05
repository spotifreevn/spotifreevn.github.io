import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { findOnSpotify, onSpotifyState, spotify, spotifyReady, type SpotifyPlaybackState } from '../lib/spotify'
import type { ContextType, PlayContext, Track } from '../types'
import { useLibrary } from './library'
import { getTrack, useTrackStore } from './tracks'
import { toast } from './ui'

/** Plays local files, Creative Commons tracks and the 30-second previews. */
export const audio = new Audio()
audio.preload = 'auto'

/**
 * Which player is in charge: the audio element, or the listener's Spotify
 * account (full songs, through the Web Playback SDK) once they've connected it.
 */
let engine: 'audio' | 'spotify' = 'audio'

/** Position and length of whatever is playing, in seconds. */
export const currentTime = () => (engine === 'spotify' ? useProgress.getState().currentTime : audio.currentTime)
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
  /**
   * audio: a full free (Creative Commons) or local track;
   * preview: Apple Music's 30-second preview of a Vietnamese song;
   * spotify: the full song, through the listener's Spotify Premium account.
   */
  source: 'audio' | 'preview' | 'spotify'
}>()(() => ({
  currentTime: 0,
  duration: 0,
  isPlaying: false,
  source: 'audio',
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

/** Bumped on every load, so a slow Spotify search never starts a song that is no longer wanted. */
let loadToken = 0
/** The Spotify song loaded for the current track, and whether it has started yet. */
let spotifyUri: string | null = null
let spotifyStarted = false
let spotifyEnded = false
let lastPosition = 0

function stopAudio() {
  if (!audio.getAttribute('src')) return
  audio.pause()
  audio.removeAttribute('src')
  audio.load()
}

function load(id: string, autoplay: boolean) {
  const t = getTrack(id)
  if (!t) return
  const my = ++loadToken
  useProgress.setState({ currentTime: 0, duration: useTrackStore.getState().durations[id] ?? t.duration ?? 0 })
  updateMediaSession(id)

  if (t.preview && spotifyReady()) {
    // Vietnamese song + Spotify connected: play the full song on Spotify.
    stopAudio()
    engine = 'spotify'
    spotifyUri = null
    spotifyStarted = false
    spotifyEnded = false
    lastPosition = 0
    useProgress.setState({ source: 'spotify', isPlaying: false, duration: t.duration ?? 0 })
    findOnSpotify(t)
      .then(async (uri) => {
        if (my !== loadToken) return
        if (!uri) return playPreview(t, autoplay, 'Spotify không có bài này — đang phát đoạn nghe thử 30 giây')
        spotifyUri = uri
        if (autoplay) await startSpotify()
      })
      .catch(() => my === loadToken && playPreview(t, autoplay, 'Không phát được qua Spotify — đang phát đoạn nghe thử 30 giây'))
    return
  }

  if (engine === 'spotify') void spotify.pause()
  engine = 'audio'
  useProgress.setState({ source: t.preview && t.src === t.preview ? 'preview' : 'audio' })
  audio.src = t.src
  if (autoplay) audio.play().catch(() => {})
}

async function startSpotify() {
  if (!spotifyUri) return
  spotifyStarted = true
  try {
    await spotify.play(spotifyUri)
  } catch {
    const t = getTrack(usePlayer.getState().currentId ?? '')
    if (t) playPreview(t, true, 'Không phát được qua Spotify — đang phát đoạn nghe thử 30 giây')
  }
}

function playPreview(t: Track, autoplay: boolean, message?: string) {
  if (engine === 'spotify') void spotify.pause()
  engine = 'audio'
  if (!t.preview) {
    useProgress.setState({ isPlaying: false })
    return toast('Không phát được bài hát này')
  }
  useProgress.setState({ source: 'preview', currentTime: 0, duration: 30, isPlaying: false })
  audio.src = t.preview
  if (autoplay) audio.play().catch(() => {})
  if (message) toast(message)
}

// Spotify reports its state on changes only, so poll for the position while it plays.
let poll: ReturnType<typeof setInterval> | undefined
function setPolling(on: boolean) {
  clearInterval(poll)
  poll = on ? setInterval(() => spotify.state().then(onSpotifyPlayback), 500) : undefined
}

function onSpotifyPlayback(s: SpotifyPlaybackState | null) {
  if (engine !== 'spotify' || !s || !spotifyUri) return
  const current = s.track_window.current_track?.uri
  // The song finished: Spotify stops at position 0 and moves it to "previous".
  const finished =
    s.paused &&
    s.position === 0 &&
    spotifyStarted &&
    (s.track_window.previous_tracks.some((p) => p.uri === spotifyUri) || lastPosition > s.duration - 3000)
  if (finished) {
    if (spotifyEnded) return
    spotifyEnded = true
    setPolling(false)
    useProgress.setState({ isPlaying: false })
    usePlayer.getState().next(true)
    return
  }
  if (current !== spotifyUri) return
  lastPosition = s.position
  useProgress.setState({ isPlaying: !s.paused, currentTime: s.position / 1000, duration: s.duration / 1000 })
  setPolling(!s.paused)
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

      playContext: (ids, startIndex, context) => {
        if (!ids.length) return
        const { shuffle } = get()
        const start = startIndex ?? (shuffle ? Math.floor(Math.random() * ids.length) : 0)
        const queue = shuffle ? [ids[start], ...shuffled(ids.filter((_, i) => i !== start))] : [...ids]
        const index = shuffle ? 0 : start
        set({ baseQueue: [...ids], queue, index, currentId: queue[index], context })
        load(queue[index], true)
        if (RECENT_TYPES.includes(context.type)) useLibrary.getState().pushRecent(context)
      },

      playContextOrToggle: (ids, context) => {
        const s = get()
        if (s.currentId && s.context?.type === context.type && s.context.id === context.id) s.toggle()
        else s.playContext(ids, undefined, context)
      },

      toggle: () => {
        const { currentId } = get()
        if (!currentId) return
        if (engine === 'spotify') {
          if (!spotifyStarted) void startSpotify()
          else if (useProgress.getState().isPlaying) void spotify.pause()
          else void spotify.resume()
          return
        }
        if (!audio.src) load(currentId, true)
        else if (audio.paused) audio.play().catch(() => {})
        else audio.pause()
      },

      next: (auto = false) => {
        const s = get()
        if (auto && s.repeat === 'one') {
          if (engine === 'spotify') {
            spotifyEnded = false
            void startSpotify()
          } else {
            audio.currentTime = 0
            audio.play().catch(() => {})
          }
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
        if (engine === 'spotify') void spotify.seek(seconds)
        else audio.currentTime = seconds
        useProgress.setState({ currentTime: seconds })
      },

      setVolume: (v) => {
        audio.volume = v
        audio.muted = false
        void spotify.setVolume(v)
        set({ volume: v, muted: false })
      },

      toggleMute: () => {
        const muted = !get().muted
        audio.muted = muted
        void spotify.setVolume(muted ? 0 : get().volume)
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

      addToQueue: (id) => set((s) => ({ userQueue: [...s.userQueue, id] })),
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
  onSpotifyState(onSpotifyPlayback)

  // Restore the last track (paused), like Spotify does on launch.
  const last = s.currentId ? getTrack(s.currentId) : undefined
  if (last) {
    load(last.id, false)
  } else if (s.currentId) {
    usePlayer.setState({ currentId: null })
  }

  audio.addEventListener('timeupdate', () => useProgress.setState({ currentTime: audio.currentTime }))
  audio.addEventListener('loadedmetadata', () => {
    if (!isFinite(audio.duration)) return
    useProgress.setState({ duration: audio.duration })
    const id = usePlayer.getState().currentId
    if (id && useProgress.getState().source === 'audio') useTrackStore.getState().setDuration(id, audio.duration)
    else if (useProgress.getState().source === 'preview') useProgress.setState({ duration: audio.duration })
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
