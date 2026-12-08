import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { albumArtistIds, albums } from '../data/catalog'
import { UPDATES } from '../data/updates'
import { useLibrary } from '../store/library'
import type { Album } from '../types'
import { t } from './i18n'

/**
 * "Có gì mới" (the bell in the top bar): new releases from followed artists,
 * other new music on Spotifree, and app updates.
 */
export type NotificationKind = 'release' | 'new' | 'app'

export interface Notification {
  id: string
  kind: NotificationKind
  time: number
  album?: Album
  title: string
  text: string
}

const DAY = 864e5

export const useNotificationsSeen = create<{ seenAt: number }>()(
  // First visit: only the last two weeks count as unread.
  persist(() => ({ seenAt: Date.now() - 14 * DAY }), { name: 'spotifree-notifications' }),
)

export const markNotificationsSeen = () => useNotificationsSeen.setState({ seenAt: Date.now() })

function build(followed: string[]): Notification[] {
  const following = new Set(followed)
  const recent = albums
    .filter((a) => a.addedAt && a.trackIds.length)
    .map((a) => ({ a, time: Date.parse(a.addedAt!) }))
    .filter((x) => Date.now() - x.time < 120 * DAY)
    .sort((x, y) => y.time - x.time)

  const releases: Notification[] = recent
    .filter((x) => albumArtistIds(x.a).some((id) => following.has(id)))
    .map(({ a, time }) => ({ id: `release:${a.id}`, kind: 'release', time, album: a, title: a.title, text: t(a.type) }))
  const discover: Notification[] = recent
    .filter((x) => !albumArtistIds(x.a).some((id) => following.has(id)))
    .slice(0, 8)
    .map(({ a, time }) => ({ id: `new:${a.id}`, kind: 'new', time, album: a, title: a.title, text: t(a.type) }))
  const app: Notification[] = UPDATES.map((u, i) => ({
    id: `app:${u.version}`,
    kind: 'app',
    // Same-day updates keep their order (newest first).
    time: Date.parse(u.date) + (UPDATES.length - i) * 1000,
    title: u.title,
    text: u.items.join(' '),
  }))
  return [...releases, ...discover, ...app].sort((x, y) => y.time - x.time)
}

export function useNotifications() {
  const followed = useLibrary((s) => s.followedArtists)
  const seenAt = useNotificationsSeen((s) => s.seenAt)
  const items = build(followed)
  const unread = items.filter((n) => n.time > seenAt).length
  return { items, unread, seenAt }
}
