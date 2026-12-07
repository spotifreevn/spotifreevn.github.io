import type { SongAnalysis } from './lib/analysis'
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
  /** Every performer (uploaded songs can have several artists, groups or bands). */
  artistIds?: string[]
  /** Play count ("lượt nghe"), for uploaded songs. */
  plays?: number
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
  /** Plays from this official YouTube music video instead of `src`. */
  youtubeId?: string
  /** The YouTube channel it plays from ("… - Topic", the artist's own…). */
  youtubeChannel?: string
  /**
   * A song of the synced catalog (music_tracks id) that plays from its official YouTube video,
   * looked up when it comes to play (lib/youtubeMatch); `youtubeId` once found.
   */
  catalogId?: string
  /** 30-second preview (Apple Music), used when the video can't play. */
  preview?: string
  /** The song on Apple Music. */
  appleUrl?: string
  /**
   * Apple Music catalog id: plays in full through MusicKit for a listener with an Apple Music
   * subscription (lib/applemusic). Such tracks have no `src`.
   */
  appleId?: string
  local?: boolean
  addedAt?: number
  /** Tempo, key, energy… (Studio's music analysis), for smart transitions. */
  analysis?: SongAnalysis
}

export type AlbumType = 'Album' | 'EP' | 'Đĩa đơn'

export interface Album {
  id: string
  title: string
  artistId: string
  /** Every main artist of a shared release ("A, B & C"); the first is artistId. Missing for one artist. */
  artistIds?: string[]
  /** Their names joined, shown instead of the first artist's name. */
  artistName?: string
  type: AlbumType
  genre: string
  cover: CoverSpec
  trackIds: string[]
  sourceUrl?: string
  year?: number
  /** When it was uploaded (ISO date), for "Có gì mới". */
  addedAt?: string
}

export interface Artist {
  id: string
  name: string
  genre: string
  cover: CoverSpec
  sourceUrl?: string
  /** Wide photo for the top of the artist page. */
  banner?: string
  /** The artist's own photo ("Hình nghệ sĩ"), when one was uploaded (cover.image may be an album cover). */
  photo?: string
  /** "Giới thiệu": a few paragraphs about the artist. */
  bio?: string
  verified?: boolean
  /** Different people who listened in the last 28 days (uploaded artists). */
  monthlyListeners?: number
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
  /** Picture the user chose (small JPEG data URL), instead of the song covers. */
  image?: string
}

/** A folder in the library that groups playlists, like Spotify's. */
export interface Folder {
  id: string
  name: string
  playlistIds: string[]
  createdAt: number
}

/** What a library row is: "playlist:<id>", "album:<id>", "artist:<id>", "folder:<id>" or "liked". */
export type LibraryKey = string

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
  /** vn: Vietnamese music (uploaded by the admin); cc: free Creative Commons music (Jamendo). */
  group: 'vn' | 'cc'
  /** Heading the admin's genre list files it under. */
  section?: string
}
