import { albumById, artistById, genreById } from '../data/catalog'
import type { PlayContext, Track } from '../types'

/**
 * Vietnamese songs have no audio in Spotifree: they open in Spotify, where
 * Spotify Free plays the full song with lyrics (with ads), on the web player,
 * the desktop app or the phone app.
 */
export const isExternal = (t: Track | undefined) => !!t?.appleUrl && !t.local

const spotifySearch = (query: string, kind?: 'albums' | 'artists' | 'playlists') =>
  `https://open.spotify.com/search/${encodeURIComponent(query)}${kind ? `/${kind}` : ''}`

/** The first artist of a credit like "Đen & Hiền VK". */
const firstArtist = (credit: string) => credit.split(/,|&| x /)[0].trim()

export const spotifyTrackUrl = (t: Track) => spotifySearch(`${t.title.replace(/\s*\((feat|ft)\.[^)]*\)/i, '')} ${firstArtist(t.artistName)}`)

/** Spotify page for an album, artist or genre in the catalog. */
export function spotifyContextUrl(ctx: PlayContext, first?: Track) {
  if (ctx.type === 'album') {
    const a = albumById[ctx.id]
    if (a) return spotifySearch(`${a.title} ${artistById[a.artistId]?.name ?? ''}`, 'albums')
  }
  if (ctx.type === 'artist') {
    const a = artistById[ctx.id]
    if (a) return spotifySearch(a.name, 'artists')
  }
  if (ctx.type === 'genre') {
    const g = genreById[ctx.id]
    if (g) return spotifySearch(g.name, 'playlists')
  }
  return first ? spotifyTrackUrl(first) : 'https://open.spotify.com/'
}

export function openExternal(url: string) {
  window.open(url, '_blank', 'noopener')
}
