import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { coverFromString } from '../lib/format'
import type { PlayContext, Playlist, PlaylistEntry } from '../types'

interface LibraryState {
  liked: PlaylistEntry[]
  playlists: Playlist[]
  savedAlbums: string[]
  followedArtists: string[]
  recent: PlayContext[]
  toggleLike: (trackId: string) => boolean
  createPlaylist: (name?: string) => string
  updatePlaylist: (id: string, patch: Partial<Pick<Playlist, 'name' | 'description'>>) => void
  deletePlaylist: (id: string) => void
  addToPlaylist: (playlistId: string, trackId: string) => void
  removeFromPlaylist: (playlistId: string, index: number) => void
  toggleSaveAlbum: (albumId: string) => boolean
  toggleFollow: (artistId: string) => boolean
  pushRecent: (ctx: PlayContext) => void
}

const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [id, ...list])

export const useLibrary = create<LibraryState>()(
  persist(
    (set, get) => ({
      liked: [],
      playlists: [],
      savedAlbums: [],
      followedArtists: [],
      recent: [],

      toggleLike: (trackId) => {
        const had = get().liked.some((l) => l.id === trackId)
        set((s) => ({
          liked: had ? s.liked.filter((l) => l.id !== trackId) : [{ id: trackId, addedAt: Date.now() }, ...s.liked],
        }))
        return !had
      },

      createPlaylist: (name) => {
        const id = 'pl-' + Math.random().toString(36).slice(2, 10)
        const playlist: Playlist = {
          id,
          name: name ?? `Danh sách phát của tôi #${get().playlists.length + 1}`,
          description: '',
          tracks: [],
          createdAt: Date.now(),
          cover: coverFromString(id),
        }
        set((s) => ({ playlists: [playlist, ...s.playlists] }))
        return id
      },

      updatePlaylist: (id, patch) =>
        set((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),

      deletePlaylist: (id) =>
        set((s) => ({
          playlists: s.playlists.filter((p) => p.id !== id),
          recent: s.recent.filter((r) => !(r.type === 'playlist' && r.id === id)),
        })),

      addToPlaylist: (playlistId, trackId) =>
        set((s) => ({
          playlists: s.playlists.map((p) =>
            p.id === playlistId ? { ...p, tracks: [...p.tracks, { id: trackId, addedAt: Date.now() }] } : p,
          ),
        })),

      removeFromPlaylist: (playlistId, index) =>
        set((s) => ({
          playlists: s.playlists.map((p) =>
            p.id === playlistId ? { ...p, tracks: p.tracks.filter((_, i) => i !== index) } : p,
          ),
        })),

      toggleSaveAlbum: (albumId) => {
        const had = get().savedAlbums.includes(albumId)
        set((s) => ({ savedAlbums: toggleIn(s.savedAlbums, albumId) }))
        return !had
      },

      toggleFollow: (artistId) => {
        const had = get().followedArtists.includes(artistId)
        set((s) => ({ followedArtists: toggleIn(s.followedArtists, artistId) }))
        return !had
      },

      pushRecent: (ctx) =>
        set((s) => ({
          recent: [ctx, ...s.recent.filter((r) => !(r.type === ctx.type && r.id === ctx.id))].slice(0, 12),
        })),
    }),
    { name: 'spotifree-library' },
  ),
)
