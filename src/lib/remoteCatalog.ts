import { addRemoteCatalog, genreById } from '../data/catalog'
import { isAnalysis } from './analysis'
import type { Album, AlbumType, Artist, Track } from '../types'
import { coverFromString } from './format'
import { isFeatured, joinNames, splitNames } from './names'
import { supabase, type DbAlbum, type DbArtist, type DbSong, type DbSongArtist } from './supabase'

const RELEASE_TYPES: AlbumType[] = ['Album', 'EP', 'Đĩa đơn']

const genreOr = (...ids: (string | null | undefined)[]) => ids.find((g) => g && genreById[g]) ?? 'vn'

/**
 * Load the admin's uploaded music from Supabase into the catalog. Songs
 * without an album become singles ("Đĩa đơn"), like on Spotify. Gives up
 * quietly (offline, not configured) so the rest of the app still works.
 */
export async function loadRemoteCatalog(timeoutMs = 6000) {
  if (!supabase) return
  const db = supabase
  const load = Promise.all([
    db.from('artists').select('*'),
    db.from('albums').select('*').order('created_at', { ascending: false }),
    db.from('songs').select('*').order('created_at', { ascending: false }),
    db.from('song_artists').select('*'),
    // Missing until setup.sql has been run again: then pages show play counts instead.
    db.rpc('monthly_listeners'),
    // Missing until features.sql has been run: then no song shows lyrics.
    db.from('song_lyrics').select('song_id'),
  ])
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))
  const res = await Promise.race([load, timeout]).catch(() => null)
  if (!res) return
  const [a, al, s, sa, ml, ly] = res
  if (a.error || al.error || s.error || sa.error) return
  const dbArtists = a.data as DbArtist[]
  const dbAlbums = al.data as DbAlbum[]
  const dbSongs = s.data as DbSong[]
  const links = sa.data as DbSongArtist[]
  const listeners = ml.error
    ? null
    : new Map((ml.data as { artist_id: string; listeners: number }[]).map((r) => [r.artist_id, Number(r.listeners)]))

  const withLyrics = new Set(ly.error ? [] : (ly.data as { song_id: string }[]).map((r) => r.song_id))

  const performers = new Map<string, string[]>()
  for (const l of [...links].sort((x, y) => x.position - y.position)) {
    performers.set(l.song_id, [...(performers.get(l.song_id) ?? []), l.artist_id])
  }
  const artistName = new Map(dbArtists.map((x) => [x.id, x.name]))
  const idByName = new Map(dbArtists.map((x) => [x.name.trim().toLowerCase(), x.id]))
  /**
   * A shared release is entered in Studio as one "artist" named "Wala, Thắng, Kế Phúc":
   * when every name in it is a real artist, the release belongs to each of them
   * (in their discography, not under "Có sự góp mặt"), like Spotify.
   */
  const mainArtists = (id: string): string[] => {
    const parts = splitNames(artistName.get(id) ?? '')
    const ids = parts.map((n) => idByName.get(n.toLowerCase()))
    return parts.length > 1 && ids.every((x) => x && x !== id) ? (ids as string[]) : [id]
  }
  const performing = new Set(links.map((l) => l.artist_id))
  /**
   * The main artists of a release: everyone credited except those its title names
   * as featured ("1baihat (feat. Kế Phúc)"), like Spotify. Featured artists find it
   * under "Có sự góp mặt" instead of their discography.
   */
  const withoutFeatured = (ids: string[], title: string) => {
    const main = ids.filter((m) => !isFeatured(title, artistName.get(m) ?? ''))
    return main.length ? main : ids
  }
  const releaseArtists = (main: string[]) => ({
    artistId: `db-ar-${main[0]}`,
    ...(main.length > 1
      ? { artistIds: main.map((m) => `db-ar-${m}`), artistName: joinNames(main.map((m) => artistName.get(m) ?? '')) }
      : {}),
  })

  const albums: Album[] = []
  const albumOf = new Map<string, Album>()
  for (const x of dbAlbums) {
    const songs = dbSongs.filter((s) => s.album_id === x.id)
    const album: Album = {
      id: `db-al-${x.id}`,
      title: x.title,
      ...releaseArtists(withoutFeatured(mainArtists(x.artist_id), x.title)),
      genre: genreOr(x.genre, ...songs.map((s) => s.genre)),
      type: RELEASE_TYPES.includes(x.type as AlbumType) ? (x.type as AlbumType) : 'Album',
      year: x.year ?? undefined,
      addedAt: x.created_at,
      trackIds: [],
      cover: { ...coverFromString(x.id), image: x.cover_url ?? songs.find((s) => s.cover_url)?.cover_url ?? undefined },
    }
    albums.push(album)
    albumOf.set(x.id, album)
  }

  const tracks: Track[] = []
  // Oldest first inside albums (track number when given), newest first overall.
  for (const s of [...dbSongs].reverse().sort((x, y) => (x.track_number ?? 1e6) - (y.track_number ?? 1e6))) {
    const ids = performers.get(s.id) ?? []
    if (!ids.length) continue
    let album = s.album_id ? albumOf.get(s.album_id) : undefined
    if (!album) {
      // A single: its own one-song release.
      album = {
        id: `db-single-${s.id}`,
        title: s.title,
        ...releaseArtists(withoutFeatured(ids, s.title)),
        genre: genreOr(s.genre),
        type: 'Đĩa đơn',
        year: s.year ?? undefined,
        addedAt: s.created_at,
        trackIds: [],
        cover: { ...coverFromString(s.id), image: s.cover_url ?? undefined },
      }
      albums.push(album)
    }
    const id = `db-${s.id}`
    album.trackIds.push(id)
    // Its genres, main one first: the song's own, or else its release's.
    const genres = [...new Set([s.genre, ...(s.genres ?? [])].filter((g): g is string => !!g && !!genreById[g]))]
    tracks.push({
      id,
      title: s.title,
      artistId: `db-ar-${ids[0]}`,
      artistIds: ids.map((x) => `db-ar-${x}`),
      artistName: joinNames(ids.map((x) => artistName.get(x) ?? '')),
      albumId: album.id,
      albumTitle: album.title,
      src: s.audio_url,
      duration: s.duration ?? undefined,
      plays: s.plays ?? 0,
      analysis: isAnalysis(s.analysis) ? s.analysis : undefined,
      hasLyrics: withLyrics.has(s.id) || undefined,
      explicit: s.explicit || undefined,
      cover: s.cover_url ? { ...coverFromString(s.id), image: s.cover_url } : album.cover,
      genres: genres.length ? genres : [album.genre],
    })
  }

  // Newest releases first.
  const created = new Map<string, string>()
  for (const x of dbAlbums) created.set(`db-al-${x.id}`, x.created_at)
  for (const s of dbSongs) if (!s.album_id) created.set(`db-single-${s.id}`, s.created_at)
  const visibleAlbums = albums
    .filter((x) => x.trackIds.length > 0)
    .sort((x, y) => (created.get(y.id) ?? '').localeCompare(created.get(x.id) ?? ''))

  const trackById = new Map(tracks.map((tk) => [tk.id, tk]))
  // The "Wala, Thắng, Kế Phúc" stand-in itself gets no page: its releases now belong to each artist.
  const standIns = new Set(dbArtists.filter((x) => mainArtists(x.id).length > 1 && !performing.has(x.id)).map((x) => x.id))
  const artists: Artist[] = dbArtists
    .filter((x) => !standIns.has(x.id))
    .map((x) => {
      const id = `db-ar-${x.id}`
      // Solo releases first for the fallback picture: a shared cover isn't really theirs.
      const own = visibleAlbums.filter((al) => al.artistId === id && !al.artistIds)
      const shared = visibleAlbums.filter((al) => al.artistIds?.includes(id))
      const image = x.image_url ?? [...own, ...shared].find((al) => al.cover.image)?.cover.image
      // Songs per genre across their releases (a song counts for each of its genres): an artist with
      // Indie and V-Pop songs belongs to both genres.
      const songsIn = new Map<string, number>()
      for (const al of [...own, ...shared])
        for (const tid of al.trackIds) for (const g of trackById.get(tid)?.genres ?? [al.genre]) songsIn.set(g, (songsIn.get(g) ?? 0) + 1)
      // Most songs first; on a tie, the genre of their newest release.
      const genres = [...songsIn.keys()].sort((a, b) => songsIn.get(b)! - songsIn.get(a)!)
      return {
        id,
        name: x.name,
        genre: genres[0] ?? 'vn',
        genres,
        cover: { ...coverFromString(x.id), image },
        banner: x.banner_url ?? undefined,
        photo: x.image_url ?? undefined,
        bio: x.bio?.trim() || undefined,
        verified: !!x.verified,
        monthlyListeners: listeners ? (listeners.get(x.id) ?? 0) : undefined,
      }
    })

  addRemoteCatalog({ artists, albums: visibleAlbums, tracks })
}
