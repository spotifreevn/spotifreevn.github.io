import type { ReactNode } from 'react'
import { albumArtistName, albumById, albumsByGenre, artistById, genreById, tracksByArtist, tracksByGenre } from '../data/catalog'
import { useLibrary } from '../store/library'
import { useTrackStore } from '../store/tracks'
import type { PlayContext } from '../types'
import { Cover, LikedCover, LocalCover, PlaylistCover } from './Cover'
import { t } from '../lib/i18n'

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
          subtitle: `${t(a.type)} • ${albumArtistName(a)}`,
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
          subtitle: t('Nghệ sĩ • {0}', genreById[a.genre]?.name ?? ''),
          round: true,
          cover: (c) => <Cover spec={a.cover} round className={c} />,
          ids: tracksByArtist(a.id).map((tk) => tk.id),
        }
      }
      case 'playlist': {
        const p = playlists.find((x) => x.id === ctx.id)
        if (!p) return null
        return {
          ctx: { ...ctx, name: p.name },
          to: `/playlist/${p.id}`,
          title: p.name,
          subtitle: t('Danh sách phát • {0} bài hát', p.tracks.length),
          cover: (c) => <PlaylistCover playlist={p} className={c} />,
          ids: p.tracks.map((tk) => tk.id),
        }
      }
      case 'liked':
        return {
          ctx,
          to: '/collection/tracks',
          title: t('Bài hát đã thích'),
          subtitle: t('Danh sách phát • {0} bài hát', liked.length),
          cover: (c) => <LikedCover className={c} />,
          ids: liked.map((l) => l.id),
        }
      case 'local':
        return {
          ctx,
          to: '/local',
          title: t('Tệp cục bộ'),
          subtitle: t('{0} bài hát', local.length),
          cover: (c) => <LocalCover className={c} />,
          ids: local.map((tk) => tk.id),
        }
      case 'genre': {
        const g = genreById[ctx.id]
        if (!g) return null
        return {
          ctx,
          to: `/genre/${g.id}`,
          title: `Mix ${g.name}`,
          subtitle: t('{0} • {1} bài hát', g.name, tracksByGenre(g.id).length),
          cover: (c) => <GenreCover genreId={g.id} className={c} />,
          ids: tracksByGenre(g.id).map((tk) => tk.id),
        }
      }
      default:
        return null
    }
  }
}

/** Mix cover: the genre color with the genre's top album art tilted in the corner. */
export function GenreCover({ genreId, className = '' }: { genreId: string; className?: string }) {
  const g = genreById[genreId]
  const art = albumsByGenre(genreId)[0]
  return (
    <div
      className={`@container relative shrink-0 overflow-hidden rounded-md ${className}`}
      style={{ background: `linear-gradient(160deg, ${g.color}, color-mix(in srgb, ${g.color} 35%, #000))` }}
    >
      {art && (
        <Cover
          spec={art.cover}
          className="absolute -right-[12%] -bottom-[6%] h-[62%] w-[62%] rotate-[22deg] shadow-[0_4px_20px_rgba(0,0,0,0.5)]"
        />
      )}
      <span className="absolute top-[9%] left-[9%] right-[9%] text-[13cqw] leading-[1.25] font-extrabold tracking-tight">{g.name}</span>
    </div>
  )
}

export const LIKED_CONTEXT: PlayContext = { type: 'liked', id: 'liked', name: 'Bài hát đã thích' }
export const LOCAL_CONTEXT: PlayContext = { type: 'local', id: 'local', name: 'Tệp cục bộ' }
