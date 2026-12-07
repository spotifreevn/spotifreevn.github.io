import { usePlayer } from '../store/player'
import { useTrackStore } from '../store/tracks'
import type { Track } from '../types'
import { appleSongId, useAppleMusic } from './applemusic'
import { coverFromString } from './format'
import type { MusicTrack } from './music'
import { studioTrackFor } from './studioMatch'

/**
 * Playing songs from the synced catalog (charts, albums, artists) in Spotifree's own player.
 * Each song plays from the best source it has:
 *   1. the same song uploaded in Studio (Spotifree's own file);
 *   2. Apple Music, in full, for a listener who connected an Apple Music account with a subscription.
 * A song with neither is left out of the queue: it only has its 30-second sample (lib/preview), which
 * is never put in the queue as if it were the song.
 */

/** The catalog song as a player track that plays through Apple Music. Null without an Apple Music id. */
export function appleTrack(t: MusicTrack): Track | null {
  const appleId = appleSongId(t.external_url)
  if (!appleId) return null
  return {
    id: `am-${appleId}`,
    title: t.title,
    artistId: t.artist_id ? `mc-ar-${t.artist_id}` : '',
    artistName: t.artist_name,
    albumId: t.album_id ? `mc-al-${t.album_id}` : undefined,
    albumTitle: t.album_title ?? undefined,
    src: '',
    cover: { ...coverFromString(t.id), image: t.artwork_url ?? undefined },
    duration: t.duration_ms ? t.duration_ms / 1000 : undefined,
    appleId,
    preview: t.preview_url ?? undefined,
    appleUrl: t.external_url ?? undefined,
  }
}

export const appleOn = () => useAppleMusic.getState().status === 'connected'

/** The track id the player would use for this song right now, or null when it can't play in full. */
export function playableId(t: MusicTrack, apple = appleOn()): string | null {
  const studio = studioTrackFor(t)
  if (studio) return studio
  if (!apple) return null
  const a = appleSongId(t.external_url)
  return a ? `am-${a}` : null
}

/**
 * Play a list of catalog songs from one of them (or the first), on, like an album: everything that
 * can play in full goes in the queue, in order.
 */
export function playCatalog(list: MusicTrack[], name: string, from?: MusicTrack) {
  const apple = appleOn()
  const ids: string[] = []
  const extra: Track[] = []
  let start = 0
  for (const t of list) {
    const id = playableId(t, apple)
    if (!id) continue
    if (from && t.id === from.id) start = ids.length
    if (id.startsWith('am-')) extra.push(appleTrack(t)!)
    ids.push(id)
  }
  if (!ids.length) return false
  if (extra.length) useTrackStore.getState().addRemote(extra)
  usePlayer.getState().playContext(ids, start, { type: 'search', id: `catalog:${name}`, name })
  return true
}
