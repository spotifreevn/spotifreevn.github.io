/**
 * One embedded YouTube player (IFrame Player API) for songs that play from
 * official music videos. YouTube's terms require the player to stay visible,
 * so the iframe lives in a fixed element that <VideoDock> places either over a
 * <VideoSlot> (the "now playing" panel, the full-screen player) or in a small
 * floating window. The iframe is never moved in the DOM, because that would
 * reload it and stop playback.
 */

/* Minimal typings for the parts of the YouTube API we use. */
interface YTPlayer {
  loadVideoById(opts: { videoId: string; startSeconds?: number }): void
  cueVideoById(opts: { videoId: string; startSeconds?: number }): void
  playVideo(): void
  pauseVideo(): void
  stopVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getDuration(): number
  getPlayerState(): number
  setVolume(v: number): void
  mute(): void
  unMute(): void
  loadModule(name: string): void
  unloadModule(name: string): void
  setOption(module: string, option: string, value: unknown): void
  getOption(module: string, option: string): unknown
}
declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement, opts: object) => YTPlayer }
    onYouTubeIframeAPIReady?: () => void
  }
}

export const YTState = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const

export interface YTHandlers {
  onState: (state: number) => void
  onError: (code: number) => void
}

/** The element the iframe lives in; <VideoDock> positions it. */
export const ytHost = document.createElement('div')
ytHost.className = 'h-full w-full'
const target = document.createElement('div')
ytHost.appendChild(target)

let apiPromise: Promise<void> | null = null
function loadApi() {
  apiPromise ??= new Promise<void>((resolve, reject) => {
    if (window.YT?.Player) return resolve()
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      prev?.()
      resolve()
    }
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    s.async = true
    s.onerror = () => {
      apiPromise = null
      reject(new Error('YouTube API failed to load'))
    }
    document.head.appendChild(s)
  })
  return apiPromise
}

let handlers: YTHandlers | null = null
let player: YTPlayer | null = null
let playerPromise: Promise<YTPlayer> | null = null
let volume = { level: 0.7, muted: false }

function ensurePlayer() {
  playerPromise ??= loadApi().then(
    () =>
      new Promise<YTPlayer>((resolve) => {
        const p = new window.YT!.Player(target, {
          width: '100%',
          height: '100%',
          playerVars: {
            playsinline: 1,
            rel: 0,
            // Show the song's captions (often the lyrics) when the channel uploaded them.
            cc_load_policy: 1,
            cc_lang_pref: 'vi',
            hl: 'vi',
            ...(location.protocol.startsWith('http') ? { origin: location.origin } : {}),
          },
          events: {
            onReady: () => {
              player = p
              applyVolume()
              resolve(p)
            },
            onStateChange: (e: { data: number }) => handlers?.onState(e.data),
            onError: (e: { data: number }) => handlers?.onError(e.data),
          },
        })
      }),
  )
  playerPromise.catch(() => (playerPromise = null))
  return playerPromise
}

function applyVolume() {
  if (!player) return
  player.setVolume(Math.round(volume.level * 100))
  if (volume.muted) player.mute()
  else player.unMute()
}

/** Bumped on every load/stop, so a slow load never starts a video that is no longer wanted. */
let token = 0
/** The video loaded (or cued) in the player. */
let loaded: string | null = null

export const yt = {
  setHandlers(h: YTHandlers) {
    handlers = h
  },
  /** Start loading the API early, so the first play is quick. */
  preload() {
    loadApi().catch(() => {})
  },
  async load(videoId: string, autoplay: boolean) {
    const my = ++token
    const p = await ensurePlayer()
    if (my !== token) return
    loaded = videoId
    if (autoplay) p.loadVideoById({ videoId })
    else p.cueVideoById({ videoId })
  },
  stop() {
    token++
    loaded = null
    player?.stopVideo()
  },
  /** Whether this video is already in the player (it may be showing an ad before it). */
  has: (videoId: string | undefined) => !!videoId && !!player && loaded === videoId,
  play() {
    player?.playVideo()
  },
  pause() {
    player?.pauseVideo()
  },
  seek(seconds: number) {
    player?.seekTo(seconds, true)
  },
  time: () => player?.getCurrentTime() ?? 0,
  duration: () => player?.getDuration() ?? 0,
  state: () => player?.getPlayerState() ?? YTState.UNSTARTED,
  /** Turn the video's captions (often the lyrics) on or off. */
  setCaptions(on: boolean) {
    if (!player) return
    if (on) {
      player.loadModule('captions')
      const tracks = (player.getOption('captions', 'tracklist') as { languageCode: string }[] | undefined) ?? []
      const vi = tracks.find((t) => t.languageCode.startsWith('vi')) ?? tracks[0]
      if (vi) player.setOption('captions', 'track', { languageCode: vi.languageCode })
    } else {
      player.unloadModule('captions')
    }
  },
  /** Caption tracks the current video has (known once captions are loaded). */
  captionTracks: () => ((player?.getOption('captions', 'tracklist') as unknown[] | undefined) ?? []).length,
  setVolume(level: number, muted: boolean) {
    volume = { level, muted }
    applyVolume()
  },
}
