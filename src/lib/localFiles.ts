import { t } from './i18n'
import { createStore, del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval'
import { useTrackStore } from '../store/tracks'
import type { Track } from '../types'
import { coverFromString } from './format'

// A database of our own: on GitHub Pages the origin is shared with other sites of the same user.
const store = createStore('spotifree', 'local-files')
const get = <T>(key: string) => idbGet<T>(key, store)
const set = (key: string, value: unknown) => idbSet(key, value, store)
const del = (key: string) => idbDel(key, store)

interface LocalMeta {
  id: string
  title: string
  artistName: string
  addedAt: number
}

const META_KEY = 'local-meta'
const blobKey = (id: string) => `blob:${id}`
const AUDIO_EXT = /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus|webm)$/i

function toTrack(m: LocalMeta, src: string): Track {
  return {
    id: m.id,
    title: m.title,
    artistId: '',
    artistName: m.artistName,
    src,
    cover: coverFromString(m.title),
    local: true,
    addedAt: m.addedAt,
  }
}

/** "Artist - Title.mp3" → { artist, title } */
function parseName(fileName: string) {
  const base = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/_/g, ' ')
    .trim()
  const parts = base.split(' - ')
  if (parts.length >= 2) return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() }
  return { artist: t('Nghệ sĩ không xác định'), title: base }
}

export async function loadLocalTracks() {
  try {
    const metas = (await get<LocalMeta[]>(META_KEY)) ?? []
    const tracks: Track[] = []
    for (const m of metas) {
      const blob = await get<Blob>(blobKey(m.id))
      if (blob) tracks.push(toTrack(m, URL.createObjectURL(blob)))
    }
    useTrackStore.getState().setLocal(tracks)
  } catch (e) {
    console.error('Không đọc được tệp cục bộ', e)
  }
}

export async function addLocalFiles(files: File[]) {
  const metas = (await get<LocalMeta[]>(META_KEY)) ?? []
  const added: Track[] = []
  for (const f of files) {
    if (!f.type.startsWith('audio/') && !AUDIO_EXT.test(f.name)) continue
    const id = 'local-' + crypto.randomUUID()
    const { artist, title } = parseName(f.name)
    const meta: LocalMeta = { id, title, artistName: artist, addedAt: Date.now() }
    await set(blobKey(id), f)
    metas.push(meta)
    added.push(toTrack(meta, URL.createObjectURL(f)))
  }
  await set(META_KEY, metas)
  const store = useTrackStore.getState()
  store.setLocal([...store.local, ...added])
  return added.length
}

export async function removeLocalTrack(id: string) {
  const metas = (await get<LocalMeta[]>(META_KEY)) ?? []
  await set(
    META_KEY,
    metas.filter((m) => m.id !== id),
  )
  await del(blobKey(id))
  const store = useTrackStore.getState()
  const tk = store.local.find((x) => x.id === id)
  if (tk) URL.revokeObjectURL(tk.src)
  store.setLocal(store.local.filter((x) => x.id !== id))
}
