import { Link, useSearchParams } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { TrackList } from '../components/TrackList'
import { Cover } from '../components/Cover'
import { albums, albumsByGenre, artists, ccGenres, tracks as catalogTracks, vnGenres } from '../data/catalog'
import type { Genre } from '../types'
import { normalize } from '../lib/format'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { useTrackStore } from '../store/tracks'
import type { PlayContext } from '../types'

export default function Search() {
  const [params] = useSearchParams()
  const q = (params.get('q') ?? '').trim()
  return <div className="px-1 pt-20 pb-10 md:px-3">{q ? <Results q={q} /> : <Browse />}</div>
}

function Browse() {
  return (
    <div className="px-3">
      <h2 className="mb-4 text-2xl font-bold">Nhạc Việt</h2>
      <GenreGrid list={vnGenres} />
      <h2 className="mt-10 mb-4 text-2xl font-bold">Nhạc quốc tế tự do</h2>
      <GenreGrid list={ccGenres} local />
    </div>
  )
}

function GenreGrid({ list, local = false }: { list: Genre[]; local?: boolean }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] md:gap-6">
        {list.map((g) => {
          const art = albumsByGenre(g.id)[0]
          return (
            <Link
              key={g.id}
              to={`/genre/${g.id}`}
              className="group relative aspect-[1.6] overflow-hidden rounded-xl p-3 text-lg font-bold transition hover:brightness-110 md:p-4 md:text-2xl"
              style={{ background: g.color }}
            >
              <span className="relative z-10">{g.name}</span>
              {art && (
                <Cover
                  spec={art.cover}
                  eager
                  className="absolute -right-3 -bottom-1 h-[58%] w-auto aspect-square rotate-[25deg] shadow-[0_4px_16px_rgba(0,0,0,0.45)] transition-transform duration-300 group-hover:rotate-[18deg] group-hover:scale-105"
                />
              )}
            </Link>
          )
        })}
        {local && (
        <Link
          to="/local"
          className="relative aspect-[1.6] overflow-hidden rounded-lg bg-[#b3486f] p-3 text-lg font-bold transition hover:brightness-110 md:p-4 md:text-2xl"
        >
          Tệp cục bộ
        </Link>
        )}
      </div>
    </>
  )
}

function Results({ q }: { q: string }) {
  const resolve = useResolveContext()
  const local = useTrackStore((s) => s.local)
  const playlists = useLibrary((s) => s.playlists)
  const needle = normalize(q)
  const match = (...fields: (string | undefined)[]) => fields.some((f) => f && normalize(f).includes(needle))

  const foundTracks = [...catalogTracks, ...local].filter((t) => match(t.title, t.artistName, t.albumTitle))
  const foundArtists = artists.filter((a) => match(a.name))
  const foundAlbums = albums.filter((a) => match(a.title))
  const foundPlaylists = playlists.filter((p) => match(p.name, p.description))

  const toItems = (list: PlayContext[]) => list.map(resolve).filter((x): x is ResolvedContext => !!x)
  const artistItems = toItems(foundArtists.map((a) => ({ type: 'artist', id: a.id, name: a.name })))
  const albumItems = toItems(foundAlbums.map((a) => ({ type: 'album', id: a.id, name: a.title })))
  const playlistItems = toItems(foundPlaylists.map((p) => ({ type: 'playlist', id: p.id, name: p.name })))

  const top = artistItems[0] ?? albumItems[0] ?? playlistItems[0]
  const searchContext: PlayContext = { type: 'search', id: q, name: `Tìm kiếm "${q}"` }

  if (!foundTracks.length && !top) {
    return (
      <div className="mt-24 text-center">
        <h2 className="text-2xl font-bold">Không tìm thấy kết quả cho "{q}"</h2>
        <p className="mt-2 text-subdued">Hãy kiểm tra lại chính tả hoặc thử từ khóa khác.</p>
      </div>
    )
  }

  return (
    <>
      <div className="mb-8 grid gap-6 px-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        {top && (
          <section>
            <h2 className="mb-3 text-2xl font-bold">Kết quả hàng đầu</h2>
            <TopResult item={top} />
          </section>
        )}
        {foundTracks.length > 0 && (
          <section className="min-w-0">
            <h2 className="mb-3 text-2xl font-bold">Bài hát</h2>
            <div className="-mx-2 md:-mx-6">
              <TrackList
                rows={foundTracks.slice(0, 4).map((track) => ({ track }))}
                context={searchContext}
                showAlbum={false}
                showHeader={false}
              />
            </div>
          </section>
        )}
      </div>
      {artistItems.length > 0 && (
        <Shelf title="Nghệ sĩ">
          {artistItems.map((i) => (
            <ContextCard key={i.ctx.id} item={i} />
          ))}
        </Shelf>
      )}
      {albumItems.length > 0 && (
        <Shelf title="Album">
          {albumItems.map((i) => (
            <ContextCard key={i.ctx.id} item={i} />
          ))}
        </Shelf>
      )}
      {playlistItems.length > 0 && (
        <Shelf title="Danh sách phát">
          {playlistItems.map((i) => (
            <ContextCard key={i.ctx.id} item={i} />
          ))}
        </Shelf>
      )}
      {foundTracks.length > 4 && (
        <section>
          <h2 className="mb-3 px-3 text-2xl font-bold">Tất cả bài hát</h2>
          <TrackList rows={foundTracks.map((track) => ({ track }))} context={searchContext} />
        </section>
      )}
    </>
  )
}

function TopResult({ item }: { item: ResolvedContext }) {
  const { playing } = useContextState(item.ctx.type, item.ctx.id)
  const playContextOrToggle = usePlayer((s) => s.playContextOrToggle)
  const kinds: Record<string, string> = { artist: 'Nghệ sĩ', album: 'Album', playlist: 'Danh sách phát' }
  const kind = kinds[item.ctx.type] ?? ''
  return (
    <Link to={item.to} className="group relative block rounded-lg bg-[#181818] p-5 transition-colors hover:bg-[#282828]">
      {item.cover(`h-24 w-24 shadow-xl ${item.round ? '' : 'rounded-md'}`)}
      <div className="mt-5 truncate text-3xl font-bold">{item.title}</div>
      <div className="mt-1 text-sm text-subdued">
        <span className="mr-2 rounded-full bg-black/40 px-3 py-1 font-bold text-white">{kind}</span>
      </div>
      <div
        className={`absolute right-5 bottom-5 transition-all ${
          playing ? 'opacity-100' : 'translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100'
        }`}
      >
        <PlayButton playing={playing} onClick={() => playContextOrToggle(item.ids, item.ctx)} />
      </div>
    </Link>
  )
}
