import type { User } from '@supabase/supabase-js'
import { create } from 'zustand'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config'
import { isElectron, isNativeApp } from '../lib/platform'
import { supabase } from '../lib/supabase'
import { useLibrary } from './library'
import { toast } from './ui'

/**
 * Member accounts (Supabase Auth) and syncing each member's library
 * (liked songs, playlists, saved albums, followed artists, recently played)
 * to the `user_libraries` table, so it follows them to every device.
 *
 * Guests keep their library in this browser only. Signing in adds the guest's
 * library to the account; signing out clears it from this device.
 */

export type SyncState = 'idle' | 'syncing' | 'synced' | 'error'

interface AuthState {
  /** False until the saved session has been checked (avoids a flash of "Đăng nhập"). */
  ready: boolean
  user: User | null
  isAdmin: boolean
  /** The signed-in account has been checked against the admins list. */
  adminChecked: boolean
  sync: SyncState
  /** "Tiếp tục với Google" is turned on in Supabase (and can work here: a web page, not the apps). */
  google: boolean
  /** Why signing in with Google didn't work, coming back from Google; shown on the sign-in page. */
  oauthError: string | null
  /** Pressed Google on "Đăng nhập" with no account yet: the Google email, shown on the sign-up page. */
  needSignup: string | null
}

export const useAuth = create<AuthState>()(() => ({
  ready: !supabase,
  user: null,
  isAdmin: false,
  adminChecked: false,
  sync: 'idle',
  google: false,
  oauthError: null,
  needSignup: null,
}))

/** Name shown for a member: the name they signed up with (or their Google name), else the start of their email. */
export const displayName = (u: User | null) => {
  const m = u?.user_metadata as Record<string, unknown> | undefined
  const pick = (k: string) => (typeof m?.[k] === 'string' ? (m[k] as string).trim() : '')
  return pick('display_name') || pick('full_name') || pick('name') || (u?.email?.split('@')[0] ?? '').trim()
}

// ---------- library sync ----------

type LibraryData = Pick<
  ReturnType<typeof useLibrary.getState>,
  'liked' | 'playlists' | 'savedAlbums' | 'followedArtists' | 'recent' | 'folders' | 'pinned' | 'addedAt'
>

/** Which account the library in this browser belongs to (null: a guest's). */
const OWNER_KEY = 'spotifree-library-owner'
const getOwner = () => {
  try {
    return localStorage.getItem(OWNER_KEY)
  } catch {
    return null
  }
}
const setOwner = (id: string | null) => {
  try {
    if (id) localStorage.setItem(OWNER_KEY, id)
    else localStorage.removeItem(OWNER_KEY)
  } catch {
    /* storage blocked: sync still works for this visit */
  }
}

const EMPTY: LibraryData = {
  liked: [],
  playlists: [],
  savedAlbums: [],
  followedArtists: [],
  recent: [],
  folders: [],
  pinned: ['liked'],
  addedAt: {},
}

const pick = (s: LibraryData): LibraryData => ({
  liked: s.liked,
  playlists: s.playlists,
  savedAlbums: s.savedAlbums,
  followedArtists: s.followedArtists,
  recent: s.recent,
  folders: s.folders,
  pinned: s.pinned,
  addedAt: s.addedAt,
})

/** Remote data, with anything missing or malformed replaced by empty lists. */
const clean = (d: unknown): LibraryData => {
  const o = (d && typeof d === 'object' ? d : {}) as Partial<LibraryData>
  const arr = <T>(v: T[] | undefined) => (Array.isArray(v) ? v : [])
  return {
    liked: arr(o.liked),
    playlists: arr(o.playlists),
    savedAlbums: arr(o.savedAlbums),
    followedArtists: arr(o.followedArtists),
    recent: arr(o.recent),
    folders: arr(o.folders),
    // Accounts saved before pins existed start with "Bài hát đã thích" pinned.
    pinned: Array.isArray(o.pinned) ? o.pinned : ['liked'],
    addedAt: o.addedAt && typeof o.addedAt === 'object' ? o.addedAt : {},
  }
}

const unionBy = <T>(a: T[], b: T[], key: (x: T) => string) => {
  const seen = new Set(a.map(key))
  return [...a, ...b.filter((x) => !seen.has(key(x)))]
}

/** The account's library plus whatever a guest saved on this device before signing in. */
const merge = (account: LibraryData, guest: LibraryData): LibraryData => ({
  liked: unionBy(account.liked, guest.liked, (l) => l.id).sort((x, y) => y.addedAt - x.addedAt),
  playlists: unionBy(account.playlists, guest.playlists, (p) => p.id),
  savedAlbums: unionBy(account.savedAlbums, guest.savedAlbums, (x) => x),
  followedArtists: unionBy(account.followedArtists, guest.followedArtists, (x) => x),
  recent: unionBy(guest.recent, account.recent, (r) => r.type + ':' + r.id).slice(0, 12),
  folders: unionBy(account.folders, guest.folders, (f) => f.id),
  pinned: unionBy(account.pinned, guest.pinned, (x) => x),
  addedAt: { ...guest.addedAt, ...account.addedAt },
})

let userId: string | null = null
/** updated_at of the remote row as last written or read here. */
let remoteStamp: string | null = null
/** True while copying remote data into the store, so it isn't sent straight back. */
let applying = false
let pushTimer: ReturnType<typeof setTimeout> | undefined
/** The account's library has been loaded; until then nothing is sent, so it can't be overwritten. */
let loaded = false
let pushing = false

const apply = (d: LibraryData) => {
  applying = true
  useLibrary.setState(d)
  applying = false
}

async function push() {
  clearTimeout(pushTimer)
  pushTimer = undefined
  const id = userId
  if (!supabase || !id || !loaded) return
  useAuth.setState({ sync: 'syncing' })
  pushing = true
  const { data, error } = await supabase
    .from('user_libraries')
    .upsert({ user_id: id, data: pick(useLibrary.getState()), updated_at: new Date().toISOString() })
    .select('updated_at')
    .single()
  pushing = false
  if (id !== userId) return
  if (error) {
    // The account is no longer there (deleted in Studio): find out now rather than in an hour.
    if (error.code === '23503') void checkAccount()
    return useAuth.setState({ sync: 'error' })
  }
  remoteStamp = data.updated_at
  useAuth.setState({ sync: 'synced' })
}

/** Load the member's library after signing in (or opening the app signed in). */
async function pull(id: string) {
  if (!supabase) return
  useAuth.setState({ sync: 'syncing' })
  const { data, error } = await supabase.from('user_libraries').select('data, updated_at').eq('user_id', id).maybeSingle()
  if (id !== userId) return
  if (error) return useAuth.setState({ sync: 'error' })

  const owner = getOwner()
  const local = pick(useLibrary.getState())
  setOwner(id)
  loaded = true
  if (!data) {
    // New account: keep what the guest saved (if this device's library was a guest's).
    if (owner && owner !== id) apply(EMPTY)
    return push()
  }
  remoteStamp = data.updated_at
  const remote = clean(data.data)
  if (owner === null) {
    apply(merge(remote, local))
    return push()
  }
  apply(remote)
  useAuth.setState({ sync: 'synced' })
}

/** Back on this tab: pick up changes made on another device. */
async function refresh() {
  const id = userId
  if (!supabase || !id || pushTimer || pushing) return
  if (!loaded) return pull(id)
  const { data } = await supabase.from('user_libraries').select('data, updated_at').eq('user_id', id).maybeSingle()
  if (id !== userId || pushTimer || pushing || !data || data.updated_at === remoteStamp) return
  remoteStamp = data.updated_at
  apply(clean(data.data))
}

async function checkAdmin(id: string) {
  const { data } = await supabase!.from('admins').select('user_id').eq('user_id', id).maybeSingle()
  if (id === userId) useAuth.setState({ isAdmin: !!data, adminChecked: true })
}

function onUser(user: User | null) {
  if (user && refused.has(user.id)) return
  if (user && user.id !== userId && takeGoogleIntent() === 'login' && justMadeByGoogle(user)) {
    void refuseNewAccount(user)
    return
  }
  const prev = userId
  useAuth.setState({ user, ready: true })
  if ((user?.id ?? null) === prev) return
  userId = user?.id ?? null
  remoteStamp = null
  loaded = false
  clearTimeout(pushTimer)
  pushTimer = undefined
  if (user) {
    useAuth.setState({ isAdmin: false, adminChecked: false })
    void pull(user.id)
    void checkAdmin(user.id)
    void checkAccount()
  } else {
    useAuth.setState({ isAdmin: false, adminChecked: false, sync: 'idle' })
    // Signed out: the library belonged to the account, so take it off this device.
    if (prev || getOwner()) {
      setOwner(null)
      apply(EMPTY)
    }
  }
}

export function initAuth() {
  if (!supabase) return
  const db = supabase
  db.auth.getSession().then(({ data }) => {
    onUser(data.session?.user ?? null)
    afterOAuthRedirect()
  })
  void checkProviders()
  // Supabase asks not to await its own calls inside this callback, hence the timeout.
  db.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => onUser(session?.user ?? null), 0)
  })

  useLibrary.subscribe(() => {
    if (applying || !userId) return
    clearTimeout(pushTimer)
    pushTimer = setTimeout(push, 1200)
  })

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkAccount()
      void refresh()
    } else if (pushTimer) void push()
  })
  window.addEventListener('focus', () => void checkAccount())
  setInterval(() => void checkAccount(), CHECK_EVERY)
}

// ---------- account deleted ----------

/** How often an open, visible Spotifree asks whether the signed-in account still exists. */
const CHECK_EVERY = 60_000
const MIN_GAP = 15_000
let lastCheck = 0
let checking = false

/**
 * Signed in to an account that an admin has since deleted (Studio → Thống kê) or whose sign-in was
 * ended: Supabase would only notice when the session is renewed, up to an hour later. Ask now and
 * then (and when coming back to the tab), and sign out here as soon as it's gone. Only Supabase's own
 * answer "no such account / session" counts; being offline never signs anyone out.
 */
async function checkAccount() {
  const id = userId
  if (!supabase || !id || checking || document.visibilityState !== 'visible' || Date.now() - lastCheck < MIN_GAP) return
  checking = true
  lastCheck = Date.now()
  const { error } = await supabase.auth.getUser()
  checking = false
  if (!error || id !== userId || !/^(user_not_found|session_not_found)$/.test(error.code ?? '')) return
  // Nothing more goes to the deleted account; the library on this device was the account's, so it goes too.
  clearTimeout(pushTimer)
  pushTimer = undefined
  loaded = false
  await supabase.auth.signOut({ scope: 'local' })
  toast('Tài khoản đã bị xóa, bạn đã được đăng xuất')
}

// ---------- account actions ----------

const MESSAGES: [RegExp, string][] = [
  [/invalid login credentials/i, 'Sai email hoặc mật khẩu.'],
  [/already registered|already been registered|already exists/i, 'Email này đã có tài khoản. Hãy đăng nhập.'],
  [/email not confirmed/i, 'Email chưa được xác nhận. Mở email Spotifree gửi bạn và bấm vào liên kết xác nhận.'],
  [/signups? not allowed|signup.*disabled/i, 'Spotifree đang tạm đóng đăng ký tài khoản mới.'],
  [/password should be at least|weak.?password/i, 'Mật khẩu quá ngắn: cần ít nhất 6 ký tự.'],
  [/unable to validate email|invalid.*email|email.*invalid/i, 'Email không hợp lệ.'],
  [/rate limit|too many|security purposes/i, 'Bạn thử quá nhiều lần. Đợi một lát rồi thử lại.'],
  [/failed to fetch|network/i, 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'],
  [/provider is not enabled|unsupported provider/i, 'Spotifree chưa bật đăng nhập bằng Google.'],
  [/flow state|code verifier|invalid.*(grant|code)/i, 'Phiên đăng nhập Google đã hết hạn. Thử lại.'],
]

export const authMessage = (msg: string) => MESSAGES.find(([re]) => re.test(msg))?.[1] ?? msg

export async function signIn(email: string, password: string) {
  takeGoogleIntent()
  const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw new Error(authMessage(error.message))
}

/** Returns false when the account still has to be confirmed by email. */
export async function signUp(name: string, email: string, password: string) {
  takeGoogleIntent()
  const { data, error } = await supabase!.auth.signUp({
    email: email.trim(),
    password,
    options: { data: { display_name: name.trim() } },
  })
  if (error) throw new Error(authMessage(error.message))
  // With email confirmation on, an existing email comes back as a user with no identities.
  if (data.user && data.user.identities?.length === 0) throw new Error(authMessage('already registered'))
  return !!data.session
}

// ---------- Google ----------

/** Where to go once signed in with Google (the page is left for Google's, then reloaded). */
const AFTER_LOGIN = 'spotifree-after-login'
/** Which page the Google button was pressed on: from "Đăng nhập" it may only open an account that exists. */
const GOOGLE_INTENT = 'spotifree-google-intent'
type GoogleIntent = 'login' | 'signup'

/** The page the Google button was pressed on (once), or null. */
function takeGoogleIntent() {
  try {
    const intent = sessionStorage.getItem(GOOGLE_INTENT)
    sessionStorage.removeItem(GOOGLE_INTENT)
    return intent
  } catch {
    return null
  }
}

/** This Google sign-in has just made the account: Google only, first signed in when it was created. */
function justMadeByGoogle(u: User) {
  const providers = (u.app_metadata?.providers as string[] | undefined) ?? [u.app_metadata?.provider]
  if (!providers.length || providers.some((p) => p !== 'google') || !u.last_sign_in_at) return false
  return Math.abs(Date.parse(u.last_sign_in_at) - Date.parse(u.created_at)) < 10_000
}

/** Accounts taken back this visit: their sign-in is ignored. */
const refused = new Set<string>()

/**
 * Google from "Đăng nhập" without an account: Google has just made one, so take it back (nothing of
 * it was used: the library on this device wasn't touched) and send them to "Đăng ký".
 */
async function refuseNewAccount(user: User) {
  refused.add(user.id)
  useAuth.setState({ ready: true, needSignup: user.email ?? '', oauthError: null })
  await supabase!.rpc('cancel_google_signup').then(
    () => {},
    () => {},
  )
  await supabase!.auth.signOut({ scope: 'local' })
}

/** Google sign-in needs a web address to come back to: not the Windows app (a file) or the iOS app. */
const oauthPossible = !isElectron && !isNativeApp && location.protocol.startsWith('http')

/** Whether Google is turned on in Supabase (Authentication → Sign In / Providers). */
async function checkProviders() {
  if (!oauthPossible || !SUPABASE_URL) return
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_ANON_KEY } })
    const settings = (await res.json()) as { external?: { google?: boolean } }
    useAuth.setState({ google: !!settings.external?.google })
  } catch {
    /* offline: no Google button this time */
  }
}

/** Leave for Google's sign-in page; Supabase brings the listener back here, signed in. */
export async function signInWithGoogle(next: string, intent: GoogleIntent) {
  try {
    sessionStorage.setItem(AFTER_LOGIN, next)
    sessionStorage.setItem(GOOGLE_INTENT, intent)
  } catch {
    /* storage blocked: they land on the home page */
  }
  useAuth.setState({ oauthError: null, needSignup: null })
  const { error } = await supabase!.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + import.meta.env.BASE_URL, queryParams: { prompt: 'select_account' } },
  })
  if (error) throw new Error(authMessage(error.message))
}

/** The page to open after coming back from Google (once), or null. */
export function takeAfterLogin() {
  try {
    const next = sessionStorage.getItem(AFTER_LOGIN)
    sessionStorage.removeItem(AFTER_LOGIN)
    return next
  } catch {
    return null
  }
}

/** Back from Google: keep what went wrong for the sign-in page, and take Google's details out of the address. */
function afterOAuthRedirect() {
  const url = new URL(location.href)
  const hash = new URLSearchParams(url.hash.slice(1))
  const get = (k: string) => url.searchParams.get(k) ?? hash.get(k)
  const description = get('error_description')
  const code = get('error_code') ?? get('error')
  if (description || code) {
    takeGoogleIntent()
    useAuth.setState({
      oauthError:
        /access_denied/i.test(code ?? '') && !/signup/i.test(description ?? '')
          ? 'Bạn đã hủy đăng nhập bằng Google.'
          : authMessage(description ?? code ?? ''),
    })
  }
  if (!['code', 'error', 'error_code', 'error_description', 'state'].some((k) => url.searchParams.has(k)) && !hash.has('error')) return
  for (const k of ['code', 'error', 'error_code', 'error_description', 'state']) url.searchParams.delete(k)
  history.replaceState(history.state, '', url.pathname + url.search + (hash.has('error') ? '' : url.hash))
}

// ---------- Quên mật khẩu / Xóa tài khoản ----------

/** Where the reset email's link opens (the Windows app runs from files, so the website). */
const resetLink = () =>
  location.protocol === 'file:'
    ? 'https://spotifreevn.github.io/reset-password'
    : location.origin + import.meta.env.BASE_URL + 'reset-password'

/**
 * "Quên mật khẩu": Supabase emails a reset link when an email sender (SMTP) is set up. Without one
 * (or when it refuses), the request goes to the admins, who set a new password in Studio.
 * Says nothing about whether the email has an account.
 */
export async function requestPasswordReset(email: string): Promise<'mail' | 'admin'> {
  const clean = email.trim()
  const { error } = await supabase!.auth.resetPasswordForEmail(clean, { redirectTo: resetLink() })
  if (!error) return 'mail'
  if (/failed to fetch|network/i.test(error.message)) throw new Error(authMessage(error.message))
  const { error: e2 } = await supabase!.rpc('request_password_help', { email: clean })
  if (e2)
    throw new Error(/request_password_help|schema cache/i.test(e2.message) ? 'Spotifree chưa bật chức năng này.' : authMessage(e2.message))
  return 'admin'
}

/** The signed-in listener deletes their own account (and its library), then is signed out here. */
export async function deleteMyAccount() {
  const { error } = await supabase!.rpc('delete_my_account')
  if (error) throw new Error(/delete_my_account|schema cache/i.test(error.message) ? 'Spotifree chưa bật chức năng này.' : error.message)
  clearTimeout(pushTimer)
  pushTimer = undefined
  loaded = false
  await supabase!.auth.signOut({ scope: 'local' })
}

export async function signOut() {
  if (pushTimer) await push()
  await supabase?.auth.signOut()
}
