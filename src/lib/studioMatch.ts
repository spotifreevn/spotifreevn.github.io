import { albumById, catalogTrackById, tracks } from '../data/catalog'
import type { Track } from '../types'
import { fold, type MusicTrack } from './music'

/**
 * A synced catalog song (Apple charts, iTunes) that is also one of the songs uploaded in Studio:
 * that upload plays in full in the main player instead of the 30-second sample.
 *
 * The sync links them (music_tracks.local_song_id); until it has, or for songs uploaded since,
 * the same title (featured artists aside, versions not) by the same artist counts too.
 */

/** "Tìm Em (feat. Bảo Anh)" and "Tìm Em" are the same song; "Tìm Em (Remix)" is not. */
const titleKey = (title: string) =>
  fold(title.replace(/\s*[([]\s*(feat|ft|with)\b\.?[^)\]]*[)\]]/gi, '').replace(/\s+-\s+(feat|ft)\b\.?.*$/i, ''))

const artistKeys = (names: string) =>
  names
    .split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?|\bvà\b|\bwith\b)\s*/i)
    .map(fold)
    .filter(Boolean)

let index: { size: number; byTitle: Map<string, Track[]> } | null = null

function studioIndex() {
  if (index && index.size === tracks.length) return index.byTitle
  const byTitle = new Map<string, Track[]>()
  for (const t of tracks) {
    if (!t.id.startsWith('db-') || !t.src) continue
    const k = titleKey(t.title)
    byTitle.set(k, [...(byTitle.get(k) ?? []), t])
  }
  index = { size: tracks.length, byTitle }
  return byTitle
}

/** The Studio track id ("db-…") for a catalog song, or null when Studio doesn't have it. */
export function studioTrackFor(t: Pick<MusicTrack, 'title' | 'artist_name' | 'duration_ms'> & { local_song_id?: string | null }) {
  if (t.local_song_id && catalogTrackById[`db-${t.local_song_id}`]) return `db-${t.local_song_id}`
  const candidates = studioIndex().get(titleKey(t.title))
  if (!candidates?.length) return null
  const wanted = new Set(artistKeys(t.artist_name ?? ''))
  const same = candidates.filter((s) => artistKeys(s.artistName).some((a) => wanted.has(a)))
  if (!same.length) return null
  // Several uploads of one song: the closest in length.
  const secs = t.duration_ms ? t.duration_ms / 1000 : null
  return [...same].sort((a, b) => (secs && a.duration && b.duration ? Math.abs(a.duration - secs) - Math.abs(b.duration - secs) : 0))[0].id
}

/** What playing a Studio track from the catalog means: its album (or single), from that song. */
export function studioContext(id: string) {
  const track = catalogTrackById[id]
  const album = track?.albumId ? albumById[track.albumId] : undefined
  if (!track || !album) return null
  const ids = album.trackIds.filter((x: string) => catalogTrackById[x])
  return { ids, start: Math.max(0, ids.indexOf(id)), context: { type: 'album' as const, id: album.id, name: album.title } }
}
