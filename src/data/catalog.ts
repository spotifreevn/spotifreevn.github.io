import { coverFromString } from '../lib/format'
import type { Album, AlbumType, Artist, Genre, Track } from '../types'
import raw from './catalog.json'

/**
 * Two sources:
 * - Vietnamese music the admin uploads on /admin, stored in Supabase and added
 *   at start-up with addRemoteCatalog() (see lib/remoteCatalog.ts).
 * - catalog.json (`node scripts/fetch-catalog.mjs`): free Creative Commons
 *   music from Jamendo, with licenses and links shown as credit.
 *
 * The lists below are filled in place, so every import sees the uploaded music.
 */
export const catalogSource = raw.source

/** Genres the admin can pick for uploaded songs and albums. */
export const VN_GENRES: Genre[] = [
  { id: 'vpop', name: 'V-Pop', color: '#e8115b', group: 'vn' },
  { id: 'genz', name: 'Gen Z Việt', color: '#8c1932', group: 'vn' },
  { id: 'rap', name: 'Rap Việt', color: '#ba5d07', group: 'vn' },
  { id: 'indie', name: 'Indie Việt', color: '#477d95', group: 'vn' },
  { id: 'ballad', name: 'Ballad', color: '#8d67ab', group: 'vn' },
  { id: 'rnb', name: 'R&B & Soul', color: '#1e3264', group: 'vn' },
  { id: 'chill', name: 'Chill & Lo-fi', color: '#27856a', group: 'vn' },
  { id: 'folk', name: 'Dân gian đương đại', color: '#e13300', group: 'vn' },
  { id: 'bolero', name: 'Bolero & Trữ tình', color: '#a56752', group: 'vn' },
  { id: 'trinh', name: 'Nhạc Trịnh', color: '#503750', group: 'vn' },
  { id: 'edm', name: 'EDM Việt', color: '#0d73ec', group: 'vn' },
  { id: 'rock', name: 'Rock Việt', color: '#e91429', group: 'vn' },
  { id: 'tet', name: 'Nhạc Tết', color: '#d84000', group: 'vn' },
  { id: 'vn', name: 'Nhạc Việt khác', color: '#3d5a80', group: 'vn' },
]

const ccGenreList: Genre[] = raw.genres.map((g) => ({ ...g, group: 'cc' as const }))

export const genres: Genre[] = [...VN_GENRES, ...ccGenreList]
export const genreById: Record<string, Genre> = Object.fromEntries(genres.map((g) => [g.id, g]))
export const ccGenres = ccGenreList
/** Vietnamese genres that have music (updated when the uploaded catalog loads). */
export let vnGenres: Genre[] = []

export const typeFor = (count: number): AlbumType => (count >= 4 ? 'Album' : count >= 2 ? 'EP' : 'Đĩa đơn')

export const artists: Artist[] = raw.artists.map((a) => ({
  id: a.id,
  name: a.name,
  genre: a.genre,
  sourceUrl: a.sourceUrl,
  cover: { ...coverFromString(a.id), image: a.image },
}))

export const albums: Album[] = raw.albums.map((a) => ({
  id: a.id,
  title: a.title,
  artistId: a.artistId,
  genre: a.genre,
  type: typeFor(a.trackIds.length),
  trackIds: a.trackIds,
  sourceUrl: a.sourceUrl,
  cover: { ...coverFromString(a.id), image: a.image },
}))

export const artistById: Record<string, Artist> = Object.fromEntries(artists.map((a) => [a.id, a]))
export const albumById: Record<string, Album> = Object.fromEntries(albums.map((a) => [a.id, a]))

export const tracks: Track[] = raw.tracks.map((t) => ({
  id: t.id,
  title: t.title,
  artistId: t.artistId,
  artistName: t.artistName,
  albumId: t.albumId,
  albumTitle: t.albumTitle,
  src: t.src,
  duration: t.duration,
  license: t.license,
  licenseUrl: t.licenseUrl,
  sourceUrl: t.sourceUrl,
  cover: albumById[t.albumId]?.cover ?? { ...coverFromString(t.id), image: t.image },
}))

export const catalogTrackById: Record<string, Track> = Object.fromEntries(tracks.map((t) => [t.id, t]))

/** Biggest releases first. */
export const albumsByArtist = (artistId: string) =>
  albums.filter((a) => a.artistId === artistId).sort((a, b) => b.trackIds.length - a.trackIds.length)

/** An artist's tracks: their own albums in order, then songs they're featured on. */
export const tracksByArtist = (artistId: string) => {
  const own = albumsByArtist(artistId).flatMap((a) => a.trackIds.map((id) => catalogTrackById[id]).filter(Boolean))
  const ownIds = new Set(own.map((t) => t.id))
  const featured = tracks.filter((t) => !ownIds.has(t.id) && t.artistIds?.includes(artistId))
  return [...own, ...featured]
}

export const tracksByGenre = (genreId: string) =>
  albums.filter((a) => a.genre === genreId).flatMap((a) => a.trackIds.map((id) => catalogTrackById[id]).filter(Boolean))

export const albumsByGenre = (genreId: string) =>
  albums.filter((a) => a.genre === genreId).sort((a, b) => b.trackIds.length - a.trackIds.length)

export const artistsByGenre = (genreId: string) => artists.filter((a) => a.genre === genreId)

/** Whether an artist / album is Vietnamese (uploaded) music. */
export const isVn = (genreId: string) => genreById[genreId]?.group === 'vn'

/** Uploaded artists, newest songs first: for the home page. */
export let featuredArtists: Artist[] = []
/** Uploaded releases, newest first. */
export let latestAlbums: Album[] = []

/** Free (Creative Commons) albums with several tracks, one per artist. */
export const featuredAlbums: Album[] = (() => {
  const seen = new Set<string>()
  return albums
    .filter((a) => !isVn(a.genre))
    .sort((a, b) => b.trackIds.length - a.trackIds.length)
    .filter((a) => {
      if (a.trackIds.length < 3 || seen.has(a.artistId)) return false
      seen.add(a.artistId)
      return true
    })
})()

/** Add the admin's uploaded music (already converted, newest first) to the catalog. */
export function addRemoteCatalog(data: { artists: Artist[]; albums: Album[]; tracks: Track[] }) {
  for (const a of data.artists) {
    artists.push(a)
    artistById[a.id] = a
  }
  for (const a of data.albums) {
    albums.push(a)
    albumById[a.id] = a
  }
  for (const t of data.tracks) {
    tracks.push(t)
    catalogTrackById[t.id] = t
  }
  latestAlbums = data.albums
  const order = new Map<string, number>()
  data.albums.forEach((a, i) => !order.has(a.artistId) && order.set(a.artistId, i))
  featuredArtists = data.artists
    .filter((a) => tracksByArtist(a.id).length > 0)
    .sort((x, y) => (order.get(x.id) ?? 1e9) - (order.get(y.id) ?? 1e9))
  vnGenres = VN_GENRES.filter((g) => albums.some((a) => a.genre === g.id))
}
