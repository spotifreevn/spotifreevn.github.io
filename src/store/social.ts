import { create } from 'zustand'
import { supabase } from '../lib/supabase'
import { displayName, useAuth } from './auth'
import { onPlaylistEdit, useLibrary } from './library'
import { coverFromString } from '../lib/format'
import type { Playlist } from '../types'
import { viError } from '../lib/errors'
import { t } from '../lib/i18n'

/**
 * Mạng xã hội: public profiles, following listeners, playlists shared by link (and on your profile),
 * collaborative playlists. Lives in Supabase (features.sql); everything is private until you share it.
 */

export interface SharedRow {
  id: string
  local_id: string
  name: string
  description: string
  tracks: string[]
  public: boolean
  collaborative: boolean
  invite: string | null
  updated_at: string
}

/** A collaborative playlist someone else owns that you joined. */
export interface Collab {
  id: string
  owner_name: string
  name: string
  tracks: string[]
  joined_at: string
}

interface SocialState {
  loaded: boolean
  /** The tables aren't in the database yet (features.sql not run). */
  missing: boolean
  /** Your public profile (null: private). */
  profile: { name: string; public: boolean } | null
  /** Your shared playlists, by the playlist's id in your library. */
  shared: Record<string, SharedRow>
  collabs: Collab[]
  /** Listeners you follow. */
  following: string[]
}

const empty = { profile: null, shared: {}, collabs: [], following: [] }
export const useSocial = create<SocialState>()(() => ({ loaded: false, missing: false, ...empty }))

export const socialSqlHint = () => t('Cần cập nhật cơ sở dữ liệu: chạy file supabase/features.sql trong Supabase (SQL Editor).')
const needsSql = (msg: string) => /relation|does not exist|schema cache|function/i.test(msg)
/** A readable message for a failed request. */
export const socialError = (msg: string) => (needsSql(msg) ? socialSqlHint() : viError(msg))

const me = () => useAuth.getState().user?.id

/** Songs a playlist shares: files from your computer stay on your computer. */
const shareable = (p: Playlist) => p.tracks.map((tk) => tk.id).filter((id) => !id.startsWith('local-'))

// ---------- loading ----------

let loading: Promise<void> | null = null

export function loadSocial() {
  loading ??= load().finally(() => (loading = null))
  return loading
}

async function load() {
  const uid = me()
  if (!supabase || !uid) return useSocial.setState({ loaded: true, missing: false, ...empty })
  const db = supabase
  const [p, s, c, f] = await Promise.all([
    db.from('profiles').select('name, public').eq('user_id', uid).maybeSingle(),
    db.from('shared_playlists').select('*').eq('owner', uid),
    db.rpc('my_collab_playlists'),
    db.from('follows').select('followee'),
  ])
  if (me() !== uid) return
  const err = p.error ?? s.error ?? c.error ?? f.error
  if (err) return useSocial.setState({ loaded: true, missing: needsSql(err.message), ...empty })
  const shared: Record<string, SharedRow> = {}
  for (const row of s.data as SharedRow[]) shared[row.local_id] = row
  useSocial.setState({
    loaded: true,
    missing: false,
    profile: p.data as SocialState['profile'],
    shared,
    collabs: c.data as Collab[],
    following: (f.data as { followee: string }[]).map((r) => r.followee),
  })
  for (const row of Object.values(shared)) {
    pushed[row.local_id] = snapshot(row)
    if (row.collaborative) applyServerTracks(row.local_id, row.tracks)
  }
  // Shared playlists whose library copy was changed elsewhere (another device) catch up.
  schedulePush()
}

// ---------- profile and following ----------

/** Turn your public profile on (with this name) or off. */
export async function setPublicProfile(on: boolean, name?: string) {
  const uid = me()
  if (!supabase || !uid) return
  const n =
    (name ?? useSocial.getState().profile?.name ?? displayName(useAuth.getState().user) ?? '').trim().slice(0, 60) || t('Người nghe')
  const { error } = await supabase.from('profiles').upsert({ user_id: uid, name: n, public: on, updated_at: new Date().toISOString() })
  if (error) throw new Error(socialError(error.message))
  useSocial.setState({ profile: { name: n, public: on } })
}

export async function follow(userId: string) {
  const uid = me()
  if (!supabase || !uid) return
  const { error } = await supabase.from('follows').insert({ follower: uid, followee: userId })
  if (error && error.code !== '23505') throw new Error(socialError(error.message))
  useSocial.setState((s) => ({ following: [userId, ...s.following.filter((x) => x !== userId)] }))
}

export async function unfollow(userId: string) {
  const uid = me()
  if (!supabase || !uid) return
  const { error } = await supabase.from('follows').delete().eq('follower', uid).eq('followee', userId)
  if (error) throw new Error(socialError(error.message))
  useSocial.setState((s) => ({ following: s.following.filter((x) => x !== userId) }))
}

// ---------- sharing your playlists ----------

const token = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')

/**
 * Share a playlist from your library (or change how): `public` shows it on your profile; `collaborative`
 * lets people you invite add and remove songs. Returns the shared copy.
 */
export async function sharePlaylist(localId: string, opts: { public?: boolean; collaborative?: boolean } = {}) {
  const uid = me()
  const p = useLibrary.getState().playlists.find((x) => x.id === localId)
  if (!supabase || !uid || !p) throw new Error(t('Không tìm thấy danh sách phát'))
  const had = useSocial.getState().shared[localId]
  const collaborative = opts.collaborative ?? had?.collaborative ?? false
  const row = {
    owner: uid,
    local_id: localId,
    name: p.name.trim().slice(0, 100) || t('Danh sách phát'),
    description: p.description.slice(0, 300),
    public: opts.public ?? had?.public ?? false,
    collaborative,
    invite: collaborative ? (had?.invite ?? token()) : null,
    updated_at: new Date().toISOString(),
    // A collaborative playlist's songs are changed song by song (others' changes kept).
    ...(had?.collaborative ? {} : { tracks: shareable(p) }),
  }
  const { data, error } = await supabase.from('shared_playlists').upsert(row, { onConflict: 'owner,local_id' }).select().single()
  if (error) throw new Error(socialError(error.message))
  const saved = data as SharedRow
  pushed[localId] = snapshot(saved)
  useSocial.setState((s) => ({ shared: { ...s.shared, [localId]: saved } }))
  return saved
}

/** Stop sharing: the link stops working, collaborators lose access. Your playlist stays in your library. */
export async function unsharePlaylist(localId: string) {
  const row = useSocial.getState().shared[localId]
  if (!supabase || !row) return
  const { error } = await supabase.from('shared_playlists').delete().eq('id', row.id)
  if (error) throw new Error(socialError(error.message))
  delete pushed[localId]
  useSocial.setState((s) => {
    const shared = { ...s.shared }
    delete shared[localId]
    return { shared }
  })
}

// ---------- keeping shared copies up to date ----------

type Snap = { name: string; description: string; tracks: string[] }
/** What the shared copy holds, as last sent / received. */
const pushed: Record<string, Snap> = {}
const snapshot = (r: Snap): Snap => ({ name: r.name, description: r.description, tracks: [...r.tracks] })
let applying = false
let pushTimer: ReturnType<typeof setTimeout> | undefined

function schedulePush() {
  clearTimeout(pushTimer)
  pushTimer = setTimeout(() => void pushChanges(), 1500)
}

/** Send renamed playlists and (not collaborative) new song lists; deleting the playlist stops sharing it. */
async function pushChanges() {
  if (!supabase || !me()) return
  const { shared } = useSocial.getState()
  const playlists = useLibrary.getState().playlists
  for (const [localId, row] of Object.entries(shared)) {
    const p = playlists.find((x) => x.id === localId)
    if (!p) {
      await unsharePlaylist(localId).catch(() => {})
      continue
    }
    const last = pushed[localId]
    const name = p.name.trim().slice(0, 100) || row.name
    const description = p.description.slice(0, 300)
    const tracks = shareable(p)
    const patch: Partial<SharedRow> = {}
    if (name !== last?.name) patch.name = name
    if (description !== last?.description) patch.description = description
    if (!row.collaborative && tracks.join('\n') !== last?.tracks.join('\n')) patch.tracks = tracks
    if (!Object.keys(patch).length) continue
    const { error } = await supabase
      .from('shared_playlists')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', row.id)
    if (error) continue
    pushed[localId] = { name, description, tracks: patch.tracks ?? last?.tracks ?? tracks }
    useSocial.setState((s) => ({ shared: { ...s.shared, [localId]: { ...s.shared[localId], ...patch } } }))
  }
}

/** The collaborative playlist's songs as they are on the server, into your library's copy (your local files kept). */
function applyServerTracks(localId: string, ids: string[]) {
  const lib = useLibrary.getState()
  const p = lib.playlists.find((x) => x.id === localId)
  if (!p) return
  const now = Date.now()
  const added = new Map(p.tracks.map((tk) => [tk.id, tk.addedAt]))
  const next = [...ids.map((id) => ({ id, addedAt: added.get(id) ?? now })), ...p.tracks.filter((tk) => tk.id.startsWith('local-'))]
  pushed[localId] = { ...(pushed[localId] ?? { name: p.name, description: p.description }), tracks: [...ids] }
  if (next.map((tk) => tk.id).join('\n') === p.tracks.map((tk) => tk.id).join('\n')) return
  applying = true
  useLibrary.setState({ playlists: lib.playlists.map((x) => (x.id === localId ? { ...x, tracks: next } : x)) })
  applying = false
}

/** Change songs in a collaborative playlist (yours or one you joined); returns its songs afterwards. */
export async function editCollab(sharedId: string, add: string[], remove: string[]) {
  if (!supabase) throw new Error(t('Chưa kết nối máy chủ'))
  const { data, error } = await supabase.rpc('edit_collab_playlist', { pid: sharedId, add_tracks: add, remove_tracks: remove })
  if (error) throw new Error(socialError(error.message))
  const tracks = data as string[]
  const s = useSocial.getState()
  const mine = Object.values(s.shared).find((r) => r.id === sharedId)
  if (mine) {
    applyServerTracks(mine.local_id, tracks)
    useSocial.setState((st) => ({ shared: { ...st.shared, [mine.local_id]: { ...mine, tracks } } }))
  }
  useSocial.setState((st) => ({ collabs: st.collabs.map((c) => (c.id === sharedId ? { ...c, tracks } : c)) }))
  return tracks
}

/** Fetch your collaborative playlists' songs again (others may have changed them). */
export async function refreshCollabs() {
  if (!supabase || !me()) return
  const own = Object.values(useSocial.getState().shared).filter((r) => r.collaborative)
  if (own.length) {
    const { data } = await supabase
      .from('shared_playlists')
      .select('*')
      .in(
        'id',
        own.map((r) => r.id),
      )
    for (const row of (data ?? []) as SharedRow[]) {
      applyServerTracks(row.local_id, row.tracks)
      useSocial.setState((s) => ({ shared: { ...s.shared, [row.local_id]: row } }))
    }
  }
  const c = await supabase.rpc('my_collab_playlists')
  if (!c.error) useSocial.setState({ collabs: c.data as Collab[] })
}

// Songs added / removed by hand in your library: a collaborative playlist sends just that change.
onPlaylistEdit((localId, added, removed) => {
  const row = useSocial.getState().shared[localId]
  if (!row?.collaborative || applying) return
  const add = added.filter((id) => !id.startsWith('local-'))
  const remove = removed.filter((id) => !id.startsWith('local-'))
  if (add.length || remove.length) void editCollab(row.id, add, remove).catch(() => {})
})

// Renames and (not collaborative) song lists follow the library.
useLibrary.subscribe(() => {
  if (!applying && Object.keys(useSocial.getState().shared).length) schedulePush()
})

// Signed in / out (or another account): load again.
let lastUser: string | undefined
useAuth.subscribe((s) => {
  const id = s.user?.id
  if (id === lastUser) return
  lastUser = id
  for (const k of Object.keys(pushed)) delete pushed[k]
  useSocial.setState({ loaded: false, ...empty })
  if (id) void loadSocial()
})

if (useAuth.getState().user) {
  lastUser = useAuth.getState().user!.id
  void loadSocial()
}

// Back to the app: others may have changed a collaborative playlist (at most every 30 seconds).
let lastRefresh = 0
const refreshSoon = () => {
  if (document.visibilityState !== 'visible' || Date.now() - lastRefresh < 30_000) return
  lastRefresh = Date.now()
  void refreshCollabs()
}
document.addEventListener('visibilitychange', refreshSoon)
window.addEventListener('focus', refreshSoon)

/** A shared playlist's songs as a Playlist (for its cover). */
export const asPlaylist = (id: string, name: string, tracks: string[]): Playlist => ({
  id,
  name,
  description: '',
  tracks: tracks.map((tk) => ({ id: tk, addedAt: 0 })),
  createdAt: 0,
  cover: coverFromString(id),
})

/** Links to share. */
export const sharedPath = (id: string) => `/shared/${id}`
export const invitePath = (row: Pick<SharedRow, 'id' | 'invite'>) => `/shared/${row.id}?invite=${row.invite}`
