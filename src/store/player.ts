import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ContextType, PlayContext } from '../types'
import { yt, YTState } from '../lib/youtube'
import { apple, appleReady, useAppleMusic, type AppleStatus } from '../lib/applemusic'
import { findYouTube, reportYouTube } from '../lib/youtubeMatch'
import type { Track } from '../types'
import { useLibrary } from './library'
import { getTrack, useTrackStore } from './tracks'
import { toast, useUi } from './ui'
import { useAuth } from './auth'
import { useSettings } from './settings'
import { supabase } from '../lib/supabase'
import { currentPath, navigateTo } from '../lib/nav'
import { canSetVolume } from '../lib/platform'
import { Decks } from '../lib/crossfade'
import { albumById, tracks as catalogTracks } from '../data/catalog'
import { analysisOf, describeMix, ensureAnalysis, mixScore, type MixInfo } from '../lib/analysis'
import { smartQueue } from '../lib/recommend'
import { recordListen } from '../lib/taste'

/**
 * Plays uploaded songs, local files, Creative Commons tracks and 30-second previews:
 * two decks, so the next song can be preloaded and mixed in (see lib/crossfade).
 */
const decks = new Decks({ volume: () => usePlayer.getState().volume, muted: () => usePlayer.getState().muted })
/** The deck playing now. It changes at every crossfade or gapless switch. */
let audio = decks.active
/**
 * Preloading, gapless switches and crossfades need a second element whose volume
 * can be set. iOS allows neither reliably, so there the player sticks to one element.
 */
const deckMode = canSetVolume

/**
 * Which player is in charge: the audio element, the embedded YouTube player for songs that play
 * from their official music video, or Apple's MusicKit for Apple Music songs (full songs for
 * listeners with an Apple Music subscription). Only one of them ever plays.
 */
let engine: 'audio' | 'yt' | 'apple' = 'audio'

/** Position and length of whatever is playing, in seconds. */
export const currentTime = () => (engine === 'yt' ? yt.time() : engine === 'apple' ? useProgress.getState().currentTime : audio.currentTime)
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
  /**
   * youtube: the music video; preview: Apple Music's 30-second preview, used when the video can't play here;
   * apple: the full song through Apple Music (MusicKit).
   */
  source: 'audio' | 'youtube' | 'preview' | 'apple'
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

/** Data saver or a slow connection: don't download songs a second time just to analyse them. */
function saveData() {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !!c?.saveData || /2g|3g/.test(c?.effectiveType ?? '')
}

/** The song loaded last, i.e. the one a crossfade starts from. */
let loadedId: string | null = null
let analyseTimer: ReturnType<typeof setTimeout> | undefined

function load(id: string, autoplay: boolean) {
  const t = getTrack(id)
  if (!t) return
  const fade = handover
  handover = null
  clearGaplessTimer()
  useProgress.setState({ currentTime: 0, duration: useTrackStore.getState().durations[id] ?? t.duration ?? 0 })
  const from = loadedId
  loadedId = id
  clearTimeout(analyseTimer)
  if (t.appleId) {
    finishDecks()
    decks.clearPreload()
    if (audio.getAttribute('src')) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    stopWaiting()
    if (engine === 'yt') yt.stop()
    engine = 'apple'
    appleLoaded = null
    useProgress.setState({ source: 'apple', isPlaying: false })
    void startApple(id, t.appleId, autoplay)
  } else if (t.youtubeId || t.catalogId) {
    finishDecks()
    decks.clearPreload()
    if (audio.getAttribute('src')) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    if (engine === 'apple') apple.stop()
    engine = 'yt'
    useProgress.setState({ source: 'youtube', isPlaying: false })
    if (autoplay) expectYouTube()
    else stopWaiting()
    if (t.youtubeId) yt.load(t.youtubeId, autoplay).catch(() => playPreview(t, autoplay))
    else {
      // A catalog song: find its official video first (searched once on the server, then kept).
      yt.stop()
      void startCatalogVideo(id, t, autoplay)
    }
  } else {
    stopWaiting()
    if (engine === 'yt') yt.stop()
    if (engine === 'apple') apple.stop()
    engine = 'audio'
    // Not starting on its own: say so now (changing the source of a playing element doesn't always fire "pause").
    useProgress.setState(autoplay ? { source: 'audio' } : { source: 'audio', isPlaying: false })
    if (deckMode && decks.swapTo(id, fade ?? 0)) {
      // The song was preloaded: no new download, it starts at once.
      audio = decks.active
      if (isFinite(audio.duration) && audio.duration > 0) useProgress.setState({ duration: audio.duration })
      if (fade) {
        // Hòa trộn thông minh: come in where the music starts, not on the silence before it.
        const b = analysisOf(t)
        if (useSettings.getState().smartMix && b && b.start > 0.3 && b.start < 12) audio.currentTime = b.start
        if (from) startMix(from, id, fade)
      }
      if (autoplay) audio.play().catch(() => {})
    } else {
      // Skipped by hand, or nothing preloaded: any fade ends and this deck loads the song.
      finishDecks()
      decks.clearPreload()
      if (!autoplay) audio.pause()
      audio.src = t.src
      if (autoplay) audio.play().catch(() => {})
    }
    // Learn how this song sounds (tempo, key, ending) for smarter transitions, once it has settled in.
    if (deckMode && useSettings.getState().smartMix && !analysisOf(t) && !saveData())
      analyseTimer = setTimeout(() => void ensureAnalysis(t), 6000)
  }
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
  if (!deckMode || engine !== 'audio' || useProgress.getState().source !== 'audio' || decks.transitioning) return
  const d = audio.duration
  if (!isFinite(d) || d <= 0) return // live streams / unknown length: switch normally at the end
  const base = fadeFor(d)
  const { gapless, smartMix } = useSettings.getState()
  if (!base && !gapless) return

  const id = upcomingId()
  const next = id ? getTrack(id) : undefined
  if (!id || !next || next.youtubeId || !next.src) return decks.clearPreload()
  const { end, fade } = fadePlan(getTrack(usePlayer.getState().currentId ?? ''), next, d, base)
  const left = end - audio.currentTime
  if (left > fade + PRELOAD_LEAD) return
  // Learn the next song's sound while it preloads, so the crossfade can use it.
  if (smartMix && !saveData()) void ensureAnalysis(next)
  decks.preload(id, next.src)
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
        if (!audio.paused && engine === 'audio' && decks.isReady(id)) handOver(0)
      },
      Math.max(0, (left - 0.03) * 1000),
    )
  }
}

/** The video can't play here (embedding turned off, blocked network…): play the 30-second preview instead. */
/** Look up a catalog song's official video, then play it; its sample, said so, when there is none. */
async function startCatalogVideo(id: string, t: Track, autoplay: boolean) {
  const found = (await findYouTube([t.catalogId!]))[t.catalogId!]
  if (loadedId !== id || usePlayer.getState().currentId !== id) return
  if (found) {
    const withVideo = { ...t, youtubeId: found.youtubeId, youtubeChannel: found.channel ?? undefined }
    useTrackStore.getState().addRemote([withVideo])
    yt.load(found.youtubeId, autoplay).catch(() => playPreview(withVideo, autoplay))
  } else
    playPreview(
      t,
      autoplay,
      found === null ? 'Chưa có video chính thức trên YouTube cho bài này' : 'Chưa tìm được video của bài này lúc này (thử lại sau)',
    )
}

/** Find the next catalog song's video while this one plays, so it starts at once. */
function warmNextVideo() {
  const id = upcomingId()
  const next = id ? getTrack(id) : undefined
  if (!next?.catalogId || next.youtubeId) return
  void findYouTube([next.catalogId]).then((r) => {
    const found = r[next.catalogId!]
    if (found) useTrackStore.getState().addRemote([{ ...next, youtubeId: found.youtubeId, youtubeChannel: found.channel ?? undefined }])
  })
}

function playPreview(t: Track, autoplay: boolean, why = 'Video không phát được ở đây') {
  stopWaiting()
  yt.stop()
  stopPolling()
  engine = 'audio'
  decks.finish()
  decks.clearPreload()
  if (t.preview) {
    useProgress.setState({ source: 'preview', currentTime: 0, duration: 30, isPlaying: false })
    audio.src = t.preview
    if (autoplay) audio.play().catch(() => {})
    toast(`${why} — đang phát đoạn nghe thử 30 giây`)
  } else {
    useProgress.setState({ source: 'audio', isPlaying: false })
    toast(`${why} — không phát được bài hát này`)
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
    warmNextVideo()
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

// ---------- Apple Music (MusicKit) ----------

/** The Apple Music song MusicKit has loaded, as our track id (null: none, or another one). */
let appleLoaded: string | null = null

/** Why an Apple Music song can't play in full here, in words. */
function appleBlockedMessage(st: AppleStatus) {
  if (st === 'unsupported') return 'Bài từ Apple Music chỉ nghe cả bài trên trang web Spotifree (trình duyệt).'
  if (st === 'unconfigured') return 'Spotifree chưa bật Apple Music, nên chưa nghe được cả bài này.'
  if (st === 'no-subscription') return 'Tài khoản Apple Music của bạn chưa có gói nghe cả bài.'
  if (st === 'error') return useAppleMusic.getState().message ?? 'Apple Music đang lỗi. Thử kết nối lại trong Cài đặt.'
  return 'Kết nối Apple Music để nghe cả bài này.'
}

async function startApple(id: string, appleId: string, autoplay: boolean) {
  await appleReady()
  if (usePlayer.getState().currentId !== id || engine !== 'apple') return
  const st = useAppleMusic.getState().status
  if (st !== 'connected') {
    if (autoplay)
      toast(
        appleBlockedMessage(st),
        st === 'unconfigured' || st === 'unsupported' ? undefined : { label: 'Cài đặt', run: () => navigateTo('/settings#apple-music') },
      )
    return
  }
  try {
    await apple.load(appleId, autoplay)
    if (usePlayer.getState().currentId === id) appleLoaded = id
  } catch (e) {
    if (usePlayer.getState().currentId !== id) return
    const kind = (e as { kind?: string }).kind
    if (kind === 'subscription') {
      apple.markNoSubscription()
      toast(appleBlockedMessage('no-subscription'))
    } else if (kind === 'unavailable') {
      toast('Bài này không có trên Apple Music ở khu vực của bạn, chuyển sang bài tiếp theo')
      setTimeout(() => usePlayer.getState().currentId === id && usePlayer.getState().next(true), 1500)
    } else toast(`Apple Music không phát được bài này: ${e instanceof Error ? e.message : 'lỗi'}`)
  }
}

/**
 * Apple only plays a preview to accounts without a subscription. Never pass that off as the song:
 * stop, and say why.
 */
function checkApplePreview(duration: number) {
  const id = usePlayer.getState().currentId
  const full = id ? getTrack(id)?.duration : undefined
  if (!full || full < 40 || duration <= 0 || duration > 31) return false
  apple.stop()
  appleLoaded = null
  apple.markNoSubscription()
  useProgress.setState({ isPlaying: false, currentTime: 0, duration: full })
  toast(appleBlockedMessage('no-subscription'), { label: 'Cài đặt', run: () => navigateTo('/settings#apple-music') })
  return true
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
        pendingAuto = null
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
        if (engine === 'apple') {
          if (useProgress.getState().isPlaying) apple.pause()
          else if (appleLoaded === currentId) apple.play()
          else load(currentId, true)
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
          } else if (engine === 'apple') {
            apple.seek(0)
            apple.play()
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
        // Seeking during a crossfade ends it: the old song stops, the new one carries on.
        finishDecks()
        clearGaplessTimer()
        if (engine === 'yt') yt.seek(seconds)
        else if (engine === 'apple') apple.seek(seconds)
        else audio.currentTime = seconds
        useProgress.setState({ currentTime: seconds })
      },

      setVolume: (v) => {
        decks.setVolume(v, false)
        yt.setVolume(v, false)
        apple.setVolume(v, false)
        set({ volume: v, muted: false })
      },

      toggleMute: () => {
        const muted = !get().muted
        decks.setVolume(get().volume, muted)
        yt.setVolume(get().volume, muted)
        apple.setVolume(get().volume, muted)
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

/** Tự động phát's next songs: the smart DJ (key, tempo, energy, taste), or the simple picks when it's off. */
function autoPicks(played: string[]) {
  return useSettings.getState().smartMix ? smartQueue(played) : similarTracks(played)
}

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
  decks.setVolume(s.volume, s.muted)
  yt.setVolume(s.volume, s.muted)
  yt.setHandlers({
    onState: onYouTubeState,
    onError: (code) => {
      const t = getTrack(usePlayer.getState().currentId ?? '')
      if (engine !== 'yt' || !t) return
      // 100: removed or private; 101/150: embedding turned off. Let the server check and search again.
      if (t.catalogId && t.youtubeId && [100, 101, 150].includes(code)) {
        reportYouTube(t.catalogId, t.youtubeId)
        useTrackStore.getState().addRemote([{ ...t, youtubeId: undefined, youtubeChannel: undefined }])
      }
      playPreview(t, true)
    },
  })
  yt.preload()
  apple.setHandlers({
    onState: (st) => {
      if (engine !== 'apple') return
      if (st === 'playing') {
        if (!checkApplePreview(useProgress.getState().duration)) useProgress.setState({ isPlaying: true })
      } else if (st === 'paused') useProgress.setState({ isPlaying: false })
      else if (st === 'ended') {
        useProgress.setState({ isPlaying: false })
        usePlayer.getState().next(true)
      }
    },
    onTime: (time, duration) => {
      if (engine !== 'apple') return
      if (duration > 0 && appleLoaded && checkApplePreview(duration)) return
      useProgress.setState(duration > 0 ? { currentTime: time, duration } : { currentTime: time })
    },
    onError: (message) => {
      if (engine !== 'apple') return
      useProgress.setState({ isPlaying: false })
      toast(`Apple Music: ${message}`)
    },
  })
  apple.setVolume(s.volume, s.muted)

  // Restore the last track (paused), like Spotify does on launch.
  const last = s.currentId ? getTrack(s.currentId) : undefined
  if (last) {
    load(last.id, false)
  } else if (s.currentId) {
    usePlayer.setState({ currentId: null })
  }

  const on = (type: string, fn: () => void) => {
    for (const d of decks.decks) d.addEventListener(type, (e) => e.target === audio && fn())
  }
  on('timeupdate', () => {
    useProgress.setState({ currentTime: audio.currentTime })
    onPlaybackTick()
  })
  on('loadedmetadata', () => {
    if (!isFinite(audio.duration)) return
    useProgress.setState({ duration: audio.duration })
    const id = usePlayer.getState().currentId
    if (id && useProgress.getState().source === 'audio') useTrackStore.getState().setDuration(id, audio.duration)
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
    if (failures > 3) return toast('Không phát được nhạc. Kiểm tra kết nối mạng.')
    toast('Không phát được bài hát này, chuyển sang bài tiếp theo')
    const failed = usePlayer.getState().currentId
    setTimeout(() => usePlayer.getState().currentId === failed && usePlayer.getState().next(true), 1200)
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
    stopWaiting()
    finishDecks()
    audio.pause()
    if (engine === 'yt') yt.pause()
    if (engine === 'apple') apple.pause()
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
