import { create } from 'zustand'
import { albumById, catalogTrackById, tracksByArtist } from '../data/catalog'
import { supabase } from '../lib/supabase'
import { displayName, useAuth } from './auth'
import { useLibrary } from './library'
import { t } from '../lib/i18n'

/**
 * Giai điệu chung (Spotify's Blend): one playlist that mixes the taste of 2–10
 * members. Each member shares a list of song ids that stands for their taste;
 * the mix is worked out here. Needs an account: blends live in Supabase.
 */

export interface BlendMember {
  userId: string
  name: string
  tracks: string[]
}
export interface Blend {
  id: string
  owner: string
  createdAt: number
  members: BlendMember[]
}

interface BlendState {
  list: Blend[]
  loaded: boolean
  /** The database doesn't have the blend tables yet (setup.sql not run again). */
  missing: boolean
}

export const useBlends = create<BlendState>()(() => ({ list: [], loaded: false, missing: false }))

const MAX_TASTE = 60
const MIX_SIZE = 50

const needsSql = (msg: string) => /relation|does not exist|schema cache|function/i.test(msg)
export const sqlHint = () => t('Cần cập nhật cơ sở dữ liệu: chạy lại file supabase/setup.sql trong Supabase (SQL Editor).')

/** Up to 60 songs that stand for your taste: liked songs, your playlists, artists and albums you saved. */
export function tasteTracks(): string[] {
  const lib = useLibrary.getState()
  const out: string[] = []
  const seen = new Set<string>()
  const add = (id: string | undefined) => {
    if (!id || seen.has(id) || id.startsWith('local-') || out.length >= MAX_TASTE) return
    seen.add(id)
    out.push(id)
  }
  ;[...lib.liked].sort((a, b) => b.addedAt - a.addedAt).forEach((l) => add(l.id))
  for (const p of lib.playlists) p.tracks.forEach((tk) => add(tk.id))
  for (const a of lib.followedArtists)
    tracksByArtist(a)
      .sort((x, y) => (y.plays ?? 0) - (x.plays ?? 0))
      .slice(0, 5)
      .forEach((tk) => add(tk.id))
  for (const al of lib.savedAlbums) albumById[al]?.trackIds.slice(0, 4).forEach(add)
  return out
}

export function blendName(b: Blend) {
  const names = b.members.map((m) => m.name)
  return names.length > 1 ? names.join(' + ') : t('{0} + …', names[0] ?? t('Bạn'))
}

/**
 * The mix: songs that several members have first, then members take turns.
 * Each song says whose taste it came from.
 */
export function mixBlend(b: Blend): { id: string; from: string[] }[] {
  const owners = new Map<string, string[]>()
  for (const m of b.members) for (const tk of m.tracks) if (catalogTrackById[tk]) owners.set(tk, [...(owners.get(tk) ?? []), m.userId])
  const out: { id: string; from: string[] }[] = []
  const used = new Set<string>()
  for (const [id, from] of owners)
    if (from.length > 1 && out.length < MIX_SIZE) {
      out.push({ id, from })
      used.add(id)
    }
  const queues = b.members.map((m) => m.tracks.filter((tk) => catalogTrackById[tk] && !used.has(tk)))
  for (let i = 0; out.length < MIX_SIZE && queues.some((q) => q.length); i = (i + 1) % queues.length) {
    const q = queues[i]
    while (q.length) {
      const id = q.shift()!
      if (used.has(id)) continue
      used.add(id)
      out.push({ id, from: owners.get(id) ?? [] })
      break
    }
  }
  return out
}

/** "Độ hợp gu": how much the members' artists overlap, 0–100. */
export function tasteMatch(b: Blend) {
  if (b.members.length < 2) return null
  const sets = b.members.map(
    (m) => new Set(m.tracks.flatMap((tk) => catalogTrackById[tk]?.artistIds ?? [catalogTrackById[tk]?.artistId]).filter(Boolean)),
  )
  let total = 0
  let pairs = 0
  for (let i = 0; i < sets.length; i++)
    for (let j = i + 1; j < sets.length; j++) {
      const small = Math.min(sets[i].size, sets[j].size)
      if (!small) continue
      const shared = [...sets[i]].filter((a) => sets[j].has(a)).length
      total += shared / small
      pairs++
    }
  return pairs ? Math.round((total / pairs) * 100) : 0
}

/** Load the blends you are in, and share your current taste with them. */
export async function loadBlends() {
  const user = useAuth.getState().user
  if (!supabase || !user) return useBlends.setState({ list: [], loaded: true })
  const { data, error } = await supabase
    .from('blends')
    .select('id, owner, created_at, blend_members(user_id, name, tracks, joined_at)')
    .order('created_at', { ascending: false })
  if (error) return useBlends.setState({ list: [], loaded: true, missing: needsSql(error.message) })
  type Row = {
    id: string
    owner: string
    created_at: string
    blend_members: { user_id: string; name: string; tracks: string[]; joined_at: string }[]
  }
  const list: Blend[] = (data as Row[])
    .map((r) => ({
      id: r.id,
      owner: r.owner,
      createdAt: Date.parse(r.created_at),
      members: [...r.blend_members]
        .sort((a, b) => a.joined_at.localeCompare(b.joined_at))
        .map((m) => ({ userId: m.user_id, name: m.name, tracks: Array.isArray(m.tracks) ? m.tracks : [] })),
    }))
    .filter((b) => b.members.some((m) => m.userId === user.id))
  useBlends.setState({ list, loaded: true, missing: false })

  // Keep your part of each blend up to date with your library.
  const taste = tasteTracks()
  const name = displayName(user) || t('Bạn')
  const stale = list.filter((b) => {
    const me = b.members.find((m) => m.userId === user.id)!
    return me.name !== name || me.tracks.join() !== taste.join()
  })
  if (!stale.length) return
  await Promise.all(
    stale.map((b) =>
      supabase!
        .from('blend_members')
        .update({ name, tracks: taste, updated_at: new Date().toISOString() })
        .eq('blend_id', b.id)
        .eq('user_id', user.id),
    ),
  )
  useBlends.setState((s) => ({
    list: s.list.map((b) =>
      stale.some((x) => x.id === b.id)
        ? { ...b, members: b.members.map((m) => (m.userId === user.id ? { ...m, name, tracks: taste } : m)) }
        : b,
    ),
  }))
}

async function join(id: string) {
  const user = useAuth.getState().user!
  const { error } = await supabase!.rpc('join_blend', {
    blend: id,
    member_name: displayName(user) || t('Bạn'),
    member_tracks: tasteTracks(),
  })
  if (error) throw new Error(needsSql(error.message) && !/Giai điệu|đăng nhập/i.test(error.message) ? sqlHint() : error.message)
}

/** New blend with just you in it; friends join with the invite link. Returns its id. */
export async function createBlend() {
  if (!supabase || !useAuth.getState().user) throw new Error(t('Đăng nhập để tạo Giai điệu chung.'))
  const { data, error } = await supabase.from('blends').insert({}).select('id').single()
  if (error) throw new Error(needsSql(error.message) ? sqlHint() : error.message)
  await join(data.id)
  await loadBlends()
  return data.id as string
}

export async function joinBlend(id: string) {
  if (!supabase || !useAuth.getState().user) throw new Error(t('Đăng nhập để tham gia.'))
  await join(id)
  await loadBlends()
}

/** Leave a blend; the person who made it deletes it for everyone. */
export async function leaveBlend(b: Blend) {
  const user = useAuth.getState().user
  if (!supabase || !user) return
  const { error } =
    b.owner === user.id
      ? await supabase.from('blends').delete().eq('id', b.id)
      : await supabase.from('blend_members').delete().eq('blend_id', b.id).eq('user_id', user.id)
  if (error) throw new Error(error.message)
  const lib = useLibrary.getState()
  if (lib.pinned.includes(`blend:${b.id}`)) lib.togglePin(`blend:${b.id}`)
  useBlends.setState((s) => ({ list: s.list.filter((x) => x.id !== b.id) }))
}

/** Names of a blend's members, for the invite page (works before joining). */
export async function blendInvite(id: string): Promise<string[] | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('blend_invite', { blend: id })
  if (error) return null
  return (data as string[] | null) ?? []
}

/** Load blends whenever someone signs in or out. */
export function initBlends() {
  let last: string | undefined | null = null
  const check = (s: ReturnType<typeof useAuth.getState>) => {
    const id = s.ready ? (s.user?.id ?? undefined) : null
    if (id === last || id === null) return
    last = id
    void loadBlends()
  }
  check(useAuth.getState())
  useAuth.subscribe(check)
}
