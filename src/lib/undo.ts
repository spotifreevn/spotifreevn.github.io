import { useLibrary } from '../store/library'

const insertAt = <T,>(list: T[], index: number, item: T) => {
  const at = index < 0 || index > list.length ? list.length : index
  return [...list.slice(0, at), item, ...list.slice(at)]
}

/**
 * Deletes a playlist and returns a function that puts it back exactly where
 * it was: same place in the library, same folder, pin and "added" date.
 */
export function deletePlaylistUndoable(id: string): () => void {
  const s = useLibrary.getState()
  const index = s.playlists.findIndex((p) => p.id === id)
  const playlist = s.playlists[index]
  if (!playlist) return () => {}
  const key = `playlist:${id}`
  const folder = s.folders.find((f) => f.playlistIds.includes(id))
  const inFolderAt = folder?.playlistIds.indexOf(id) ?? -1
  const pinAt = s.pinned.indexOf(key)
  const added = s.addedAt[key]
  const recentAt = s.recent.findIndex((r) => r.type === 'playlist' && r.id === id)
  const recent = s.recent[recentAt]
  s.deletePlaylist(id)

  return () =>
    useLibrary.setState((cur) => {
      if (cur.playlists.some((p) => p.id === id)) return {}
      return {
        playlists: insertAt(cur.playlists, index, playlist),
        folders: cur.folders.map((f) =>
          f.id === folder?.id && !f.playlistIds.includes(id) ? { ...f, playlistIds: insertAt(f.playlistIds, inFolderAt, id) } : f,
        ),
        pinned: pinAt >= 0 && !cur.pinned.includes(key) ? insertAt(cur.pinned, pinAt, key) : cur.pinned,
        addedAt: added !== undefined ? { ...cur.addedAt, [key]: added } : cur.addedAt,
        recent: recent ? insertAt(cur.recent, recentAt, recent).slice(0, 12) : cur.recent,
      }
    })
}

/** Deletes a folder (its playlists stay) and returns a function that brings it back. */
export function deleteFolderUndoable(id: string): () => void {
  const s = useLibrary.getState()
  const index = s.folders.findIndex((f) => f.id === id)
  const folder = s.folders[index]
  if (!folder) return () => {}
  const key = `folder:${id}`
  const pinAt = s.pinned.indexOf(key)
  const added = s.addedAt[key]
  s.deleteFolder(id)

  return () =>
    useLibrary.setState((cur) => {
      if (cur.folders.some((f) => f.id === id)) return {}
      // Playlists moved or deleted since then stay where they are now.
      const elsewhere = new Set(cur.folders.flatMap((f) => f.playlistIds))
      const exists = new Set(cur.playlists.map((p) => p.id))
      const playlistIds = folder.playlistIds.filter((p) => exists.has(p) && !elsewhere.has(p))
      return {
        folders: insertAt(cur.folders, index, { ...folder, playlistIds }),
        pinned: pinAt >= 0 && !cur.pinned.includes(key) ? insertAt(cur.pinned, pinAt, key) : cur.pinned,
        addedAt: added !== undefined ? { ...cur.addedAt, [key]: added } : cur.addedAt,
      }
    })
}
