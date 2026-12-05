import { coverFromString } from '../lib/format'
import type { Album, AlbumType, Artist, Genre, Track } from '../types'
import raw from './catalog.json'
import vn from './catalog-vn.json'

/**
 * Two sources:
 * - catalog-vn.json (`node scripts/fetch-vn.mjs`): Vietnamese songs that play
 *   from their official YouTube music videos, with song info from Apple Music.
 * - catalog.json (`node scripts/fetch-catalog.mjs`): free Creative Commons
 *   music from Jamendo, with licenses and links shown as credit.
 */
export const catalogSource = raw.source

export const genres: Genre[] = [
  ...vn.genres.map((g) => ({ ...g, group: 'vn' as const })),
  ...raw.genres.map((g) => ({ ...g, group: 'cc' as const })),
]
export const vnGenres = genres.filter((g) => g.group === 'vn')
export const ccGenres = genres.filter((g) => g.group === 'cc')

/** Genres filled by song rather than by artist (Nhạc Tết). */
const genreTracks: Record<string, string[]> = vn.genreTracks

const typeFor = (count: number): AlbumType => (count >= 4 ? 'Album' : count >= 2 ? 'EP' : 'Đĩa đơn')

export const artists: Artist[] = [...vn.artists, ...raw.artists].map((a) => ({
  id: a.id,
  name: a.name,
  genre: a.genre,
  sourceUrl: a.sourceUrl,
  cover: { ...coverFromString(a.id), image: a.image },
}))

export const albums: Album[] = [...vn.albums, ...raw.albums].map((a) => ({
  id: a.id,
  title: a.title,
  artistId: a.artistId,
  genre: a.genre,
  type: 'kind' in a ? (a.kind as AlbumType) : typeFor(a.trackIds.length),
  trackIds: a.trackIds,
  sourceUrl: a.sourceUrl,
  year: 'year' in a ? (a.year as number | undefined) : undefined,
  cover: { ...coverFromString(a.id), image: a.image },
}))

export const artistById: Record<string, Artist> = Object.fromEntries(artists.map((a) => [a.id, a]))
export const albumById: Record<string, Album> = Object.fromEntries(albums.map((a) => [a.id, a]))
export const genreById: Record<string, Genre> = Object.fromEntries(genres.map((g) => [g.id, g]))

export const tracks: Track[] = [
  ...vn.tracks.map((t) => ({
    id: t.id,
    title: t.title,
    artistId: t.artistId,
    artistName: t.artistName,
    albumId: t.albumId,
    albumTitle: t.albumTitle,
    src: t.preview,
    preview: t.preview,
    appleUrl: t.appleUrl,
    duration: t.duration,
    cover: albumById[t.albumId]?.cover ?? { ...coverFromString(t.id), image: t.image },
  })),
  ...raw.tracks.map((t) => ({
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
  })),
]

export const catalogTrackById: Record<string, Track> = Object.fromEntries(tracks.map((t) => [t.id, t]))

/** Biggest releases first. */
export const albumsByArtist = (artistId: string) =>
  albums.filter((a) => a.artistId === artistId).sort((a, b) => b.trackIds.length - a.trackIds.length)

/** An artist's tracks, in album order. */
export const tracksByArtist = (artistId: string) =>
  albumsByArtist(artistId).flatMap((a) => a.trackIds.map((id) => catalogTrackById[id]))

export const tracksByGenre = (genreId: string) =>
  genreTracks[genreId]
    ? genreTracks[genreId].map((id) => catalogTrackById[id]).filter(Boolean)
    : albums.filter((a) => a.genre === genreId).flatMap((a) => a.trackIds.map((id) => catalogTrackById[id]))

export const albumsByGenre = (genreId: string) => {
  if (genreTracks[genreId]) {
    const ids = new Set(genreTracks[genreId].map((id) => catalogTrackById[id]?.albumId))
    return albums.filter((a) => ids.has(a.id))
  }
  return albums.filter((a) => a.genre === genreId).sort((a, b) => b.trackIds.length - a.trackIds.length)
}

export const artistsByGenre = (genreId: string) => {
  if (genreTracks[genreId]) {
    const ids = new Set(genreTracks[genreId].map((id) => catalogTrackById[id]?.artistId))
    return artists.filter((a) => ids.has(a.id))
  }
  return artists.filter((a) => a.genre === genreId)
}

/** Whether an artist / album is Vietnamese (YouTube) music. */
export const isVn = (genreId: string) => genreById[genreId]?.group === 'vn'

/** Vietnamese artists with enough songs to feature on the home page. */
export const featuredArtists: Artist[] = artists.filter((a) => isVn(a.genre) && tracksByArtist(a.id).length >= 4)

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
