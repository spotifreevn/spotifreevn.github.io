import { Fragment } from 'react'
import { Link } from 'react-router'
import { artistById } from '../data/catalog'
import type { Track } from '../types'

/** Everyone performing a track, main artist first, each with their page when there is one. */
export function trackArtists(t: Track): { id?: string; name: string }[] {
  const list = (t.artistIds ?? []).map((id) => artistById[id]).filter(Boolean)
  if (list.length) return list.map((a) => ({ id: a.id, name: a.name }))
  return [{ id: t.artistId || undefined, name: t.artistName }]
}

/** "Low G, Thắng": each name links to that artist's page, like Spotify. */
export function ArtistLinks({ track, className = 'hover:text-white hover:underline' }: { track: Track; className?: string }) {
  return (
    <>
      {trackArtists(track).map((a, i) => (
        <Fragment key={a.id ?? i}>
          {i > 0 && ', '}
          {a.id ? (
            <Link to={`/artist/${a.id}`} className={className} onClick={(e) => e.stopPropagation()}>
              {a.name}
            </Link>
          ) : (
            a.name
          )}
        </Fragment>
      ))}
    </>
  )
}

/** Plain "A, B" for places where the whole row is a button. */
export const artistNames = (t: Track) =>
  trackArtists(t)
    .map((a) => a.name)
    .join(', ')
