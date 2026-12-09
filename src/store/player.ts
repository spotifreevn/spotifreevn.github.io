import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ContextType, PlayContext } from '../types'
import type { Track } from '../types'
import { useLibrary } from './library'
import { getTrack, useTrackStore } from './tracks'
import { toast } from './ui'
import { useAuth } from './auth'
import { useSettings } from './settings'
import { supabase } from '../lib/supabase'
import { currentPath, navigateTo } from '../lib/nav'
import { canSetVolume } from '../lib/platform'
import { Decks } from '../lib/crossfade'
import { setEq } from '../lib/eq'
import { albumById, tracks as catalogTracks } from '../data/catalog'
import { analysisOf, describeMix, ensureAnalysis, mixScore, needsAnalysis, type MixInfo } from '../lib/analysis'
import { smartQueue } from '../lib/recommend'
import { recordListen } from '../lib/taste'
import { t } from '../lib/i18n'
import {
  activateSpotify,
  spotifyConnected,
  onSpotifyPlayback,
  pauseSpotify,
  playbackErrorText,
  playSpotifyTrack,
  resumeSpotify,
  seekSpotify,
  setSpotifyVolume,
  stopSpotify,
} from '../lib/spotifyPlayback'

/**
 * Plays uploaded songs, local files and Creative Commons tracks:
 * two decks, so the next song can be preloaded and mixed in (see lib/crossfade).
 */
/** Hẹn giờ tắt nhạc's fade-out (1 = no fade), applied to both decks even during a crossfade. */
let sleepLevel = 1
const decks = new Decks({ volume: () => usePlayer.getState().volume * sleepLevel, muted: () => usePlayer.getState().muted })
/** The deck playing now. It changes at every crossfade or gapless switch. */
let audio = decks.active
/**
 * Preloading, gapless switches and crossfades need a second element whose volume
 * can be set. iOS allows neither reliably, so there the player sticks to one element.
 */
const deckMode = canSetVolume

/**
 * Spotify songs (ids "sp:<Spotify id>") play through Spotify's Web Playback SDK (lib/spotifyPlayback)
 * for listeners signed in with Spotify Premium; the decks stay paused meanwhile. True while one is loaded.
 */
let spActive = false
export const isSpotifyTrack = (id: string | null | undefined) => !!id && id.startsWith('sp:')
/** A Spotify song restored on launch (or that failed to start): pressing play starts it, rather than resuming. */
let spNeedsStart = false

/** Volume for both decks and Spotify's player (already including the sleep timer's fade). */
function applyVolume(v: number, muted: boolean) {
  decks.setVolume(v, muted)
  setSpotifyVolume(muted ? 0 : v)
}

/** Start the loaded Spotify song from `seconds`; if Spotify refuses, say why. */
function startSpotify(id: string, seconds: number) {
  spNeedsStart = false
  activateSpotify()
  playSpotifyTrack(id.slice(3), seconds).catch((e) => {
    if (usePlayer.getState().currentId !== id) return
    spNeedsStart = true
    useProgress.setState({ isPlaying: false })
    toast(playbackErrorText(e), undefined, 5000)
  })
}

/** Position and length of whatever is playing, in seconds. */
export const currentTime = () => (spActive ? useProgress.getState().currentTime : audio.currentTime)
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

// ---------- Hòa trộn thông minh: what the now-playing views animate ----------

export interface Mix {
  from: string
  to: string
  seconds: number
  startedAt: number
  /** Keys, tempos and how well they blend, when both songs were analysed. */
  info?: MixInfo
}
/** The crossfade in progress, if any. */
export const useMix = create<{ mix: Mix | null }>(() => ({ mix: null }))
let mixTimer: ReturnType<typeof setTimeout> | undefined
function startMix(from: string, to: string, seconds: number) {
  clearTimeout(mixTimer)
  const info = describeMix(analysisOf(getTrack(from)), analysisOf(getTrack(to)))
  useMix.setState({ mix: { from, to, seconds, startedAt: Date.now(), info } })
  mixTimer = setTimeout(() => useMix.setState({ mix: null }), seconds * 1000)
}
/** End any crossfade now (seek, pause, skip): the sound and the animation together. */
function finishDecks() {
  decks.finish()
  clearTimeout(mixTimer)
  if (useMix.getState().mix) useMix.setState({ mix: null })
}

// ---------- Cân bằng âm lượng ----------

/** Loudness songs are brought down to (the analysis' dB scale: about -28 soft … -9 loud). */
const TARGET_DB = -15
/** How much a song may be turned down for it (about -8 dB). */
const MIN_GAIN = 0.4

/** How much to turn this song down so it sounds as loud as the others (1 = as is; never louder). */
function gainFor(tk: Track | undefined) {
  const db = analysisOf(tk)?.db
  if (!deckMode || !useSettings.getState().normalize || db === undefined) return 1
  return Math.min(1, Math.max(MIN_GAIN, 10 ** ((TARGET_DB - db) / 20)))
}

/** Worth analysing this song now (what it's used for is turned on, and the connection allows it)? */
const wantAnalysis = (tk: Track) => {
  const s = useSettings.getState()
  return deckMode && (s.smartMix || s.normalize) && needsAnalysis(tk) && !saveData()
}

// ---------- Hẹn giờ tắt nhạc ----------

/** The sleep timer: off, at a time (ms), or at the end of the song playing. */
export const useSleep = create<{ at: number | null; endOfSong: boolean }>(() => ({ at: null, endOfSong: false }))
let sleepTimer: ReturnType<typeof setTimeout> | undefined
let sleepFade: ReturnType<typeof setInterval> | undefined

/** Stop the music in `minutes` (fading out over the last few seconds), or when this song ends (`'end'`), or cancel (`null`). */
export function setSleepTimer(minutes: number | 'end' | null) {
  clearTimeout(sleepTimer)
  clearInterval(sleepFade)
  sleepFade = undefined
  sleepLevel = 1
  const { volume, muted } = usePlayer.getState()
  applyVolume(volume, muted)
  if (minutes === null) return useSleep.setState({ at: null, endOfSong: false })
  if (minutes === 'end') return useSleep.setState({ at: null, endOfSong: true })
  const at = Date.now() + minutes * 60_000
  useSleep.setState({ at, endOfSong: false })
  sleepTimer = setTimeout(fallAsleep, Math.max(0, minutes * 60_000 - 8000))
}

/** Fade out over 8 seconds, then pause and put the volume back for next time. */
function fallAsleep() {
  const start = Date.now()
  sleepFade = setInterval(() => {
    const p = Math.min(1, (Date.now() - start) / 8000)
    sleepLevel = 1 - p
    const { volume, muted } = usePlayer.getState()
    applyVolume(volume * sleepLevel, muted)
    if (p < 1) return
    clearInterval(sleepFade)
    sleepFade = undefined
    finishDecks()
    audio.pause()
    if (spActive) pauseSpotify()
    sleepLevel = 1
    applyVolume(volume, muted)
    useSleep.setState({ at: null, endOfSong: false })
    toast(t('Hẹn giờ tắt nhạc: đã dừng phát'))
  }, 100)
}

/** Data saver or a slow connection: don't download songs a second time just to analyse them. */
function saveData() {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !!c?.saveData || /2g|3g/.test(c?.effectiveType ?? '')
}

/** The song loaded last, i.e. the one a crossfade starts from. */
let loadedId: string | null = null
let analyseTimer: ReturnType<typeof setTimeout> | undefined

function load(id: string, autoplay: boolean) {
  const tk = getTrack(id)
  if (!tk) return
  if (isSpotifyTrack(id)) return loadSpotify(id, tk, autoplay)
  // Back to one of Spotifree's own songs: Spotify's stops.
  if (spActive) {
    spActive = false
    stopSpotify()
  }
  const fade = handover
  handover = null
  clearGaplessTimer()
  useProgress.setState({ currentTime: 0, duration: useTrackStore.getState().durations[id] ?? tk.duration ?? 0 })
  const from = loadedId
  loadedId = id
  clearTimeout(analyseTimer)
  // Not starting on its own: say so now (changing the source of a playing element doesn't always fire "pause").
  if (!autoplay) useProgress.setState({ isPlaying: false })
  if (deckMode && decks.swapTo(id, fade ?? 0)) {
    // The song was preloaded: no new download, it starts at once.
    audio = decks.active
    if (isFinite(audio.duration) && audio.duration > 0) useProgress.setState({ duration: audio.duration })
    if (fade) {
      // Hòa trộn thông minh: come in where the music starts, not on the silence before it.
      const b = analysisOf(tk)
      if (useSettings.getState().smartMix && b && b.start > 0.3 && b.start < 12) audio.currentTime = b.start
      if (from) startMix(from, id, fade)
    }
    if (autoplay) audio.play().catch(() => {})
  } else {
    // Skipped by hand, or nothing preloaded: any fade ends and this deck loads the song.
    finishDecks()
    decks.clearPreload()
    if (!autoplay) audio.pause()
    audio = decks.loadActive(tk.src)
    decks.setGain(audio, gainFor(tk))
    if (autoplay) audio.play().catch(() => {})
  }
  // Learn how this song sounds (tempo, key, ending, loudness) for transitions and even volume, once it has settled in.
  if (wantAnalysis(tk)) analyseTimer = setTimeout(() => void ensureAnalysis(tk), 6000)
  updateMediaSession(id)
}

/** A Spotify song: the decks stop (no preload, crossfade or analysis) and Spotify's player takes over. */
function loadSpotify(id: string, tk: Track, autoplay: boolean) {
  handover = null
  clearGaplessTimer()
  clearTimeout(analyseTimer)
  finishDecks()
  decks.clearPreload()
  audio.pause()
  spActive = true
  loadedId = id
  useProgress.setState({ currentTime: 0, duration: tk.duration ?? 0, isPlaying: false })
  if (autoplay) startSpotify(id, 0)
  else spNeedsStart = true
  updateMediaSession(id)
}

// ---------- Chuyển tiếp bài hát: preloading, gapless and crossfade ----------
// The player decides what plays next; lib/crossfade does the loading and mixing.

/** Start preloading the next song this long (plus the fade) before the current one ends. */
const PRELOAD_LEAD = 25
/** Songs shorter than this never crossfade (a fade would eat most of the song). */
const MIN_FADE_SONG = 8

/** Set just before next() when the switch should crossfade over this many seconds (0 = gapless). */
let handover: number | null = null
/** Tự động phát's picks, chosen ahead so the song preloaded is the one that plays. */
let pendingAuto: string[] | null = null
let gaplessTimer: ReturnType<typeof setTimeout> | undefined
function clearGaplessTimer() {
  clearTimeout(gaplessTimer)
  gaplessTimer = undefined
}

/** The song that will play on its own after this one, without changing anything. */
function upcomingId(): string | undefined {
  const s = usePlayer.getState()
  if (s.repeat === 'one') return undefined
  if (s.userQueue.length) return s.userQueue[0]
  if (s.index + 1 < s.queue.length) return s.queue[s.index + 1]
  if (s.repeat === 'all') return s.queue[0]
  if (useSettings.getState().autoplay) {
    pendingAuto ??= autoPicks(s.queue)
    return pendingAuto[0]
  }
  return undefined
}

/** Crossfade length for a song this long: the setting, shortened for short songs, 0 when off. */
function fadeFor(duration: number) {
  const { crossfadeOn, crossfade } = useSettings.getState()
  if (!crossfadeOn || !crossfade || duration < MIN_FADE_SONG) return 0
  return Math.min(crossfade, Math.floor(duration / 3))
}

/** Hand over to the preloaded next song, fading over `seconds` (0 = straight, gapless). */
function handOver(seconds: number) {
  handover = seconds
  usePlayer.getState().next(true)
  handover = null
}

/**
 * Hòa trộn thông minh: when to start the crossfade and how long to make it, from what's
 * known about both songs. The overlap ends where the music ends (not on trailing
 * silence), stretches over a song's own fade-out, and stays short when the two keys
 * or tempos clash, so they're never heard fighting for long.
 */
function fadePlan(cur: Track | undefined, next: Track, d: number, base: number) {
  const a = analysisOf(cur)
  if (!base || !a || !useSettings.getState().smartMix) return { end: d, fade: base }
  const end = a.end > d * 0.5 && a.end <= d ? a.end : d
  let fade = base
  const tail = end - a.outro
  if (tail > fade) fade = Math.min(tail, base + 4, 12)
  const b = analysisOf(next)
  if (b && mixScore(a, b) < 0.4) fade = Math.max(2, Math.round(base * 0.6))
  return { end, fade: Math.min(fade, Math.floor(d / 3)) }
}

/** Runs as the song plays (timeupdate): preload the next song, then crossfade or line up a gapless switch. */
function onPlaybackTick() {
  if (!deckMode || decks.transitioning) return
  // "Khi hết bài này": no crossfade into a next song, the music stops when this one ends.
  if (useSleep.getState().endOfSong) return decks.clearPreload()
  const d = audio.duration
  if (!isFinite(d) || d <= 0) return // live streams / unknown length: switch normally at the end
  const base = fadeFor(d)
  const { gapless, smartMix } = useSettings.getState()
  if (!base && !gapless) return

  const id = upcomingId()
  const next = id ? getTrack(id) : undefined
  if (!id || !next || !next.src) return decks.clearPreload()
  const { end, fade } = fadePlan(getTrack(usePlayer.getState().currentId ?? ''), next, d, base)
  const left = end - audio.currentTime
  if (left > fade + PRELOAD_LEAD) return
  // Learn the next song's sound while it preloads, so the crossfade and its volume can use it.
  if ((smartMix || useSettings.getState().normalize) && !saveData()) void ensureAnalysis(next)
  decks.preload(id, next.src)
  decks.setGain(decks.standby, gainFor(next))
  if (audio.paused || !decks.isReady(id)) return

  if (fade && left <= fade) {
    // Ready: start the overlap now. If the next song was slow to load, the overlap is just shorter.
    if (left >= 1) handOver(Math.min(fade, left))
  } else if (!fade && left <= 0.6 && !gaplessTimer) {
    // Gapless: switch a hair before the end (MP3s carry a few ms of padding there), on a timer
    // because timeupdate only comes every ~250 ms.
    gaplessTimer = setTimeout(
      () => {
        gaplessTimer = undefined
        if (!audio.paused && decks.isReady(id)) handOver(0)
      },
      Math.max(0, (left - 0.03) * 1000),
    )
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
        // "Cho phép nội dung nhạy cảm" off: E songs are left out (and can't be started).
        if (ids.some(blocked)) {
          const first = startIndex === undefined ? undefined : ids[startIndex]
          if (first && blocked(first)) return void toast(explicitOff())
          ids = ids.filter((id) => !blocked(id))
          startIndex = first ? ids.indexOf(first) : undefined
        }
        if (!ids.length || !canPlay()) return
        const { shuffle } = get()
        const start = startIndex ?? (shuffle ? Math.floor(Math.random() * ids.length) : 0)
        const queue = shuffle ? [ids[start], ...shuffled(ids.filter((_, i) => i !== start))] : [...ids]
        const index = shuffle ? 0 : start
        pendingAuto = null
        set({ baseQueue: [...ids], queue, index, currentId: queue[index], context, autoFrom: null })
        load(queue[index], true)
        if (RECENT_TYPES.includes(context.type) && !useSettings.getState().privateSession) useLibrary.getState().pushRecent(context)
      },

      playContextOrToggle: (ids, context) => {
        const s = get()
        // A loaded E song that can't be resumed any more: start the list again without it.
        const stuck = !useProgress.getState().isPlaying && !!s.currentId && blocked(s.currentId)
        if (s.currentId && !stuck && s.context?.type === context.type && s.context.id === context.id) s.toggle()
        else s.playContext(ids, undefined, context)
      },

      toggle: () => {
        const { currentId } = get()
        if (!currentId) return
        // Pausing is always allowed; starting needs an account (and, for an E song, the setting on).
        if (!useProgress.getState().isPlaying && !canPlay()) return
        if (!useProgress.getState().isPlaying && blocked(currentId)) return void toast(explicitOff())
        if (spActive) {
          if (useProgress.getState().isPlaying) pauseSpotify()
          else if (spNeedsStart || !spotifyConnected()) startSpotify(currentId, useProgress.getState().currentTime)
          else {
            activateSpotify()
            resumeSpotify()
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
        // Hẹn giờ tắt nhạc → "Hết bài này": the song is over, so stop here.
        if (auto && useSleep.getState().endOfSong) {
          useSleep.setState({ endOfSong: false })
          toast(t('Hẹn giờ tắt nhạc: đã dừng phát'))
          return
        }
        if (auto && s.repeat === 'one') {
          if (spActive && s.currentId) return startSpotify(s.currentId, 0)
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
          // Tự động phát: the list is over, so carry on with similar songs instead of stopping.
          // Pressing Tiếp on the last song carries on the same way, like Spotify.
          if (s.repeat === 'off' && useSettings.getState().autoplay) {
            const more = pendingAuto ?? autoPicks(s.queue)
            pendingAuto = null
            if (more.length) {
              set({
                queue: [...s.queue, ...more],
                baseQueue: [...s.baseQueue, ...more],
                index,
                currentId: more[0],
                autoFrom: s.autoFrom ?? index,
              })
              load(more[0], true)
              toast(t('Hết danh sách: đang tự động phát các bài tương tự'))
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
        if (spActive) {
          if (!spNeedsStart) seekSpotify(seconds)
          return void useProgress.setState({ currentTime: seconds })
        }
        // Seeking during a crossfade ends it: the old song stops, the new one carries on.
        finishDecks()
        clearGaplessTimer()
        audio.currentTime = seconds
        useProgress.setState({ currentTime: seconds })
      },

      setVolume: (v) => {
        applyVolume(v * sleepLevel, false)
        set({ volume: v, muted: false })
      },

      toggleMute: () => {
        const muted = !get().muted
        applyVolume(get().volume * sleepLevel, muted)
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

      addToQueue: (id) => {
        if (blocked(id)) return void toast(explicitOff())
        set((s) => ({ userQueue: [...s.userQueue, id] }))
      },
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

/** Tự động phát's next songs: the smart DJ (key, tempo, energy, taste), or the simple picks when it's off. */
function autoPicks(played: string[]) {
  return (useSettings.getState().smartMix ? smartQueue(played) : similarTracks(played)).filter((id) => !blocked(id))
}

/** An E song while "Cho phép nội dung nhạy cảm" is off. */
const blocked = (id: string) => !useSettings.getState().explicit && !!getTrack(id)?.explicit
const explicitOff = () => t('Bài này có nội dung nhạy cảm (E). Bật "Cho phép nội dung nhạy cảm" trong Cài đặt để nghe.')

/**
 * Songs to play after a list ends: same artists first, then the same genre, then
 * anything else, skipping what was just played. When everything has been played,
 * the same songs again in a new order.
 */
function similarTracks(played: string[], count = 20): string[] {
  const done = new Set(played)
  const seeds = played.map((id) => getTrack(id)).filter((tk): tk is Track => !!tk)
  const artistsPlayed = new Set(seeds.flatMap((tk) => tk.artistIds ?? [tk.artistId]))
  const genresPlayed = new Set(seeds.map((tk) => tk.albumId && albumById[tk.albumId]?.genre).filter(Boolean))
  const score = (tk: Track) =>
    ((tk.artistIds ?? [tk.artistId]).some((a) => artistsPlayed.has(a)) ? 4 : 0) +
    (tk.albumId && genresPlayed.has(albumById[tk.albumId]?.genre) ? 2 : 0) +
    Math.random()
  const fresh = catalogTracks
    .filter((tk) => !done.has(tk.id) && tk.src && !blocked(tk.id))
    .map((tk) => ({ id: tk.id, s: score(tk) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, count)
    .map((x) => x.id)
  if (fresh.length) return fresh
  // Nothing new left: replay the list shuffled, not starting with the song that just ended.
  const again = shuffled([...new Set(played)].filter((id) => id !== played[played.length - 1]))
  return again.length ? again : played.slice(-1)
}

/** "Phát nhạc tương tự": this song, then songs like it from the catalog (same artists first, then the same genre). */
export function playSimilar(id: string) {
  const tk = getTrack(id)
  if (!tk) return
  const more = similarTracks([id], 30).filter((x) => x !== id)
  usePlayer.getState().playContext([id, ...more], 0, { type: 'similar', id, name: t('Nhạc tương tự {0}', tk.title) })
}

/**
 * "Phát nhạc tương tự" from an artist page: their songs (most played first, a little shuffled)
 * taking turns with songs by artists in the same genres.
 */
export function playArtistSimilar(artistId: string, name: string) {
  const own = catalogTracks
    .filter((tk) => tk.src && !blocked(tk.id) && (tk.artistIds ?? [tk.artistId]).includes(artistId))
    .map((tk) => ({ id: tk.id, s: (tk.plays ?? 0) * (0.7 + Math.random() * 0.6) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 15)
    .map((x) => x.id)
  if (!own.length) return toast(t('{0} chưa có bài hát nào để phát', name))
  const others = similarTracks(own, 30).filter((id) => !own.includes(id))
  const mixed: string[] = []
  for (let i = 0; mixed.length < own.length + others.length; i++) {
    if (own[i]) mixed.push(own[i])
    if (others[2 * i]) mixed.push(others[2 * i])
    if (others[2 * i + 1]) mixed.push(others[2 * i + 1])
  }
  usePlayer.getState().playContext([...new Set(mixed)], 0, { type: 'similar', id: artistId, name: t('Nhạc tương tự {0}', name) })
}

/** "Đang phát từ …" / "Tự động phát" heading for the now-playing views. */
export function usePlayingFrom() {
  const name = t(usePlayer((s) => s.context?.name ?? 'Spotifree'))
  const auto = usePlayer((s) => s.autoFrom !== null && s.index >= s.autoFrom && s.currentId === s.queue[s.index])
  return auto ? { label: t('Tự động phát'), name: t('Bài tương tự {0}', name) } : { label: t('Đang phát từ'), name }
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
  const tk = getTrack(id)
  if (!tk) return
  // The cover on the lock screen, the Windows media panel and headphones' displays.
  const image = tk.cover.image
  navigator.mediaSession.metadata = new MediaMetadata({
    title: tk.title,
    artist: tk.artistName,
    album: tk.albumTitle ?? '',
    artwork: image ? [{ src: new URL(image, location.href).href }] : [],
  })
}

/** Wire the audio element to the stores. Call once, after local tracks are loaded. */
export function initAudio() {
  const s = usePlayer.getState()
  applyVolume(s.volume, s.muted)

  // Restore the last track (paused), like Spotify does on launch.
  const last = s.currentId ? getTrack(s.currentId) : undefined
  if (last) {
    load(last.id, false)
  } else if (s.currentId) {
    usePlayer.setState({ currentId: null })
  }

  // "Cân bằng âm lượng" turned on or off: the song playing follows at once (a preloaded one on the next tick).
  // "Bộ chỉnh âm": bands change at once.
  const eq = useSettings.getState()
  setEq(eq.eqOn, eq.eqGains, decks.decks)
  useSettings.subscribe((now, before) => {
    if (now.normalize !== before.normalize) decks.setGain(audio, gainFor(getTrack(usePlayer.getState().currentId ?? '')))
    if (now.eqOn !== before.eqOn || now.eqGains !== before.eqGains) setEq(now.eqOn, now.eqGains, decks.decks)
  })

  const on = (type: string, fn: () => void) => {
    decks.on(type, (e) => e.target === audio && fn())
  }
  on('timeupdate', () => {
    useProgress.setState({ currentTime: audio.currentTime })
    onPlaybackTick()
  })
  on('loadedmetadata', () => {
    if (!isFinite(audio.duration)) return
    useProgress.setState({ duration: audio.duration })
    const id = usePlayer.getState().currentId
    if (id) useTrackStore.getState().setDuration(id, audio.duration)
  })
  on('play', () => useProgress.setState({ isPlaying: true }))
  on('pause', () => {
    useProgress.setState({ isPlaying: false })
    clearGaplessTimer()
    // Paused in the middle of a crossfade: the fading song stops too, and doesn't come back on resume.
    if (audio.paused) finishDecks()
  })
  on('seeking', clearGaplessTimer)
  on('ended', () => usePlayer.getState().next(true))
  // A song that can't load is skipped, like an unavailable song — but not endlessly (offline).
  let failures = 0
  on('playing', () => (failures = 0))
  on('error', () => {
    if (!audio.getAttribute('src')) return
    failures++
    if (failures > 3) return toast(t('Không phát được nhạc. Kiểm tra kết nối mạng.'))
    toast(t('Không phát được bài hát này, chuyển sang bài tiếp theo'))
    const failed = usePlayer.getState().currentId
    setTimeout(() => usePlayer.getState().currentId === failed && usePlayer.getState().next(true), 1200)
  })
  // Spotify songs: Spotify's player reports where it is; at the end Spotifree's queue carries on.
  onSpotifyPlayback({
    progress: ({ paused, position, duration }) => {
      if (!spActive) return
      useProgress.setState({ isPlaying: !paused, currentTime: position, ...(duration > 0 ? { duration } : {}) })
    },
    ended: () => spActive && usePlayer.getState().next(true),
    error: (e) => {
      if (!spActive) return
      useProgress.setState({ isPlaying: false })
      spNeedsStart = true
      toast(playbackErrorText(e))
    },
  })

  // Taste: how far each song got before the next one took over (listened through, or skipped).
  let listening = s.currentId
  usePlayer.subscribe((now) => {
    if (now.currentId === listening) return
    const p = useProgress.getState()
    if (listening) recordListen(listening, p.currentTime, p.duration)
    listening = now.currentId
  })

  // The next song changed (queue edited, shuffle, repeat): preload the right one on the next tick.
  usePlayer.subscribe((now, before) => {
    if (now.queue !== before.queue || now.userQueue !== before.userQueue || now.repeat !== before.repeat || now.index !== before.index)
      clearGaplessTimer()
  })

  // Signed out: stop the music on this device.
  useAuth.subscribe((now, before) => {
    if (!before.user || now.user) return
    finishDecks()
    audio.pause()
    if (spActive) pauseSpotify()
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
