import type { ReactNode } from 'react'
import { albumById, artistById, genreById, popularTracksByArtist, tracksByGenre } from '../data/catalog'
import { useLibrary } from '../store/library'
import { useTrackStore } from '../store/tracks'
import type { PlayContext } from '../types'
import { Cover, LikedCover, LocalCover, PlaylistCover } from './Cover'

export interface ResolvedContext {
  ctx: PlayContext
  to: string
  title: string
  subtitle: string
  round?: boolean
  cover: (className: string) => ReactNode
  ids: string[]
}

/** Turns a PlayContext (album, playlist, …) into everything needed to display and play it. */
export function useResolveContext() {
  const liked = useLibrary((s) => s.liked)
  const playlists = useLibrary((s) => s.playlists)
  const local = useTrackStore((s) => s.local)

  return (ctx: PlayContext): ResolvedContext | null => {
    switch (ctx.type) {
      case 'album': {
        const a = albumById[ctx.id]
        if (!a) return null
        return {
          ctx,
          to: `/album/${a.id}`,
          title: a.title,
          subtitle: `${a.year} • ${artistById[a.artistId].name}`,
          cover: (c) => <Cover spec={a.cover} className={c} />,
          ids: a.trackIds,
        }
      }
      case 'artist': {
        const a = artistById[ctx.id]
        if (!a) return null
        return {
          ctx,
          to: `/artist/${a.id}`,
          title: a.name,
          subtitle: 'Nghệ sĩ',
          round: true,
          cover: (c) => <Cover spec={a.cover} round className={c} />,
          ids: popularTracksByArtist(a.id).map((t) => t.id),
        }
      }
      case 'playlist': {
        const p = playlists.find((x) => x.id === ctx.id)
        if (!p) return null
        return {
          ctx: { ...ctx, name: p.name },
          to: `/playlist/${p.id}`,
          title: p.name,
          subtitle: `Danh sách phát • ${p.tracks.length} bài hát`,
          cover: (c) => <PlaylistCover playlist={p} className={c} />,
          ids: p.tracks.map((t) => t.id),
        }
      }
      case 'liked':
        return {
          ctx,
          to: '/collection/tracks',
          title: 'Bài hát đã thích',
          subtitle: `Danh sách phát • ${liked.length} bài hát`,
          cover: (c) => <LikedCover className={c} />,
          ids: liked.map((l) => l.id),
        }
      case 'local':
        return {
          ctx,
          to: '/local',
          title: 'Tệp cục bộ',
          subtitle: `${local.length} bài hát`,
          cover: (c) => <LocalCover className={c} />,
          ids: local.map((t) => t.id),
        }
      case 'genre': {
        const g = genreById[ctx.id]
        if (!g) return null
        const ids = tracksByGenre(g.id).map((t) => t.id)
        return {
          ctx,
          to: `/genre/${g.id}`,
          title: `Mix ${g.name}`,
          subtitle: `Tuyển tập ${g.name}`,
          cover: (c) => <GenreCover color={g.color} name={g.name} className={c} />,
          ids,
        }
      }
      default:
        return null
    }
  }
}

export function GenreCover({ color, name, className = '' }: { color: string; name: string; className?: string }) {
  return (
    <div
      className={`@container relative shrink-0 overflow-hidden rounded ${className}`}
      style={{ background: `linear-gradient(135deg, ${color}, #111)` }}
    >
      <span className="absolute bottom-[8%] left-[8%] text-[16cqw] leading-none font-black">{name}</span>
    </div>
  )
}

export const LIKED_CONTEXT: PlayContext = { type: 'liked', id: 'liked', name: 'Bài hát đã thích' }
export const LOCAL_CONTEXT: PlayContext = { type: 'local', id: 'local', name: 'Tệp cục bộ' }
