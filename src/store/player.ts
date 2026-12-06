import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ContextType, PlayContext } from '../types'
import { yt, YTState } from '../lib/youtube'
import type { Track } from '../types'
import { useLibrary } from './library'
import { getTrack, useTrackStore } from './tracks'
import { toast, useUi } from './ui'
import { useAuth } from './auth'
import { useSettings } from './settings'
import { supabase } from '../lib/supabase'
import { currentPath, navigateTo } from '../lib/nav'
import { canSetVolume } from '../lib/platform'
import { albumById, tracks as catalogTracks } from '../data/catalog'

/** Plays local files, Creative Commons tracks and 30-second previews. */
export const audio = new Audio()
audio.preload = 'auto'

/**
 * Which player is in charge: the audio element, or the embedded YouTube player
 * for songs that play from their official music video.
 */
let engine: 'audio' | 'yt' = 'audio'

/** Position and length of whatever is playing, in seconds. */
export const currentTime = () => (engine === 'yt' ? yt.time() : audio.currentTime)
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
  /** Where Tự động phát's songs start in the queue, once the list has run out. */
  autoFrom: number | null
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
  /** youtube: the music video; preview: Apple Music's 30-second preview, used when the video can't play here. */
  source: 'audio' | 'youtube' | 'preview'
  /** Asked YouTube to play, but the song hasn't started yet — usually because YouTube is showing an ad. */
  waitingForYouTube: boolean
}>()(() => ({
  currentTime: 0,
  duration: 0,
  isPlaying: false,
  source: 'audio',
  waitingForYouTube: false,
}))

let waitTimer: ReturnType<typeof setTimeout> | undefined
/** After asking YouTube to play, flag it if the song still hasn't started a moment later. */
function expectYouTube() {
  clearTimeout(waitTimer)
  useProgress.setState({ waitingForYouTube: false })
  waitTimer = setTimeout(() => {
    if (engine === 'yt' && !useProgress.getState().isPlaying) useProgress.setState({ waitingForYouTube: true })
  }, 2500)
}
function stopWaiting() {
  clearTimeout(waitTimer)
  if (useProgress.getState().waitingForYouTube) useProgress.setState({ waitingForYouTube: false })
}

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
  if (!t) return
  const fadeIn = handingOver
  handingOver = false
  fadedFrom = ''
  if (!fadeIn || t.youtubeId) stopFade()
  useProgress.setState({ currentTime: 0, duration: useTrackStore.getState().durations[id] ?? t.duration ?? 0 })
  if (t.youtubeId) {
    if (audio.getAttribute('src')) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    engine = 'yt'
    useProgress.setState({ source: 'youtube', isPlaying: false })
    if (autoplay) expectYouTube()
    else stopWaiting()
    yt.load(t.youtubeId, autoplay).catch(() => playPreview(t, autoplay))
  } else {
    stopWaiting()
    if (engine === 'yt') yt.stop()
    engine = 'audio'
    useProgress.setState({ source: 'audio' })
    audio.src = t.src
    if (fadeIn) startFadeIn()
    if (autoplay) audio.play().catch(() => {})
  }
  updateMediaSession(id)
}

// ---------- Chuyển bài mượt (crossfade) ----------
// A few seconds before a song ends, its last seconds move to a second, temporary
// audio element that fades out, while the main element starts the next song and
// fades it in. The main element stays the one the rest of the app follows.

/** The old song fading out, while a crossfade is under way. */
let tail: HTMLAudioElement | null = null
let fadeTimer: ReturnType<typeof setInterval> | undefined
/** The next load() comes from a crossfade and should fade in. */
let handingOver = false
/** The song a crossfade started from, so it starts only once per song. */
let fadedFrom = ''

const userVolume = () => usePlayer.getState().volume

/** End any crossfade at once: the old song stops, the new one plays at full volume. */
function stopFade() {
  clearInterval(fadeTimer)
  fadeTimer = undefined
  if (tail) {
    tail.pause()
    tail.removeAttribute('src')
    tail.load()
    tail = null
  }
  if (canSetVolume) audio.volume = userVolume()
}

function startFadeIn() {
  const seconds = Math.max(1, useSettings.getState().crossfade)
  const start = performance.now()
  audio.volume = 0
  clearInterval(fadeTimer)
  fadeTimer = setInterval(() => {
    const p = Math.min(1, (performance.now() - start) / (seconds * 1000))
    const v = userVolume()
    // Equal-power curves: the overall loudness stays even through the overlap.
    audio.volume = v * Math.sin((p * Math.PI) / 2)
    if (tail) {
      tail.muted = audio.muted
      tail.volume = v * Math.cos((p * Math.PI) / 2)
    }
    if (p >= 1) stopFade()
  }, 50)
}

/** Whether, after this song, something will play on its own (and isn't this same song again). */
function continuesAfter() {
  const s = usePlayer.getState()
  if (s.repeat === 'one') return false
  return s.userQueue.length > 0 || s.index + 1 < s.queue.length || s.repeat === 'all' || useSettings.getState().autoplay
}

/** Called as the song plays: start the crossfade when it's this close to the end. */
function maybeCrossfade() {
  const seconds = useSettings.getState().crossfade
  if (!seconds || !canSetVolume || engine !== 'audio' || audio.paused || tail) return
  if (useProgress.getState().source !== 'audio') return
  const d = audio.duration
  if (!isFinite(d) || d < seconds * 2 + 2 || d - audio.currentTime > seconds) return
  const from = audio.currentSrc || audio.src
  if (fadedFrom === from || !continuesAfter()) return
  fadedFrom = from

  const old = new Audio(from)
  old.preload = 'auto'
  old.muted = audio.muted
  old.volume = audio.volume
  old.currentTime = audio.currentTime
  tail = old
  let done = false
  const handOver = () => {
    if (done) return
    done = true
    // Already moved on (the song ended first, or the listener skipped): just drop the copy.
    if (tail !== old || (audio.currentSrc || audio.src) !== from || audio.paused) {
      if (tail === old) stopFade()
      return
    }
    old.currentTime = audio.currentTime
    handingOver = true
    usePlayer.getState().next(true)
    handingOver = false
    // Nothing new was loaded after all: don't leave the copy playing.
    if (!fadeTimer) stopFade()
  }
  old.addEventListener('playing', handOver, { once: true })
  setTimeout(handOver, 1500)
  old.play().catch(handOver)
}

/** The video can't play here (embedding turned off, blocked network…): play the 30-second preview instead. */
function playPreview(t: Track, autoplay: boolean) {
  stopWaiting()
  yt.stop()
  stopPolling()
  engine = 'audio'
  if (t.preview) {
    useProgress.setState({ source: 'preview', currentTime: 0, duration: 30, isPlaying: false })
    audio.src = t.preview
    if (autoplay) audio.play().catch(() => {})
    toast('Video không phát được ở đây — đang phát đoạn nghe thử 30 giây')
  } else {
    useProgress.setState({ source: 'audio', isPlaying: false })
    toast('Không phát được bài hát này')
  }
}

let poll: ReturnType<typeof setInterval> | undefined
function startPolling() {
  stopPolling()
  poll = setInterval(() => useProgress.setState({ currentTime: yt.time() }), 250)
}
function stopPolling() {
  clearInterval(poll)
  poll = undefined
}

function onYouTubeState(state: number) {
  if (engine !== 'yt') return
  // Only the song itself starting (or ending) clears the notice; YouTube reports other states during ads.
  if (state === YTState.PLAYING || state === YTState.ENDED) stopWaiting()
  if (state === YTState.PLAYING) {
    // Captions show by default; keep them off if the listener turned lyrics off.
    if (!useUi.getState().lyrics) yt.setCaptions(false)
    useProgress.setState({ isPlaying: true, currentTime: yt.time() })
    startPolling()
    const d = yt.duration()
    const id = usePlayer.getState().currentId
    if (d > 0) {
      useProgress.setState({ duration: d })
      if (id) useTrackStore.getState().setDuration(id, d)
    }
  } else if (state === YTState.ENDED) {
    stopPolling()
    useProgress.setState({ isPlaying: false })
    usePlayer.getState().next(true)
  } else if (state === YTState.PAUSED || state === YTState.CUED) {
    stopPolling()
    useProgress.setState({ isPlaying: false, currentTime: yt.time() })
  }
}

/**
 * Only members listen: a guest who presses play is taken to the sign-up page
 * (and comes back to the same page afterwards). Browsing stays open to everyone.
 */
function canPlay() {
  if (!supabase) return true
  const { ready, user } = useAuth.getState()
  if (user) return true
  if (ready) askToSignUp()
  return false
}

export function askToSignUp() {
  const from = currentPath()
  if (from === '/signup' || from === '/login') return
  navigateTo('/signup', { state: { from, reason: 'play' } })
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
      autoFrom: null,
      shuffle: false,
      repeat: 'off',
      volume: 0.7,
      muted: false,

      playContext: (ids, startIndex, context) => {
        if (!ids.length || !canPlay()) return
        const { shuffle } = get()
        const start = startIndex ?? (shuffle ? Math.floor(Math.random() * ids.length) : 0)
        const queue = shuffle ? [ids[start], ...shuffled(ids.filter((_, i) => i !== start))] : [...ids]
        const index = shuffle ? 0 : start
        set({ baseQueue: [...ids], queue, index, currentId: queue[index], context, autoFrom: null })
        load(queue[index], true)
        if (RECENT_TYPES.includes(context.type) && !useSettings.getState().privateSession) useLibrary.getState().pushRecent(context)
      },

      playContextOrToggle: (ids, context) => {
        const s = get()
        if (s.currentId && s.context?.type === context.type && s.context.id === context.id) s.toggle()
        else s.playContext(ids, undefined, context)
      },

      toggle: () => {
        const { currentId } = get()
        if (!currentId) return
        // Pausing is always allowed; starting needs an account.
        if (!useProgress.getState().isPlaying && !useProgress.getState().waitingForYouTube && !canPlay()) return
        if (engine === 'yt') {
          if (!yt.has(getTrack(currentId)?.youtubeId)) return load(currentId, true)
          const st = yt.state()
          if (st === YTState.PLAYING || st === YTState.BUFFERING) {
            stopWaiting()
            yt.pause()
          } else {
            expectYouTube()
            yt.play()
          }
          return
        }
        if (!audio.src) load(currentId, true)
        else if (audio.paused) audio.play().catch(() => {})
        else audio.pause()
      },

      next: (auto = false) => {
        if (!auto && !canPlay()) return
        const s = get()
        if (auto && s.repeat === 'one') {
          if (engine === 'yt') {
            yt.seek(0)
            yt.play()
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
          // Tự động phát: the list is over, so carry on with similar songs instead of stopping.
          if (auto && s.repeat === 'off' && useSettings.getState().autoplay) {
            const more = similarTracks(s.queue)
            if (more.length) {
              set({
                queue: [...s.queue, ...more],
                baseQueue: [...s.baseQueue, ...more],
                index,
                currentId: more[0],
                autoFrom: s.autoFrom ?? index,
              })
              load(more[0], true)
              toast('Hết danh sách: đang tự động phát các bài tương tự')
              return
            }
          }
          // Otherwise wrap around, and only keep playing when repeat is on.
          set({ index: 0, currentId: s.queue[0] })
          load(s.queue[0], s.repeat !== 'off')
          return
        }
        set({ index, currentId: s.queue[index] })
        load(s.queue[index], true)
      },

      prev: () => {
        if (!canPlay()) return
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
        if (engine === 'yt') yt.seek(seconds)
        else audio.currentTime = seconds
        useProgress.setState({ currentTime: seconds })
      },

      setVolume: (v) => {
        audio.volume = v
        audio.muted = false
        yt.setVolume(v, false)
        set({ volume: v, muted: false })
      },

      toggleMute: () => {
        const muted = !get().muted
        audio.muted = muted
        yt.setVolume(get().volume, muted)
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
          set({ shuffle, queue: [cur, ...shuffled(rest)], index: 0, autoFrom: null })
        } else {
          set({ shuffle, queue: [...s.baseQueue], index: Math.max(0, s.baseQueue.indexOf(cur)), autoFrom: null })
        }
      },

      cycleRepeat: () => set((s) => ({ repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off' })),

      addToQueue: (id) => set((s) => ({ userQueue: [...s.userQueue, id] })),
      removeFromUserQueue: (i) => set((s) => ({ userQueue: s.userQueue.filter((_, j) => j !== i) })),
      clearUserQueue: () => set({ userQueue: [] }),

      jumpTo: (index) => {
        if (!canPlay()) return
        const id = get().queue[index]
        if (!id) return
        set({ index, currentId: id })
        load(id, true)
      },

      playFromUserQueue: (i) => {
        if (!canPlay()) return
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
        autoFrom: s.autoFrom,
        shuffle: s.shuffle,
        repeat: s.repeat,
        volume: s.volume,
        muted: s.muted,
      }),
    },
  ),
)

/**
 * Songs to play after a list ends: same artists first, then the same genre, then
 * anything else, skipping what was just played. When everything has been played,
 * the same songs again in a new order.
 */
function similarTracks(played: string[], count = 20): string[] {
  const done = new Set(played)
  const seeds = played.map((id) => getTrack(id)).filter((t): t is Track => !!t)
  const artistsPlayed = new Set(seeds.flatMap((t) => t.artistIds ?? [t.artistId]))
  const genresPlayed = new Set(seeds.map((t) => t.albumId && albumById[t.albumId]?.genre).filter(Boolean))
  const score = (t: Track) =>
    ((t.artistIds ?? [t.artistId]).some((a) => artistsPlayed.has(a)) ? 4 : 0) +
    (t.albumId && genresPlayed.has(albumById[t.albumId]?.genre) ? 2 : 0) +
    Math.random()
  const fresh = catalogTracks
    .filter((t) => !done.has(t.id) && (t.src || t.youtubeId))
    .map((t) => ({ id: t.id, s: score(t) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, count)
    .map((x) => x.id)
  if (fresh.length) return fresh
  // Nothing new left: replay the list shuffled, not starting with the song that just ended.
  const again = shuffled([...new Set(played)].filter((id) => id !== played[played.length - 1]))
  return again.length ? again : played.slice(-1)
}

/** "Đang phát từ …" / "Tự động phát" heading for the now-playing views. */
export function usePlayingFrom() {
  const name = usePlayer((s) => s.context?.name ?? 'Spotifree')
  const auto = usePlayer((s) => s.autoFrom !== null && s.index >= s.autoFrom && s.currentId === s.queue[s.index])
  return auto ? { label: 'Tự động phát', name: `Bài tương tự ${name}` } : { label: 'Đang phát từ', name }
}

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
  yt.setVolume(s.volume, s.muted)
  yt.setHandlers({
    onState: onYouTubeState,
    onError: () => {
      const t = getTrack(usePlayer.getState().currentId ?? '')
      if (engine === 'yt' && t) playPreview(t, true)
    },
  })
  yt.preload()

  // Restore the last track (paused), like Spotify does on launch.
  const last = s.currentId ? getTrack(s.currentId) : undefined
  if (last) {
    load(last.id, false)
  } else if (s.currentId) {
    usePlayer.setState({ currentId: null })
  }

  audio.addEventListener('timeupdate', () => {
    useProgress.setState({ currentTime: audio.currentTime })
    maybeCrossfade()
  })
  audio.addEventListener('loadedmetadata', () => {
    if (!isFinite(audio.duration)) return
    useProgress.setState({ duration: audio.duration })
    const id = usePlayer.getState().currentId
    if (id && useProgress.getState().source === 'audio') useTrackStore.getState().setDuration(id, audio.duration)
  })
  audio.addEventListener('play', () => useProgress.setState({ isPlaying: true }))
  audio.addEventListener('pause', () => {
    useProgress.setState({ isPlaying: false })
    // Paused in the middle of a crossfade: the fading song stops too.
    if (audio.paused && tail) stopFade()
  })
  audio.addEventListener('ended', () => usePlayer.getState().next(true))
  audio.addEventListener('error', () => {
    if (audio.getAttribute('src')) toast('Không phát được bài hát này. Kiểm tra kết nối mạng.')
  })

  // Signed out: stop the music on this device.
  useAuth.subscribe((now, before) => {
    if (!before.user || now.user) return
    stopWaiting()
    audio.pause()
    if (engine === 'yt') yt.pause()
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
