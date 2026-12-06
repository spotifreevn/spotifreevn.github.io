import type { User } from '@supabase/supabase-js'
import { create } from 'zustand'
import { supabase } from '../lib/supabase'
import { useLibrary } from './library'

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
}

export const useAuth = create<AuthState>()(() => ({ ready: !supabase, user: null, isAdmin: false, adminChecked: false, sync: 'idle' }))

/** Name shown for a member: the name they signed up with, else the start of their email. */
export const displayName = (u: User | null) =>
  ((u?.user_metadata?.display_name as string | undefined)?.trim() || u?.email?.split('@')[0] || '').trim()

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
  if (error) return useAuth.setState({ sync: 'error' })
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
  db.auth.getSession().then(({ data }) => onUser(data.session?.user ?? null))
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
    if (document.visibilityState === 'visible') void refresh()
    else if (pushTimer) void push()
  })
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
]

export const authMessage = (msg: string) => MESSAGES.find(([re]) => re.test(msg))?.[1] ?? msg

export async function signIn(email: string, password: string) {
  const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw new Error(authMessage(error.message))
}

/** Returns false when the account still has to be confirmed by email. */
export async function signUp(name: string, email: string, password: string) {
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

export async function signOut() {
  if (pushTimer) await push()
  await supabase?.auth.signOut()
}
