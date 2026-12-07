import { create } from 'zustand'
import { isElectron, isNativeApp } from './platform'
import { UPDATES } from '../data/updates'

/**
 * Apple Music through Apple's MusicKit on the Web (v3): full songs for listeners who connect an
 * Apple Music account with a subscription. Apple plays the music (DRM, streaming, licensing);
 * Spotifree only tells MusicKit which song and drives it from its own player (store/player).
 *
 * - The developer token comes from the Edge Function "apple-music-token" (the .p8 key stays on the
 *   server). Without it, Apple Music is simply unavailable and nothing changes for anyone.
 * - The listener's Music User Token is created and kept by MusicKit itself (in this browser), never
 *   sent to Spotifree's database. "Ngắt kết nối" asks MusicKit to forget it.
 * - Without a subscription Apple only plays 30-second previews: that is detected and said, never
 *   passed off as the full song.
 */

/* The parts of MusicKit v3 used here. */
interface MKInstance {
  isAuthorized: boolean
  previewOnly?: boolean
  playbackState: number
  currentPlaybackTime: number
  currentPlaybackDuration: number
  volume: number
  nowPlayingItem?: { id: string } | null
  storefrontId?: string
  authorize(): Promise<string>
  unauthorize(): Promise<void>
  setQueue(opts: { song: string; startPlaying?: boolean }): Promise<unknown>
  play(): Promise<void>
  pause(): void
  stop(): Promise<void> | void
  seekToTime(t: number): Promise<void>
  addEventListener(name: string, fn: (e: { state?: number; [k: string]: unknown }) => void): void
  api: { music(path: string, params?: object): Promise<{ data: { data?: { id: string; attributes?: Record<string, unknown> }[] } }> }
}
interface MKGlobal {
  configure(opts: { developerToken: string; app: { name: string; build: string } }): Promise<MKInstance>
  getInstance(): MKInstance
  PlaybackStates: Record<string, number>
}
declare global {
  interface Window {
    MusicKit?: MKGlobal
  }
}

export type AppleStatus =
  | 'unknown' // not checked yet
  | 'unsupported' // Windows app / iOS app: MusicKit on the Web needs a browser
  | 'unconfigured' // no MusicKit key on the server yet
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'no-subscription'
  | 'error'

export const useAppleMusic = create<{ status: AppleStatus; message: string | null; storefront: string | null }>(() => ({
  status: isElectron || isNativeApp ? 'unsupported' : 'unknown',
  message: null,
  storefront: null,
}))

const set = (status: AppleStatus, message: string | null = null) => useAppleMusic.setState({ status, message })

/** Remembers (on this device only) that the listener connected, so MusicKit is set up again on the next visit. */
const CONNECTED_KEY = 'spotifree-apple-music'
/** Its value when Apple gave this account only previews. */
const NO_SUBSCRIPTION = 'no-subscription'
const NO_SUBSCRIPTION_TEXT = 'Apple chỉ cho tài khoản này nghe đoạn thử. Sau khi đăng ký gói Apple Music, bấm "Kiểm tra kết nối".'

const TOKEN_URL = `${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/apple-music-token`

const APP_BUILD = UPDATES[0]?.version ?? '1.0.0'
const SDK = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js'

let ready: Promise<MKInstance | null> | null = null

function loadSdk() {
  return new Promise<MKGlobal>((resolve, reject) => {
    if (window.MusicKit?.configure) return resolve(window.MusicKit)
    document.addEventListener('musickitloaded', () => (window.MusicKit ? resolve(window.MusicKit) : reject(new Error('MusicKit'))), {
      once: true,
    })
    const s = document.createElement('script')
    s.src = SDK
    s.async = true
    s.dataset.webComponents = ''
    s.onerror = () => reject(new Error('Không tải được MusicKit của Apple'))
    document.head.appendChild(s)
  })
}

/** The developer token, kept for this browser session until an hour before it expires. */
const TOKEN_CACHE = 'spotifree-apple-dev-token'

async function fetchDeveloperToken(): Promise<string | null> {
  try {
    const kept = JSON.parse(sessionStorage.getItem(TOKEN_CACHE) ?? 'null') as { token: string; expiresAt: number } | null
    if (kept && kept.expiresAt - Date.now() > 3600_000) return kept.token
  } catch {}
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY ?? ''
  const res = await fetch(TOKEN_URL, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}` } })
  if (res.status === 503 || res.status === 404) return null
  const body = (await res.json().catch(() => null)) as { token?: string; message?: string } | null
  if (!res.ok || !body?.token) throw new Error(body?.message ?? `Lỗi ${res.status} khi lấy token Apple Music`)
  const expiresAt = (body as { expiresAt?: number }).expiresAt
  if (expiresAt) sessionStorage.setItem(TOKEN_CACHE, JSON.stringify({ token: body.token, expiresAt }))
  return body.token
}

/** Set MusicKit up once (token, SDK, events). Null when Apple Music isn't available here. */
export function appleReady(): Promise<MKInstance | null> {
  if (useAppleMusic.getState().status === 'unsupported') return Promise.resolve(null)
  ready ??= (async () => {
    try {
      const token = probedToken ?? (await fetchDeveloperToken())
      probedToken = null
      if (!token) {
        set('unconfigured')
        return null
      }
      const MK = await loadSdk()
      const music = await MK.configure({ developerToken: token, app: { name: 'Spotifree', build: APP_BUILD } })
      wire(music, MK)
      music.volume = volume
      await refreshStatus(music)
      return music
    } catch (e) {
      set('error', e instanceof Error ? e.message : 'Lỗi không rõ')
      ready = null
      return null
    }
  })()
  return ready
}

async function refreshStatus(music: MKInstance) {
  if (!music.isAuthorized) {
    localStorage.removeItem(CONNECTED_KEY)
    return set('disconnected')
  }
  useAppleMusic.setState({ storefront: music.storefrontId ?? null })
  // Apple gave this account only previews before: that stays known (on this device) until checked again.
  if (music.previewOnly || localStorage.getItem(CONNECTED_KEY) === NO_SUBSCRIPTION) {
    localStorage.setItem(CONNECTED_KEY, NO_SUBSCRIPTION)
    return set('no-subscription', NO_SUBSCRIPTION_TEXT)
  }
  localStorage.setItem(CONNECTED_KEY, '1')
  set('connected')
}

/** "Kết nối Apple Music": Apple's own sign-in window; MusicKit keeps the listener's token. */
export async function connectAppleMusic() {
  set('connecting')
  const music = await appleReady()
  if (!music) return
  try {
    await music.authorize()
    useAppleMusic.setState({ status: 'unknown' })
    await refreshStatus(music)
  } catch (e) {
    set(music.isAuthorized ? 'connected' : 'disconnected', e instanceof Error && !/cancel/i.test(e.message) ? e.message : null)
  }
}

export async function disconnectAppleMusic() {
  const music = await appleReady()
  localStorage.removeItem(CONNECTED_KEY)
  if (!music) return
  try {
    await music.stop()
  } catch {}
  await music.unauthorize().catch(() => {})
  set('disconnected')
}

/** "Kiểm tra kết nối": the token still works and the account answers (its storefront). */
export async function checkAppleMusic() {
  const music = await appleReady()
  if (!music) return
  if (!music.isAuthorized) return set('disconnected')
  try {
    const r = await music.api.music('/v1/me/storefront')
    useAppleMusic.setState({ storefront: r.data.data?.[0]?.id ?? music.storefrontId ?? null, status: 'unknown' })
    // Subscribed since? The next song played will tell again.
    localStorage.setItem(CONNECTED_KEY, '1')
    await refreshStatus(music)
  } catch (e) {
    set('error', `Apple Music không xác nhận được tài khoản (${e instanceof Error ? e.message : 'lỗi'}). Hãy kết nối lại.`)
  }
}

/** On start: someone who connected before gets MusicKit back without signing in again. */
export function restoreAppleMusic() {
  if (localStorage.getItem(CONNECTED_KEY)) void appleReady()
}

/** Set up just to know whether Apple Music is offered (Settings, the connect hint). */
let probing: Promise<void> | null = null
let probedToken: string | null = null
export function probeAppleMusic() {
  if (useAppleMusic.getState().status !== 'unknown') return Promise.resolve()
  if (localStorage.getItem(CONNECTED_KEY)) return appleReady().then(() => {})
  probing ??= fetchDeveloperToken()
    .then((t) => {
      if (useAppleMusic.getState().status !== 'unknown') return
      if (!t) return set('unconfigured')
      probedToken = t
      set('disconnected')
    })
    .catch(() => {
      probing = null
    })
  return probing
}

// ---------- the playback engine (used only by store/player) ----------

export interface AppleHandlers {
  onState: (s: 'loading' | 'playing' | 'paused' | 'ended') => void
  onTime: (time: number, duration: number) => void
  /** Apple refused the song: not in this country's catalog, no subscription, network… */
  onError: (message: string, kind: 'unavailable' | 'subscription' | 'network') => void
}

let handlers: AppleHandlers | null = null
/** The player's volume (0–1, 0 when muted), applied as soon as MusicKit is there. */
let volume = 1
let wanted: string | null = null
let startedAt = 0

function wire(music: MKInstance, MK: MKGlobal) {
  const S = MK.PlaybackStates
  music.addEventListener('playbackStateDidChange', (e) => {
    if (!handlers || !wanted) return
    const st = e.state
    if (st === S.playing) handlers.onState('playing')
    else if (st === S.paused || st === S.stopped) handlers.onState('paused')
    else if (st === S.loading || st === S.waiting || st === S.stalled || st === S.seeking) handlers.onState('loading')
    else if ((st === S.completed || st === S.ended) && Date.now() - startedAt > 1500) handlers.onState('ended')
  })
  music.addEventListener('playbackTimeDidChange', () => {
    if (!handlers || !wanted) return
    const d = music.currentPlaybackDuration
    handlers.onTime(music.currentPlaybackTime, d)
  })
  music.addEventListener('playbackDurationDidChange', () => {
    if (!handlers || !wanted) return
    handlers.onTime(music.currentPlaybackTime, music.currentPlaybackDuration)
  })
  music.addEventListener('mediaPlaybackError', (e) => {
    if (!handlers || !wanted) return
    handlers.onError(String((e as { message?: string }).message ?? 'Apple Music không phát được bài này'), 'network')
  })
  music.addEventListener('authorizationStatusDidChange', () => void refreshStatus(music))
}

const errorKind = (e: unknown): 'unavailable' | 'subscription' | 'network' => {
  const code = String((e as { errorCode?: string; name?: string })?.errorCode ?? (e as { name?: string })?.name ?? '')
  if (/SUBSCRIPTION|UNSUPPORTED_ERROR|AUTHORIZATION/i.test(code)) return 'subscription'
  if (/CONTENT_UNAVAILABLE|CONTENT_RESTRICTED|NOT_FOUND|UNAVAILABLE/i.test(code)) return 'unavailable'
  return 'network'
}

export const apple = {
  setHandlers(h: AppleHandlers) {
    handlers = h
  },
  /** Play (or just queue) one song by its Apple Music catalog id. */
  async load(id: string, autoplay: boolean) {
    wanted = id
    startedAt = Date.now()
    const music = await appleReady()
    if (wanted !== id) return
    if (!music) throw Object.assign(new Error('Apple Music chưa sẵn sàng'), { errorCode: 'AUTHORIZATION' })
    if (!music.isAuthorized) throw Object.assign(new Error('Chưa kết nối Apple Music'), { errorCode: 'AUTHORIZATION' })
    try {
      await music.setQueue({ song: id, startPlaying: autoplay })
    } catch (e) {
      if (wanted !== id) return
      throw Object.assign(e instanceof Error ? e : new Error(String(e)), { kind: errorKind(e) })
    }
  },
  play() {
    void appleReady().then((m) => m?.play().catch((e: unknown) => handlers?.onError(e instanceof Error ? e.message : 'Lỗi', errorKind(e))))
  },
  pause() {
    void appleReady().then((m) => m?.pause())
  },
  stop() {
    wanted = null
    void appleReady().then((m) => {
      try {
        void m?.stop()
      } catch {}
    })
  },
  seek(t: number) {
    void appleReady().then((m) => m?.seekToTime(t))
  },
  setVolume(v: number, muted: boolean) {
    volume = muted ? 0 : v
    void ready?.then((m) => {
      if (m) m.volume = volume
    })
  },
  time() {
    return window.MusicKit?.getInstance?.()?.currentPlaybackTime ?? 0
  },
  /** Apple said the account can only play previews. */
  markNoSubscription() {
    localStorage.setItem(CONNECTED_KEY, NO_SUBSCRIPTION)
    set('no-subscription', NO_SUBSCRIPTION_TEXT)
  },
}

/** The Apple Music catalog id of a song from its Apple Music / iTunes link ("…/album/x/123?i=456" → 456). */
export function appleSongId(url: string | null | undefined) {
  const m = url?.match(/[?&]i=(\d+)/)
  return m ? m[1] : null
}
