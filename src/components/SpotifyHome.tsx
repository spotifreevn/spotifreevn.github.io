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

/** Not a singer or band: TV shows, compilations and "Nhạc Việt…" channels that come up in searches. */
const NOT_ARTIST = /rap việt|tinh hà|say hi|^nhạc|gala|tuyển tập|^v-?pop$|various/i

/** Vietnamese artists: two searches merged (Spotify no longer sends genres to search by). */
async function vietArtists() {
  const [a, b] = await Promise.all([searchSpotify('vietnamese pop', 'artist'), searchSpotify('v-pop', 'artist')])
  const seen = new Set<string>()
  const items = [...a.items, ...b.items].filter(
    (x) => x.images.length > 0 && !NOT_ARTIST.test(x.name) && !seen.has(x.id) && !!seen.add(x.id),
  )
  return { ...a, items }
}

/** Spotify on the home page: Vietnamese artists, this year's releases, Vietnamese playlists. Hidden if Spotify isn't set up. */
export function SpotifyHome() {
  const { ref, seen } = useSeen<HTMLDivElement>()
  const artists = useSpotify(seen ? 'home:artists' : null, vietArtists)
  const albums = useSpotify(seen ? 'home:albums' : null, () => searchSpotify(`year:${THIS_YEAR}`, 'album'))
  const playlists = useSpotify(seen ? 'home:playlists' : null, () => searchSpotify('top hits việt nam', 'playlist'))
  const all = [artists, albums, playlists]
  const notReady = all.some((x) => x.error instanceof SpotifyError && x.error.reason === 'not_ready')
  const nothing = all.every((x) => x.error || (x.data && !x.data.items.length))

  if (notReady || nothing) return <div ref={ref} />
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
          <Shelf title="Mới phát hành trên Spotify" subtitle={`Năm ${THIS_YEAR}`}>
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
      {seen && playlists.loading ? (
        <CardsSkeleton />
      ) : (
        !!playlists.data?.items.length && (
          <Shelf title="Danh sách phát nhạc Việt" subtitle="Kho nhạc Spotify">
            {playlists.data.items.map((p) => (
              <SpCard
                key={p.id}
                id={p.id}
                to={`/sp/playlist/${p.id}`}
                state={{ name: p.name }}
                images={p.images}
                title={p.name}
                subtitle={p.owner ? `Của ${p.owner}` : 'Danh sách phát'}
                onPlay={() => openInDock('playlist', p.id, p.name)}
              />
            ))}
          </Shelf>
        )
      )}
      {all.some((x) => !!x.data?.items.length) && <SpotifyCredit className="-mt-5 mb-10 px-4 md:px-7" />}
    </div>
  )
}
