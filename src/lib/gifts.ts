/**
 * "Gửi tặng bài hát": a song with a few words, for someone.
 *
 * Two ways: a link (the song, the sender's name and the words travel inside it, so it works for anyone,
 * on Zalo, Messenger…, with nothing stored), or straight to a listener on Spotifree, kept in Supabase
 * (supabase/gifts.sql) and shown in their "Có gì mới".
 */
import { create } from 'zustand'
import { pageLink } from '../components/LibraryMenu'
import { useAuth } from '../store/auth'
import { supabase } from './supabase'
import { t } from './i18n'
import { viError } from './errors'

export const GIFT_MAX = 160

export interface LinkGift {
  /** Track id. */
  s: string
  /** Who it's from. */
  f: string
  /** Their words. */
  m: string
}

export interface Gift {
  id: string
  sender_name: string
  song_id: string
  message: string
  created_at: string
  seen: boolean
}

interface GiftsState {
  items: Gift[]
  /** gifts.sql hasn't been run: gifts in the app are off (links still work). */
  missing: boolean
}

export const useGifts = create<GiftsState>(() => ({ items: [], missing: false }))

const b64 = {
  encode: (s: string) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(s)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, ''),
  decode: (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))),
}

/** The link that opens the gift card. */
export function giftLink(g: LinkGift) {
  const data: LinkGift = { s: g.s, f: g.f.trim().slice(0, 40), m: g.m.trim().slice(0, GIFT_MAX) }
  return pageLink(`/gift/${b64.encode(JSON.stringify(data))}`)
}

/** What a gift link holds, or null when it's broken. */
export function readGiftLink(code: string): LinkGift | null {
  try {
    const g = JSON.parse(b64.decode(code)) as Partial<LinkGift>
    if (typeof g.s !== 'string' || !g.s) return null
    return { s: g.s, f: String(g.f ?? '').slice(0, 40), m: String(g.m ?? '').slice(0, GIFT_MAX) }
  } catch {
    return null
  }
}

const needsSql = (msg: string) => /relation|does not exist|schema cache|could not find the function/i.test(msg)

/** Send a song straight to a listener on Spotifree. Throws a readable message. */
export async function sendGift(to: string, songId: string, message: string) {
  if (!supabase) throw new Error(t('Chưa kết nối máy chủ'))
  const { error } = await supabase.rpc('send_gift', { to_user: to, song: songId, msg: message.trim().slice(0, GIFT_MAX) })
  if (!error) return
  if (needsSql(error.message)) {
    useGifts.setState({ missing: true })
    throw new Error(t('Gửi trong ứng dụng chưa bật. Hãy gửi bằng link.'))
  }
  throw new Error(t(error.message) || viError(error.message))
}

/** Songs given to you (Có gì mới); quietly nothing when signed out or gifts.sql isn't there. */
export async function loadGifts() {
  if (!supabase || !useAuth.getState().user) return useGifts.setState({ items: [] })
  const { data, error } = await supabase.rpc('my_gifts')
  if (error) return useGifts.setState({ items: [], missing: needsSql(error.message) })
  useGifts.setState({ items: (data ?? []) as Gift[], missing: false })
}

export async function markGiftsSeen() {
  const { items } = useGifts.getState()
  if (!supabase || !items.some((g) => !g.seen)) return
  useGifts.setState({ items: items.map((g) => ({ ...g, seen: true })) })
  await supabase.rpc('mark_gifts_seen')
}

/** Look for new gifts now and then while the app is open. */
export function startGifts() {
  void loadGifts()
  useAuth.subscribe((now, before) => now.user?.id !== before.user?.id && void loadGifts())
  setInterval(() => document.visibilityState === 'visible' && void loadGifts(), 120_000)
}
