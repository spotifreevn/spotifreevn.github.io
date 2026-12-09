/**
 * Spotify songs in Spotifree's own player bar, through Spotify's official Web Playback SDK.
 *
 * Who can use it: a listener signs in with their own Spotify Premium account ("Đăng nhập Spotify").
 * While the Spotify app is in development mode, only the app's owner and the people added under
 * User Management in the Spotify dashboard can sign in. Spotify plays the song (DRM), Spotifree only
 * shows it and sends play/pause/seek/volume: nothing is downloaded or stored.
 *
 * Sign-in is Authorization Code with PKCE, done entirely in the browser: no client secret. Spotify
 * sends the listener back to /spotify-callback/ (a small static page, see public/spotify-callback),
 * not to the app itself, because Supabase's own sign-in reads `?code=` on the app's pages.
 *
 * Not available in the Windows app (Electron has no Widevine DRM), the iOS app, or mobile browsers
 * (the SDK doesn't support them): there the songs keep playing in Spotify's embed.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { isElectron, isIOS, isNativeApp } from './platform'

const CLIENT_ID: string = import.meta.env.VITE_SPOTIFY_CLIENT_ID ?? ''
const SCOPES = 'streaming user-read-email user-read-private user-modify-playback-state user-read-playback-state'
const ACCOUNTS = 'https://accounts.spotify.com'
const API = 'https://api.spotify.com/v1'
const SDK_URL = 'https://sdk.scdn.co/spotify-player.js'
/** Where the sign-in is remembered between leaving for Spotify and coming back. */
const PKCE_KEY = 'spotifree-spotify-pkce'
/** What /spotify-callback/ leaves for the app (the one-time code, or Spotify's error). */
const RETURN_KEY = 'spotifree-spotify-return'

/** The address Spotify sends the listener back to. Must be listed exactly in the Spotify dashboard. */
export const spotifyRedirectUri = () => new URL(`${import.meta.env.BASE_URL}spotify-callback/`, location.origin).href

const mobileBrowser = isIOS || /Android|Mobile|iPhone|iPad|iPod/i.test(navigator.userAgent)

/** This device can play Spotify songs in Spotifree's player. */
export const spotifyPlaybackSupported =
  !!CLIENT_ID &&
  !isElectron &&
  !isNativeApp &&
  !mobileBrowser &&
  (location.protocol === 'https:' || location.hostname === '127.0.0.1') &&
  typeof navigator.requestMediaKeySystemAccess === 'function'

// ---------- Sign-in ----------

interface SpotifyAccount {
  access: string | null
  refresh: string | null
  /** When the access token runs out (ms). */
  expires: number
  name: string | null
  /** 'premium', 'free'… as Spotify reports it. */
  product: string | null
}

export const useSpotifyAccount = create<SpotifyAccount>()(
  persist(() => ({ access: null, refresh: null, expires: 0, name: null, product: null }) as SpotifyAccount, {
    name: 'spotifree-spotify',
  }),
)

export type SpotifyStatus = 'off' | 'connecting' | 'ready' | 'error'

/** The player on this device: connected or not, and why not. */
export const useSpotifyPlayer = create<{ status: SpotifyStatus; error: string | null }>(() => ({ status: 'off', error: null }))

/** Signed in to Spotify on a device that can play: Spotify songs go to Spotifree's player bar. */
export const spotifyConnected = () => spotifyPlaybackSupported && !!useSpotifyAccount.getState().refresh
export function useSpotifyConnected() {
  return useSpotifyAccount((s) => spotifyPlaybackSupported && !!s.refresh)
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const randomString = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)))

/** Leave for Spotify's sign-in page; the listener comes back to the page they were on. */
export async function loginSpotify() {
  const verifier = randomString(48)
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  const state = randomString(16)
  localStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, back: location.pathname + location.search }))
  const q = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: spotifyRedirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES,
    state,
  })
  location.assign(`${ACCOUNTS}/authorize?${q}`)
}

export function logoutSpotify() {
  player?.disconnect()
  player = null
  deviceId = null
  devicePromise = null
  wanted = null
  useSpotifyAccount.setState({ access: null, refresh: null, expires: 0, name: null, product: null })
  useSpotifyPlayer.setState({ status: 'off', error: null })
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(`${ACCOUNTS}/api/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, ...body }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.access_token) throw new PlaybackError(data.error === 'invalid_grant' ? 'signed_out' : 'auth_failed')
  useSpotifyAccount.setState((s) => ({
    access: data.access_token,
    refresh: data.refresh_token ?? s.refresh,
    expires: Date.now() + (data.expires_in ?? 3600) * 1000,
  }))
}

let refreshing: Promise<void> | null = null

/** A valid access token, renewed with the refresh token when it has (almost) run out. */
async function accessToken(force = false): Promise<string> {
  const s = useSpotifyAccount.getState()
  if (!s.refresh) throw new PlaybackError('signed_out')
  if (!force && s.access && s.expires - 60_000 > Date.now()) return s.access
  refreshing ??= tokenRequest({ grant_type: 'refresh_token', refresh_token: s.refresh }).finally(() => (refreshing = null))
  try {
    await refreshing
  } catch (e) {
    // The listener removed Spotifree from their Spotify account, or the sign-in expired: sign out here too.
    if (e instanceof PlaybackError && e.reason === 'signed_out') logoutSpotify()
    throw e
  }
  return useSpotifyAccount.getState().access!
}

/** Spotify's Web API as the signed-in listener (once more with a new token after a 401). */
async function api(path: string, init: RequestInit = {}, retried = false): Promise<Response> {
  const token = await accessToken()
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  if (res.status === 401 && !retried) {
    await accessToken(true)
    return api(path, init, true)
  }
  return res
}

/**
 * Back from Spotify's sign-in (the code /spotify-callback/ left): trade it for tokens and read the
 * account (name, Premium or not). Resolves with a message for the listener, or null when there was nothing to do.
 */
export async function finishSpotifyLogin(): Promise<string | null> {
  const raw = localStorage.getItem(RETURN_KEY)
  if (!raw) return null
  localStorage.removeItem(RETURN_KEY)
  const pkce = JSON.parse(localStorage.getItem(PKCE_KEY) ?? 'null') as { verifier: string; state: string } | null
  localStorage.removeItem(PKCE_KEY)
  const back = JSON.parse(raw) as { code?: string; state?: string; error?: string }
  if (back.error === 'access_denied') return 'Bạn đã hủy đăng nhập Spotify.'
  if (!back.code || !pkce || back.state !== pkce.state) return 'Đăng nhập Spotify không thành công. Thử lại nhé.'
  try {
    await tokenRequest({
      grant_type: 'authorization_code',
      code: back.code,
      redirect_uri: spotifyRedirectUri(),
      code_verifier: pkce.verifier,
    })
  } catch {
    return 'Đăng nhập Spotify không thành công. Thử lại nhé.'
  }
  // Development-mode apps: an account not added under User Management is refused here (403).
  const me = await api('/me').catch(() => null)
  if (!me || !me.ok) {
    logoutSpotify()
    return me?.status === 403
      ? 'Tài khoản Spotify này chưa được thêm vào danh sách người dùng của app (User Management trên trang Spotify for Developers).'
      : 'Không đọc được tài khoản Spotify. Thử lại nhé.'
  }
  const data = await me.json()
  useSpotifyAccount.setState({ name: data.display_name ?? data.id ?? null, product: data.product ?? null })
  if (data.product && data.product !== 'premium')
    return 'Đã đăng nhập Spotify, nhưng tài khoản này không có Premium nên Spotify không cho phát trọn bài ở đây.'
  void connectSpotify()
  return `Đã đăng nhập Spotify: ${data.display_name ?? data.id}. Bấm vào bài hát để nghe trên thanh phát nhạc.`
}

// ---------- The player (a Spotify Connect device named "Spotifree") ----------

export class PlaybackError extends Error {
  reason: 'signed_out' | 'auth_failed' | 'premium' | 'unsupported' | 'device' | 'rate_limited' | 'failed'
  constructor(reason: PlaybackError['reason']) {
    super(reason)
    this.reason = reason
  }
}

export function playbackErrorText(e: unknown): string {
  const r = e instanceof PlaybackError ? e.reason : 'failed'
  return {
    signed_out: 'Đăng nhập Spotify (Premium) để nghe bài này trên thanh phát nhạc.',
    auth_failed: 'Không kết nối được tài khoản Spotify. Thử đăng nhập lại.',
    premium: 'Spotify chỉ cho phát trọn bài với tài khoản Premium.',
    unsupported: 'Trình duyệt này không phát được nhạc Spotify. Dùng Chrome, Edge hoặc Firefox trên máy tính.',
    device: 'Trình phát Spotify chưa sẵn sàng. Thử lại sau giây lát.',
    rate_limited: 'Spotify đang bận. Thử lại sau giây lát.',
    failed: 'Không phát được bài này từ Spotify.',
  }[r]
}

interface SdkTrack {
  id: string | null
  uri: string
  linked_from?: { id: string | null; uri: string | null }
}
interface SdkState {
  paused: boolean
  position: number
  duration: number
  track_window: { current_track: SdkTrack | null; previous_tracks: SdkTrack[] }
}
interface SdkPlayer {
  connect(): Promise<boolean>
  disconnect(): void
  addListener(event: string, cb: (arg: never) => void): boolean
  pause(): Promise<void>
  resume(): Promise<void>
  seek(ms: number): Promise<void>
  setVolume(v: number): Promise<void>
  getCurrentState(): Promise<SdkState | null>
  activateElement(): Promise<void>
}
declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void
    Spotify?: { Player: new (o: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume: number }) => SdkPlayer }
  }
}

let player: SdkPlayer | null = null
let deviceId: string | null = null
let devicePromise: Promise<string> | null = null
let sdkLoaded: Promise<void> | null = null
let volume = 0.7

function loadSdk() {
  sdkLoaded ??= new Promise<void>((resolve, reject) => {
    if (window.Spotify) return resolve()
    window.onSpotifyWebPlaybackSDKReady = () => resolve()
    const s = document.createElement('script')
    s.src = SDK_URL
    s.async = true
    s.onerror = () => {
      sdkLoaded = null
      s.remove()
      reject(new PlaybackError('failed'))
    }
    document.head.appendChild(s)
  })
  return sdkLoaded
}

/** Create the "Spotifree" device and wait until Spotify accepts it. */
export function connectSpotify(): Promise<string> {
  if (!spotifyConnected()) return Promise.reject(new PlaybackError(spotifyPlaybackSupported ? 'signed_out' : 'unsupported'))
  if (deviceId) return Promise.resolve(deviceId)
  devicePromise ??= (async () => {
    useSpotifyPlayer.setState({ status: 'connecting', error: null })
    await loadSdk()
    await accessToken()
    return await new Promise<string>((resolve, reject) => {
      const p = new window.Spotify!.Player({
        name: 'Spotifree',
        getOAuthToken: (cb) => void accessToken().then(cb, () => {}),
        volume,
      })
      const fail = (reason: PlaybackError['reason'], message?: string) => {
        devicePromise = null
        deviceId = null
        useSpotifyPlayer.setState({ status: 'error', error: playbackErrorText(new PlaybackError(reason)) })
        if (message) console.warn('Spotify:', message)
        reject(new PlaybackError(reason))
      }
      p.addListener('ready', ({ device_id }: { device_id: string }) => {
        deviceId = device_id
        useSpotifyPlayer.setState({ status: 'ready', error: null })
        resolve(device_id)
      })
      p.addListener('not_ready', () => {
        deviceId = null
        devicePromise = null
        useSpotifyPlayer.setState({ status: 'connecting' })
      })
      p.addListener('initialization_error', ({ message }: { message: string }) => fail('unsupported', message))
      p.addListener('authentication_error', ({ message }: { message: string }) => fail('auth_failed', message))
      p.addListener('account_error', ({ message }: { message: string }) => fail('premium', message))
      p.addListener('playback_error', ({ message }: { message: string }) => {
        console.warn('Spotify:', message)
        listeners.error?.(new PlaybackError('failed'))
      })
      p.addListener('player_state_changed', (state: SdkState | null) => onState(state))
      player = p
      void p.connect().then((ok) => !ok && fail('failed'))
    })
  })()
  return devicePromise
}

// ---------- Playing one song at a time, for Spotifree's queue ----------

/** The Spotify track id Spotifree asked for, and what is known of its playback. */
let wanted: string | null = null
let last = { paused: true, position: 0, duration: 0, at: 0 }
let endedFor: string | null = null
let tick: ReturnType<typeof setInterval> | undefined

export interface SpotifyProgress {
  paused: boolean
  /** Seconds. */
  position: number
  duration: number
}
const listeners: {
  progress?: (p: SpotifyProgress) => void
  ended?: () => void
  error?: (e: PlaybackError) => void
} = {}

/** Spotifree's player follows the song through these. */
export function onSpotifyPlayback(l: typeof listeners) {
  Object.assign(listeners, l)
}

const isWanted = (t: SdkTrack | null | undefined) => !!t && !!wanted && (t.id === wanted || t.linked_from?.id === wanted)

function emit() {
  const elapsed = last.paused ? 0 : Date.now() - last.at
  const position = Math.min(last.position + elapsed, last.duration || Infinity)
  listeners.progress?.({ paused: last.paused, position: position / 1000, duration: last.duration / 1000 })
}

function onState(state: SdkState | null) {
  if (!wanted) return
  // Playback moved to another device (the Spotify app took over): this one is paused now.
  if (!state) {
    last = { ...last, paused: true, at: Date.now() }
    stopTick()
    return emit()
  }
  const cur = state.track_window.current_track
  const finished = state.track_window.previous_tracks.some(isWanted) && (!isWanted(cur) || (state.paused && state.position === 0))
  if (finished && !last.paused && endedFor !== wanted) {
    // The song ended (Spotify may already be starting one of its own after it): Spotifree plays its next song.
    endedFor = wanted
    stopTick()
    // Spotify's own Autoplay mustn't carry on with a song of its choosing.
    if (!state.paused) void player?.pause().catch(() => {})
    last = { ...last, paused: true, position: last.duration, at: Date.now() }
    emit()
    listeners.ended?.()
    return
  }
  if (!isWanted(cur)) return
  last = { paused: state.paused, position: state.position, duration: state.duration, at: Date.now() }
  if (state.paused) stopTick()
  else startTick()
  emit()
}

function startTick() {
  if (!tick) tick = setInterval(emit, 250)
}
function stopTick() {
  clearInterval(tick)
  tick = undefined
}

/**
 * Must run in the click that starts the music (before anything is awaited): lets the SDK's audio
 * start in browsers that block sound until the page is interacted with.
 */
export function activateSpotify() {
  void player?.activateElement().catch(() => {})
}

/** Play this Spotify track (its 22-character id) on the "Spotifree" device, from `seconds` in. */
export async function playSpotifyTrack(id: string, seconds = 0) {
  wanted = id
  endedFor = null
  last = { paused: true, position: seconds * 1000, duration: last.duration, at: Date.now() }
  stopTick()
  let device = await connectSpotify()
  for (let attempt = 0; ; attempt++) {
    const res = await api(`/me/player/play?device_id=${encodeURIComponent(device)}`, {
      method: 'PUT',
      body: JSON.stringify({ uris: [`spotify:track:${id}`], position_ms: Math.round(seconds * 1000) }),
    })
    if (wanted !== id) return
    if (res.ok) return
    // Right after "ready" Spotify sometimes doesn't know the device yet: wait a moment and try again.
    if (res.status === 404 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)))
      if (attempt === 1) {
        deviceId = null
        devicePromise = null
        player?.disconnect()
        device = await connectSpotify()
      }
      continue
    }
    const body = await res.json().catch(() => ({}))
    if (res.status === 403 && /premium/i.test(body?.error?.reason ?? body?.error?.message ?? '')) throw new PlaybackError('premium')
    if (res.status === 429) throw new PlaybackError('rate_limited')
    throw new PlaybackError(res.status === 404 ? 'device' : 'failed')
  }
}

/** Spotifree moved on to one of its own songs: stop Spotify's. */
export function stopSpotify() {
  if (!wanted) return
  wanted = null
  stopTick()
  void player?.pause().catch(() => {})
}

export const pauseSpotify = () => void player?.pause().catch(() => {})
export const resumeSpotify = () => void player?.resume().catch(() => {})

export function seekSpotify(seconds: number) {
  last = { ...last, position: seconds * 1000, at: Date.now() }
  void player?.seek(Math.round(seconds * 1000)).catch(() => {})
}

/** 0…1, already including mute and the sleep timer's fade. */
export function setSpotifyVolume(v: number) {
  volume = Math.max(0, Math.min(1, v))
  // The SDK treats 0 as "keep the last volume": use a value too quiet to hear instead.
  void player?.setVolume(volume || 0.0001).catch(() => {})
}

/** Signed in earlier on this device: get the player ready, so the first song starts at once. */
export function initSpotifyPlayback(onMessage: (text: string) => void) {
  if (!spotifyPlaybackSupported) return
  void finishSpotifyLogin().then((msg) => {
    if (msg) onMessage(msg)
    else if (spotifyConnected()) connectSpotify().catch(() => {})
  })
}
