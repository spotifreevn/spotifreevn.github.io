import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { usePlaysAdded } from './plays'
import { useTrackStore } from '../store/tracks'
import type { Track } from '../types'
import { t } from './i18n'

export type SortKey = 'title' | 'artist' | 'album' | 'plays' | 'added' | 'duration'
export type SortDir = 'asc' | 'desc'
export interface TrackSort {
  key: SortKey
  dir: SortDir
}

/** The order chosen for each list (playlist, album, artist…), remembered between visits. */
const useSortStore = create<{ sorts: Record<string, TrackSort>; set: (list: string, sort: TrackSort | null) => void }>()(
  persist(
    (set) => ({
      sorts: {},
      set: (list, sort) =>
        set((s) => {
          const sorts = { ...s.sorts }
          if (sort) sorts[list] = sort
          else delete sorts[list]
          return { sorts }
        }),
    }),
    { name: 'spotifree-sort', partialize: (s) => ({ sorts: s.sorts }) },
  ),
)

export function useListSort(list: string) {
  const sort = useSortStore((s) => s.sorts[list] ?? null)
  const set = useSortStore((s) => s.set)
  return [sort, (next: TrackSort | null) => set(list, next)] as const
}

/** Which way a column sorts on its first click: numbers and dates biggest/newest first. */
export const firstDir = (key: SortKey): SortDir => (key === 'plays' || key === 'added' ? 'desc' : 'asc')

/** Clicking a column header: first way → the other way → back to the list's own order. */
export function nextSort(cur: TrackSort | null, key: SortKey): TrackSort | null {
  if (cur?.key !== key) return { key, dir: firstDir(key) }
  return cur.dir === firstDir(key) ? { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : null
}

const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true })

/**
 * The rows in the chosen order (a new array; the original is untouched).
 * Ties keep the list's own order, and empty values always go last.
 */
export function sortRows<R extends { track: Track; addedAt?: number }>(rows: R[], sort: TrackSort | null): R[] {
  if (!sort) return rows
  const { durations } = useTrackStore.getState()
  const added = usePlaysAdded.getState()
  const value = (r: R): string | number | undefined => {
    const tk = r.track
    switch (sort.key) {
      case 'title':
        return tk.title
      case 'artist':
        return tk.artistName
      case 'album':
        return tk.albumTitle || undefined
      case 'plays':
        return tk.plays === undefined ? undefined : tk.plays + (added[tk.id] ?? 0)
      case 'added':
        return r.addedAt ?? tk.addedAt
      case 'duration':
        return tk.duration || durations[tk.id] || undefined
    }
  }
  const sign = sort.dir === 'asc' ? 1 : -1
  return rows
    .map((r, i) => ({ r, i, v: value(r) }))
    .sort((a, b) => {
      if (a.v === undefined || b.v === undefined) return a.v === b.v ? a.i - b.i : a.v === undefined ? 1 : -1
      const c = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : collator.compare(String(a.v), String(b.v))
      return c * sign || a.i - b.i
    })
    .map((x) => x.r)
}

export interface SortOption {
  label: string
  sort: TrackSort | null
}

/** Choices for the "Sắp xếp" menu, limited to what the list shows. */
export function sortOptions({ album, plays, added }: { album: boolean; plays: boolean; added: boolean }): SortOption[] {
  return [
    { label: t('Mặc định'), sort: null },
    { label: t('Tiêu đề (A → Z)'), sort: { key: 'title', dir: 'asc' } },
    { label: t('Tiêu đề (Z → A)'), sort: { key: 'title', dir: 'desc' } },
    { label: t('Nghệ sĩ (A → Z)'), sort: { key: 'artist', dir: 'asc' } },
    { label: t('Nghệ sĩ (Z → A)'), sort: { key: 'artist', dir: 'desc' } },
    ...(album
      ? ([
          { label: 'Album (A → Z)', sort: { key: 'album', dir: 'asc' } },
          { label: 'Album (Z → A)', sort: { key: 'album', dir: 'desc' } },
        ] as SortOption[])
      : []),
    ...(plays
      ? ([
          { label: t('Nghe nhiều nhất'), sort: { key: 'plays', dir: 'desc' } },
          { label: t('Nghe ít nhất'), sort: { key: 'plays', dir: 'asc' } },
        ] as SortOption[])
      : []),
    ...(added
      ? ([
          { label: t('Mới thêm gần đây'), sort: { key: 'added', dir: 'desc' } },
          { label: t('Thêm lâu nhất'), sort: { key: 'added', dir: 'asc' } },
        ] as SortOption[])
      : []),
    { label: t('Ngắn nhất'), sort: { key: 'duration', dir: 'asc' } },
    { label: t('Dài nhất'), sort: { key: 'duration', dir: 'desc' } },
  ]
}

export const sortId = (s: TrackSort | null) => (s ? `${s.key}-${s.dir}` : 'default')
