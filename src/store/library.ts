import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { coverFromString } from '../lib/format'
import type { Folder, LibraryKey, PlayContext, Playlist, PlaylistEntry } from '../types'
import { t } from '../lib/i18n'

interface LibraryState {
  liked: PlaylistEntry[]
  playlists: Playlist[]
  savedAlbums: string[]
  followedArtists: string[]
  recent: PlayContext[]
  folders: Folder[]
  /** Rows pinned to the top of the library, newest pin first. */
  pinned: LibraryKey[]
  /** When each row was added to the library (for "Mới thêm gần đây"). */
  addedAt: Record<LibraryKey, number>
  toggleLike: (trackId: string) => boolean
  createPlaylist: (name?: string, folderId?: string) => string
  updatePlaylist: (id: string, patch: Partial<Pick<Playlist, 'name' | 'description' | 'image'>>) => void
  deletePlaylist: (id: string) => void
  addToPlaylist: (playlistId: string, trackId: string) => void
  /** Adds several tracks at once; returns how many were new to the playlist. */
  addManyToPlaylist: (playlistId: string, trackIds: string[]) => number
  removeFromPlaylist: (playlistId: string, index: number) => void
  toggleSaveAlbum: (albumId: string) => boolean
  toggleFollow: (artistId: string) => boolean
  pushRecent: (ctx: PlayContext) => void
  createFolder: (name?: string) => string
  renameFolder: (id: string, name: string) => void
  /** Deletes the folder; its playlists stay in the library. */
  deleteFolder: (id: string) => void
  /** Puts a playlist in a folder (null: back to the top level). */
  moveToFolder: (playlistId: string, folderId: string | null) => void
  togglePin: (key: LibraryKey) => boolean
}

/** Told when songs are added to / removed from a playlist (shared collaborative playlists send just that change). */
let editHook: ((playlistId: string, added: string[], removed: string[]) => void) | null = null
export const onPlaylistEdit = (fn: typeof editHook) => {
  editHook = fn
}

const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [id, ...list])
const newId = (prefix: string) => prefix + Math.random().toString(36).slice(2, 10)
const without = <T extends Record<string, unknown>>(o: T, key: string) => {
  const copy = { ...o }
  delete copy[key]
  return copy
}

export const useLibrary = create<LibraryState>()(
  persist(
    (set, get) => ({
      liked: [],
      playlists: [],
      savedAlbums: [],
      followedArtists: [],
      recent: [],
      folders: [],
      pinned: ['liked'],
      addedAt: {},

      toggleLike: (trackId) => {
        const had = get().liked.some((l) => l.id === trackId)
        set((s) => ({
          liked: had ? s.liked.filter((l) => l.id !== trackId) : [{ id: trackId, addedAt: Date.now() }, ...s.liked],
        }))
        return !had
      },

      createPlaylist: (name, folderId) => {
        const id = newId('pl-')
        const playlist: Playlist = {
          id,
          name: name ?? t('Danh sách phát của tôi #{0}', get().playlists.length + 1),
          description: '',
          tracks: [],
          createdAt: Date.now(),
          cover: coverFromString(id),
        }
        set((s) => ({
          playlists: [playlist, ...s.playlists],
          addedAt: { ...s.addedAt, [`playlist:${id}`]: Date.now() },
          folders: folderId ? s.folders.map((f) => (f.id === folderId ? { ...f, playlistIds: [id, ...f.playlistIds] } : f)) : s.folders,
        }))
        return id
      },

      updatePlaylist: (id, patch) => set((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),

      deletePlaylist: (id) =>
        set((s) => ({
          playlists: s.playlists.filter((p) => p.id !== id),
          recent: s.recent.filter((r) => !(r.type === 'playlist' && r.id === id)),
          folders: s.folders.map((f) => ({ ...f, playlistIds: f.playlistIds.filter((x) => x !== id) })),
          pinned: s.pinned.filter((k) => k !== `playlist:${id}`),
          addedAt: without(s.addedAt, `playlist:${id}`),
        })),

      addToPlaylist: (playlistId, trackId) => {
        set((s) => ({
          playlists: s.playlists.map((p) =>
            p.id === playlistId ? { ...p, tracks: [...p.tracks, { id: trackId, addedAt: Date.now() }] } : p,
          ),
        }))
        editHook?.(playlistId, [trackId], [])
      },

      addManyToPlaylist: (playlistId, trackIds) => {
        const p = get().playlists.find((x) => x.id === playlistId)
        if (!p) return 0
        const have = new Set(p.tracks.map((tk) => tk.id))
        const fresh = [...new Set(trackIds)].filter((id) => !have.has(id))
        const now = Date.now()
        set((s) => ({
          playlists: s.playlists.map((x) =>
            x.id === playlistId ? { ...x, tracks: [...x.tracks, ...fresh.map((id) => ({ id, addedAt: now }))] } : x,
          ),
        }))
        if (fresh.length) editHook?.(playlistId, fresh, [])
        return fresh.length
      },

      removeFromPlaylist: (playlistId, index) => {
        const gone = get().playlists.find((p) => p.id === playlistId)?.tracks[index]?.id
        set((s) => ({
          playlists: s.playlists.map((p) => (p.id === playlistId ? { ...p, tracks: p.tracks.filter((_, i) => i !== index) } : p)),
        }))
        if (gone) editHook?.(playlistId, [], [gone])
      },

      toggleSaveAlbum: (albumId) => {
        const had = get().savedAlbums.includes(albumId)
        const key = `album:${albumId}`
        set((s) => ({
          savedAlbums: toggleIn(s.savedAlbums, albumId),
          addedAt: had ? without(s.addedAt, key) : { ...s.addedAt, [key]: Date.now() },
          pinned: had ? s.pinned.filter((k) => k !== key) : s.pinned,
        }))
        return !had
      },

      toggleFollow: (artistId) => {
        const had = get().followedArtists.includes(artistId)
        const key = `artist:${artistId}`
        set((s) => ({
          followedArtists: toggleIn(s.followedArtists, artistId),
          addedAt: had ? without(s.addedAt, key) : { ...s.addedAt, [key]: Date.now() },
          pinned: had ? s.pinned.filter((k) => k !== key) : s.pinned,
        }))
        return !had
      },

      pushRecent: (ctx) =>
        set((s) => ({
          recent: [ctx, ...s.recent.filter((r) => !(r.type === ctx.type && r.id === ctx.id))].slice(0, 12),
        })),

      createFolder: (name) => {
        const id = newId('fd-')
        const folder: Folder = { id, name: name ?? t('Thư mục mới #{0}', get().folders.length + 1), playlistIds: [], createdAt: Date.now() }
        set((s) => ({ folders: [folder, ...s.folders], addedAt: { ...s.addedAt, [`folder:${id}`]: Date.now() } }))
        return id
      },

      renameFolder: (id, name) =>
        set((s) => ({ folders: s.folders.map((f) => (f.id === id ? { ...f, name: name.trim() || f.name } : f)) })),

      deleteFolder: (id) =>
        set((s) => ({
          folders: s.folders.filter((f) => f.id !== id),
          pinned: s.pinned.filter((k) => k !== `folder:${id}`),
          addedAt: without(s.addedAt, `folder:${id}`),
        })),

      moveToFolder: (playlistId, folderId) =>
        set((s) => ({
          folders: s.folders.map((f) => {
            const rest = f.playlistIds.filter((x) => x !== playlistId)
            return { ...f, playlistIds: f.id === folderId ? [playlistId, ...rest] : rest }
          }),
        })),

      togglePin: (key) => {
        const had = get().pinned.includes(key)
        set((s) => ({ pinned: toggleIn(s.pinned, key) }))
        return !had
      },
    }),
    {
      name: 'spotifree-library',
      version: 1,
      // v0 had no folders / pins: "Bài hát đã thích" starts pinned, like on Spotify.
      migrate: (old, version) => {
        const s = (old ?? {}) as Partial<LibraryState>
        if (version < 1) return { ...s, folders: [], pinned: ['liked'], addedAt: {} } as LibraryState
        return s as LibraryState
      },
    },
  ),
)

/** The folder a playlist is in, if any. */
export const folderOf = (folders: Folder[], playlistId: string) => folders.find((f) => f.playlistIds.includes(playlistId))
