/**
 * Full-length playback through the listener's own Spotify Premium account,
 * with Spotify's Web Playback SDK: Spotifree becomes a Spotify Connect device
 * ("Spotifree") and plays the song's audio, no video.
 *
 * - Sign-in uses the Authorization Code flow with PKCE, so no secret is needed.
 * - Needs a Spotify app (Client ID) from https://developer.spotify.com/dashboard.
 *   In development mode Spotify allows up to 5 listeners, added by email.
 * - The SDK only runs in desktop browsers (Chrome, Edge, Firefox, Safari on Mac),
 *   not on phones and not in the Windows app (no Widevine DRM in Electron).
 */
import { create } from 'zustand'
import type { Track } from '../types'
import { isElectron, isIOS, isNativeApp } from './platform'

/* Minimal typings for the Web Playback SDK. */
export interface SpotifyPlaybackState {
  paused: boolean
  position: number
  duration: number
  track_window: { current_track: { uri: string } | null; previous_tracks: { uri: string }[] }
}
interface SpotifyPlayer {
  connect(): Promise<boolean>
  disconnect(): void
  addListener(event: string, cb: (arg: any) => void): void // eslint-disable-line @typescript-eslint/no-explicit-any
  getCurrentState(): Promise<SpotifyPlaybackState | null>
  pause(): Promise<void>
  resume(): Promise<void>
  togglePlay(): Promise<void>
  seek(ms: number): Promise<void>
  setVolume(v: number): Promise<void>
  activateElement(): Promise<void>
}
declare global {
  interface Window {
    Spotify?: { Player: new (opts: object) => SpotifyPlayer }
    onSpotifyWebPlaybackSDKReady?: () => void
  }
}

const KEYS = {
  clientId: 'spotifree-spotify-client-id',
  token: 'spotifree-spotify-token',
  verifier: 'spotifree-spotify-verifier',
  state: 'spotifree-spotify-state',
  uris: 'spotifree-spotify-uris',
}
const SCOPES = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state'

/** Set at build time with VITE_SPOTIFY_CLIENT_ID, or pasted by the user in the connect dialog. */
const BUILT_IN_CLIENT_ID: string = import.meta.env.VITE_SPOTIFY_CLIENT_ID ?? ''
export const getClientId = () => localStorage.getItem(KEYS.clientId) || BUILT_IN_CLIENT_ID
export const hasBuiltInClientId = !!BUILT_IN_CLIENT_ID
export const setClientId = (id: string) => localStorage.setItem(KEYS.clientId, id.trim())

/** The address Spotify sends the listener back to; it must be listed in the Spotify app's settings. */
export const redirectUri = () => location.origin + import.meta.env.BASE_URL

/** Whether full-length Spotify playback can work here at all. */
export const spotifySupported =
  !isElectron && !isNativeApp && !isIOS && !/Android/i.test(navigator.userAgent) && location.protocol.startsWith('http')

/** Open a song on Spotify (app or web) — works everywhere, no sign-in needed. */
export const spotifySearchUrl = (t: Pick<Track, 'title' | 'artistName'>) =>
  `https://open.spotify.com/search/${encodeURIComponent(`${t.title} ${t.artistName}`)}`

interface SpotifyStore {
  status: 'off' | 'connecting' | 'ready' | 'error'
  error?: string
  user?: { name: string; image?: string }
  deviceId?: string
  dialogOpen: boolean
}
export const useSpotify = create<SpotifyStore>()(() => ({ status: 'off', dialogOpen: false }))
export const spotifyReady = () => useSpotify.getState().status === 'ready' && !!useSpotify.getState().deviceId

// ---------- sign-in (PKCE) ----------
const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const randomString = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)))

export async function login() {
  const clientId = getClientId()
  if (!clientId) return
  const verifier = randomString(48)
  const state = randomString(12)
  localStorage.setItem(KEYS.verifier, verifier)
  localStorage.setItem(KEYS.state, state)
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  location.href = `https://accounts.spotify.com/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SCOPES,
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
  })}`
}

interface Token {
  access: string
  refresh: string
  expiresAt: number
}
const loadToken = (): Token | null => {
  try {
    return JSON.parse(localStorage.getItem(KEYS.token) ?? 'null')
  } catch {
    return null
  }
}
const saveToken = (j: { access_token: string; refresh_token?: string; expires_in: number }, prev?: Token | null) => {
  const t: Token = {
    access: j.access_token,
    refresh: j.refresh_token ?? prev?.refresh ?? '',
    expiresAt: Date.now() + j.expires_in * 1000,
  }
  localStorage.setItem(KEYS.token, JSON.stringify(t))
  return t
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: getClientId(), ...body }),
  })
  if (!res.ok) throw new Error(`token ${res.status}`)
  return res.json()
}

/** Finishes sign-in when Spotify redirects back with ?code=…; returns true if it did. */
export async function handleRedirect() {
  const params = new URLSearchParams(location.search)
  const code = params.get('code')
  const state = params.get('state')
  const error = params.get('error')
  if (!code && !error) return false
  const clean = () => history.replaceState(null, '', location.pathname + location.hash)
  if (error || state !== localStorage.getItem(KEYS.state)) {
    clean()
    useSpotify.setState({ status: 'error', error: error === 'access_denied' ? 'Bạn đã hủy kết nối Spotify.' : 'Kết nối Spotify không thành công.' })
    return true
  }
  try {
    const j = await tokenRequest({
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: redirectUri(),
      code_verifier: localStorage.getItem(KEYS.verifier) ?? '',
    })
    saveToken(j)
  } catch {
    useSpotify.setState({ status: 'error', error: 'Kết nối Spotify không thành công. Kiểm tra Client ID và Redirect URI.' })
  }
  localStorage.removeItem(KEYS.verifier)
  localStorage.removeItem(KEYS.state)
  clean()
  return true
}

let refreshing: Promise<Token | null> | null = null
async function accessToken(): Promise<string | null> {
  let t = loadToken()
  if (!t) return null
  if (Date.now() > t.expiresAt - 60_000) {
    refreshing ??= tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh })
      .then((j) => saveToken(j, t))
      .catch(() => {
        logout('Phiên Spotify đã hết hạn, hãy kết nối lại.')
        return null
      })
      .finally(() => (refreshing = null))
    t = await refreshing
  }
  return t?.access ?? null
}

async function api(path: string, init: RequestInit = {}) {
  const token = await accessToken()
  if (!token) throw new Error('not signed in')
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
  })
  if (res.status === 204) return null
  if (!res.ok) throw Object.assign(new Error(`spotify ${res.status}`), { status: res.status })
  return res.json()
}

export function logout(error?: string) {
  localStorage.removeItem(KEYS.token)
  player?.disconnect()
  player = null
  useSpotify.setState({ status: error ? 'error' : 'off', error, user: undefined, deviceId: undefined })
}

// ---------- the player ----------
let player: SpotifyPlayer | null = null
let stateHandler: (s: SpotifyPlaybackState | null) => void = () => {}
export const onSpotifyState = (cb: typeof stateHandler) => (stateHandler = cb)

function loadSdk() {
  return new Promise<void>((resolve, reject) => {
    if (window.Spotify) return resolve()
    window.onSpotifyWebPlaybackSDKReady = () => resolve()
    const s = document.createElement('script')
    s.src = 'https://sdk.scdn.co/spotify-player.js'
    s.async = true
    s.onerror = () => reject(new Error('sdk'))
    document.head.appendChild(s)
  })
}

/** Connects the player if the listener has signed in before. Call once at start-up. */
export async function initSpotify(volume: number) {
  if (!spotifySupported || !loadToken() || player) return
  useSpotify.setState({ status: 'connecting', error: undefined })
  try {
    const me = await api('/me')
    useSpotify.setState({ user: { name: me.display_name ?? me.id, image: me.images?.[0]?.url } })
    if (me.product && me.product !== 'premium') {
      return logout('Nghe trọn bài qua Spotify cần tài khoản Spotify Premium.')
    }
  } catch (e) {
    const status = (e as { status?: number }).status
    return logout(
      status === 403
        ? 'Tài khoản này chưa được thêm vào app Spotify (User Management trên developer.spotify.com).'
        : 'Không kết nối được Spotify.',
    )
  }
  try {
    await loadSdk()
  } catch {
    return useSpotify.setState({ status: 'error', error: 'Không tải được trình phát Spotify.' })
  }
  const p = new window.Spotify!.Player({
    name: 'Spotifree',
    volume,
    getOAuthToken: (cb: (t: string) => void) => accessToken().then((t) => t && cb(t)),
  })
  p.addListener('ready', ({ device_id }: { device_id: string }) => useSpotify.setState({ status: 'ready', deviceId: device_id }))
  p.addListener('not_ready', () => useSpotify.setState({ deviceId: undefined }))
  p.addListener('account_error', () => logout('Nghe trọn bài qua Spotify cần tài khoản Spotify Premium.'))
  p.addListener('authentication_error', () => logout('Phiên Spotify đã hết hạn, hãy kết nối lại.'))
  p.addListener('initialization_error', () =>
    useSpotify.setState({ status: 'error', error: 'Trình duyệt này không phát được Spotify (cần Chrome, Edge, Firefox hoặc Safari trên máy tính).' }),
  )
  p.addListener('player_state_changed', (s: SpotifyPlaybackState | null) => stateHandler(s))
  player = p
  await p.connect()
}

// ---------- finding songs ----------
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const coreTitle = (s: string) => norm(s.replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, ''))

let uriCache: Record<string, string | null> = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEYS.uris) ?? '{}')
  } catch {
    return {}
  }
})()

/** The Spotify URI of a catalog song (searched once, then remembered). null when Spotify doesn't have it. */
export async function findOnSpotify(t: Track): Promise<string | null> {
  if (t.id in uriCache) return uriCache[t.id]
  const title = t.title.replace(/\s*\((feat|ft)\.[^)]*\)/i, '')
  const firstArtist = t.artistName.split(/,|&| x /)[0].trim()
  const res = await api(
    `/search?${new URLSearchParams({ q: `track:${title} artist:${firstArtist}`, type: 'track', limit: '10', market: 'from_token' })}`,
  )
  const want = coreTitle(title)
  const artist = norm(firstArtist)
  type Item = { uri: string; name: string; artists: { name: string }[] }
  const items: Item[] = res?.tracks?.items ?? []
  const hit =
    items.find((i) => coreTitle(i.name) === want && i.artists.some((a) => norm(a.name) === artist)) ??
    items.find((i) => coreTitle(i.name) === want) ??
    null
  uriCache[t.id] = hit?.uri ?? null
  localStorage.setItem(KEYS.uris, JSON.stringify(uriCache))
  return uriCache[t.id]
}

export const spotify = {
  async play(uri: string) {
    const deviceId = useSpotify.getState().deviceId
    if (!player || !deviceId) throw new Error('not ready')
    await player.activateElement().catch(() => {})
    await api(`/me/player/play?device_id=${deviceId}`, { method: 'PUT', body: JSON.stringify({ uris: [uri] }) })
  },
  pause: () => player?.pause(),
  resume: () => player?.resume(),
  seek: (seconds: number) => player?.seek(Math.round(seconds * 1000)),
  setVolume: (v: number) => player?.setVolume(v),
  state: () => player?.getCurrentState() ?? Promise.resolve(null),
}
