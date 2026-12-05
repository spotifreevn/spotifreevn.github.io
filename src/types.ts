export interface CoverSpec {
  hue: number
  hue2: number
  shape: number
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
  plays?: number
  local?: boolean
  addedAt?: number
}

export type AlbumType = 'Album' | 'EP' | 'Đĩa đơn'

export interface Album {
  id: string
  title: string
  artistId: string
  year: number
  type: AlbumType
  genre: string
  cover: CoverSpec
  trackIds: string[]
}

export interface Artist {
  id: string
  name: string
  monthlyListeners: number
  genre: string
  bio: string
  cover: CoverSpec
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
}
