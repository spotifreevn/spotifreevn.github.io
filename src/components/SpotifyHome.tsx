import { useEffect, useRef, useState } from 'react'
import { Shelf } from './Card'
import { CardsSkeleton, SpCard, SpotifyCredit, openInDock } from './Spotify'
import { SpotifyError, searchSpotify, spotifyArtistNames, useSpotify } from '../lib/spotify'

const THIS_YEAR = new Date().getFullYear()

/**
 * True once the page has been scrolled to the element (or past it, e.g. with End): Spotify is only
 * asked when the section is about to be seen.
 */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (seen) return
    const check = () => {
      const el = ref.current
      if (el && el.getBoundingClientRect().top < window.innerHeight + 400) setSeen(true)
    }
    check()
    // Scroll events of the page's scrolling panel, caught on their way down.
    document.addEventListener('scroll', check, { capture: true, passive: true })
    window.addEventListener('resize', check)
    return () => {
      document.removeEventListener('scroll', check, { capture: true })
      window.removeEventListener('resize', check)
    }
  }, [seen])
  return { ref, seen }
}

/** Spotify on the home page: Vietnamese artists, this year's albums. Hidden if Spotify isn't set up. */
export function SpotifyHome() {
  const { ref, seen } = useSeen<HTMLDivElement>()
  const artists = useSpotify(seen ? 'home:artists' : null, () => searchSpotify('genre:v-pop', 'artist'))
  const albums = useSpotify(seen ? 'home:albums' : null, () => searchSpotify(`year:${THIS_YEAR} genre:v-pop`, 'album'))
  const notReady = [artists.error, albums.error].some((e) => e instanceof SpotifyError && e.reason === 'not_ready')
  const nothing = !!artists.data && !!albums.data && !artists.data.items.length && !albums.data.items.length

  if (notReady || nothing || (artists.error && albums.error)) return <div ref={ref} />
  return (
    <div ref={ref}>
      {!seen || artists.loading ? (
        <div className="mb-9 md:mb-11">
          <div className="mb-3 px-4 md:px-7">
            <div className="h-3 w-28 animate-pulse rounded bg-white/[0.06]" />
            <div className="mt-2 h-6 w-56 animate-pulse rounded bg-white/[0.08]" />
          </div>
          <CardsSkeleton round />
        </div>
      ) : (
        !!artists.data?.items.length && (
          <Shelf title="Nghệ sĩ Việt trên Spotify" subtitle="Kho nhạc Spotify">
            {artists.data.items.map((a) => (
              <SpCard
                key={a.id}
                id={a.id}
                to={`/sp/artist/${a.id}`}
                images={a.images}
                title={a.name}
                subtitle="Nghệ sĩ"
                round
                onPlay={() => openInDock('artist', a.id, a.name)}
              />
            ))}
          </Shelf>
        )
      )}
      {seen && albums.loading ? (
        <CardsSkeleton />
      ) : (
        !!albums.data?.items.length && (
          <Shelf title={`Album nhạc Việt ${THIS_YEAR}`} subtitle="Kho nhạc Spotify">
            {albums.data.items.map((al) => (
              <SpCard
                key={al.id}
                id={al.id}
                to={`/sp/album/${al.id}`}
                images={al.images}
                title={al.name}
                subtitle={spotifyArtistNames(al.artists)}
                onPlay={() => openInDock('album', al.id, al.name)}
              />
            ))}
          </Shelf>
        )
      )}
      {!!(artists.data?.items.length || albums.data?.items.length) && <SpotifyCredit className="-mt-5 mb-10 px-4 md:px-7" />}
    </div>
  )
}
