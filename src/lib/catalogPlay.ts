import { usePlayer } from '../store/player'
import { useTrackStore } from '../store/tracks'
import type { Track } from '../types'
import { appleSongId, useAppleMusic } from './applemusic'
import { coverFromString } from './format'
import type { MusicTrack } from './music'
import { studioTrackFor } from './studioMatch'
import { useYouTubeMatch } from './youtubeMatch'

/**
 * Playing songs from the synced catalog (charts, albums, artists) in Spotifree's own player.
 * Each song plays from the best source it has:
 *   1. the same song uploaded in Studio (Spotifree's own file);
 *   2. Apple Music, in full, for a listener who connected an Apple Music account with a subscription;
 *   3. its official video on YouTube (the artist's channel, VEVO or "- Topic"), in YouTube's
 *      embedded player: free, the video stays visible and YouTube may show its ads.
 * A song with none of these is left out of the queue: it only has its 30-second sample (lib/preview),
 * which is never put in the queue as if it were the song.
 */

/** What every player track made from a catalog song shares. */
function baseTrack(t: MusicTrack): Omit<Track, 'id'> {
  return {
    title: t.title,
    artistId: t.artist_id ? `mc-ar-${t.artist_id}` : '',
    artistName: t.artist_name,
    albumId: t.album_id ? `mc-al-${t.album_id}` : undefined,
    albumTitle: t.album_title ?? undefined,
    src: '',
    cover: { ...coverFromString(t.id), image: t.artwork_url ?? undefined },
    duration: t.duration_ms ? t.duration_ms / 1000 : undefined,
    preview: t.preview_url ?? undefined,
    appleUrl: t.external_url ?? undefined,
  }
}

/** The catalog song as a player track that plays through Apple Music. Null without an Apple Music id. */
export function appleTrack(t: MusicTrack): Track | null {
  const appleId = appleSongId(t.external_url)
  if (!appleId) return null
  return { ...baseTrack(t), id: `am-${appleId}`, appleId }
}

/** The catalog song as a player track that plays from its official YouTube video (found when it plays). */
export function youtubeTrack(t: MusicTrack): Track {
  const id = `yt-${t.id}`
  const had = useTrackStore.getState().remote[id]
  return {
    ...baseTrack(t),
    id,
    catalogId: t.id,
    youtubeId: had?.youtubeId,
    youtubeChannel: had?.youtubeChannel,
  }
}

export const appleOn = () => useAppleMusic.getState().status === 'connected'
export const youtubeOn = () => useYouTubeMatch.getState().status === 'on'

/** The track id the player would use for this song right now, or null when it can't play in full. */
export function playableId(t: MusicTrack, apple = appleOn(), youtube = youtubeOn(), none = useYouTubeMatch.getState().none): string | null {
  const studio = studioTrackFor(t)
  if (studio) return studio
  const a = apple ? appleSongId(t.external_url) : null
  if (a) return `am-${a}`
  if (youtube && !none[t.id]) return `yt-${t.id}`
  return null
}

/**
 * Play a list of catalog songs from one of them (or the first), on, like an album: everything that
 * can play in full goes in the queue, in order.
 */
export function playCatalog(list: MusicTrack[], name: string, from?: MusicTrack) {
  const apple = appleOn()
  const youtube = youtubeOn()
  const ids: string[] = []
  const extra: Track[] = []
  let start = 0
  for (const t of list) {
    const id = playableId(t, apple, youtube)
    if (!id) continue
    if (from && t.id === from.id) start = ids.length
    if (id.startsWith('am-')) extra.push(appleTrack(t)!)
    else if (id.startsWith('yt-')) extra.push(youtubeTrack(t))
    ids.push(id)
  }
  if (!ids.length) return false
  if (extra.length) useTrackStore.getState().addRemote(extra)
  usePlayer.getState().playContext(ids, start, { type: 'search', id: `catalog:${name}`, name })
  return true
}
