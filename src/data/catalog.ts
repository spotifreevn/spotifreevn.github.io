import { coverFromString } from '../lib/format'
import type { Album, AlbumType, Artist, Genre, Track } from '../types'
import raw from './catalog.json'

/**
 * Real Creative Commons music from Jamendo, collected through the Openverse API
 * by `node scripts/fetch-catalog.mjs` into catalog.json. Each track keeps its
 * license and a link back to its source page, which the app shows as credit.
 */
export const catalogSource = raw.source

export const genres: Genre[] = raw.genres

const typeFor = (count: number): AlbumType => (count >= 4 ? 'Album' : count >= 2 ? 'EP' : 'Đĩa đơn')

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
export const genreById: Record<string, Genre> = Object.fromEntries(genres.map((g) => [g.id, g]))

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

/** An artist's tracks, in album order. */
export const tracksByArtist = (artistId: string) =>
  albumsByArtist(artistId).flatMap((a) => a.trackIds.map((id) => catalogTrackById[id]))

export const tracksByGenre = (genreId: string) =>
  albums.filter((a) => a.genre === genreId).flatMap((a) => a.trackIds.map((id) => catalogTrackById[id]))

export const albumsByGenre = (genreId: string) =>
  albums.filter((a) => a.genre === genreId).sort((a, b) => b.trackIds.length - a.trackIds.length)

export const artistsByGenre = (genreId: string) => artists.filter((a) => a.genre === genreId)

/** Albums with several tracks, one per artist: good for the home page hero and shelves. */
export const featuredAlbums: Album[] = (() => {
  const seen = new Set<string>()
  return [...albums]
    .sort((a, b) => b.trackIds.length - a.trackIds.length)
    .filter((a) => {
      if (a.trackIds.length < 3 || seen.has(a.artistId)) return false
      seen.add(a.artistId)
      return true
    })
})()
