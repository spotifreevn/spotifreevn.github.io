export interface CoverSpec {
  /** Fallback gradient colors, also used while the image loads. */
  hue: number
  hue2: number
  shape: number
  /** Real artwork URL, when there is one. */
  image?: string
}

export interface Track {
  id: string
  title: string
  artistId: string
  artistName: string
  albumId?: string
  albumTitle?: string
  src: string
  cover: CoverSpec
  /** Seconds, when known from the catalog. */
  duration?: number
  /** e.g. "CC BY-SA 3.0" */
  license?: string
  licenseUrl?: string
  /** Page of the track on its source site (Jamendo). */
  sourceUrl?: string
  /** Apple Music's 30-second preview (Vietnamese songs); the full song plays through Spotify. */
  preview?: string
  /** The song on Apple Music. */
  appleUrl?: string
  local?: boolean
  addedAt?: number
}

export type AlbumType = 'Album' | 'EP' | 'Đĩa đơn'

export interface Album {
  id: string
  title: string
  artistId: string
  type: AlbumType
  genre: string
  cover: CoverSpec
  trackIds: string[]
  sourceUrl?: string
  year?: number
  /** Release type as published (Vietnamese catalog); otherwise worked out from the track count. */
  kind?: AlbumType
}

export interface Artist {
  id: string
  name: string
  genre: string
  cover: CoverSpec
  sourceUrl?: string
}

export interface PlaylistEntry {
  id: string
  addedAt: number
}

export interface Playlist {
  id: string
  name: string
  description: string
  tracks: PlaylistEntry[]
  createdAt: number
  cover: CoverSpec
}

export type ContextType = 'album' | 'artist' | 'playlist' | 'liked' | 'local' | 'genre' | 'search'

export interface PlayContext {
  type: ContextType
  id: string
  name: string
}

export interface Genre {
  id: string
  name: string
  color: string
  /** vn: Vietnamese music (Apple Music previews / Spotify); cc: free Creative Commons music (Jamendo). */
  group: 'vn' | 'cc'
}
