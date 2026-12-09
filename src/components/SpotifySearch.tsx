import { useEffect, useState } from 'react'
import { Shelf } from './Card'
import {
  CardsSkeleton,
  LoadMore,
  RowsSkeleton,
  SpCard,
  SpotifyCredit,
  SpotifyErrorState,
  SpTrackList,
  openInDock,
  playSpotify,
} from './Spotify'
import { albumTypeName, searchSpotify, spotifyArtistNames, useMore, useSpotify, type SpKind } from '../lib/spotify'

/** Waits until typing pauses, so Spotify isn't asked for every letter. */
function useSettled(value: string, ms = 450) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const tk = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(tk)
  }, [value, ms])
  return settled
}

type Tab = 'all' | SpKind
const TABS: { id: Tab; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'track', label: 'Bài hát' },
  { id: 'artist', label: 'Nghệ sĩ' },
  { id: 'album', label: 'Album' },
  { id: 'playlist', label: 'Danh sách phát' },
]

/** Results from the Spotify catalog under Spotifree's own results (or alone when Spotifree has none). */
export function SpotifyResults({ q, title }: { q: string; title: string }) {
  const query = useSettled(q.trim())
  const [tab, setTab] = useState<Tab>('all')
  if (query.length < 2) return null
  return (
    <section className="mt-4 mb-6">
      <div className="mb-1 px-4 md:px-7">
        <h2 className="text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em] md:text-[26px]">{title}</h2>
      </div>
      <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto px-4 pt-2 md:px-7" role="tablist">
        {TABS.map((tb) => (
          <button
            key={tb.id}
            role="tab"
            aria-selected={tab === tb.id}
            onClick={() => setTab(tb.id)}
            className={`shrink-0 rounded-full px-4 py-2 text-[13px] font-semibold whitespace-nowrap transition ${
              tab === tb.id ? 'bg-brand text-on-accent' : 'glass-soft text-white/90 hover:bg-white/[0.1]'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>
      {tab === 'all' ? <AllResults q={query} /> : <KindResults key={`${tab}:${query}`} q={query} kind={tab} />}
      <SpotifyCredit className="px-4 pt-2 md:px-7" />
    </section>
  )
}

function AllResults({ q }: { q: string }) {
  const tracks = useSpotify(`track:${q}`, () => searchSpotify(q, 'track'))
  const artists = useSpotify(`artist:${q}`, () => searchSpotify(q, 'artist'))
  const albums = useSpotify(`album:${q}`, () => searchSpotify(q, 'album'))
  const error = tracks.error ?? artists.error ?? albums.error
  const empty =
    !!tracks.data && !!artists.data && !!albums.data && !tracks.data.items.length && !artists.data.items.length && !albums.data.items.length

  if (error && !tracks.data && !artists.data && !albums.data) {
    return (
      <SpotifyErrorState
        error={error}
        onRetry={() => {
          tracks.retry()
          artists.retry()
          albums.retry()
        }}
      />
    )
  }
  if (empty) return <Empty q={q} />
  return (
    <>
      <div className="mb-8">
        <h3 className="mb-2 px-4 text-lg font-bold md:px-7">Bài hát</h3>
        {tracks.data ? <SpTrackList tracks={tracks.data.items.slice(0, 5)} context={searchContext(q)} /> : <RowsSkeleton />}
      </div>
      {artists.loading ? (
        <CardsSkeleton round />
      ) : (
        !!artists.data?.items.length && (
          <Shelf title="Nghệ sĩ">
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
      {albums.loading ? (
        <CardsSkeleton />
      ) : (
        !!albums.data?.items.length && (
          <Shelf title="Album">
            {albums.data.items.map((al) => (
              <SpCard
                key={al.id}
                id={al.id}
                to={`/sp/album/${al.id}`}
                images={al.images}
                title={al.name}
                subtitle={`${al.release_date?.slice(0, 4) ?? ''} • ${spotifyArtistNames(al.artists)}`}
                onPlay={() => playSpotify('album', al.id, al.name)}
              />
            ))}
          </Shelf>
        )
      )}
    </>
  )
}

const searchContext = (q: string) => ({ id: `search:${q}`, name: `Tìm kiếm "${q}"` })

function KindResults({ q, kind }: { q: string; kind: SpKind }) {
  const first = useSpotify(`${kind}:${q}`, () => searchSpotify(q, kind))
  const list = useMore(`${kind}:${q}`, first.data, (offset) => searchSpotify(q, kind, offset))

  if (first.error && !first.data) return <SpotifyErrorState error={first.error} onRetry={first.retry} />
  if (first.loading) return kind === 'track' ? <RowsSkeleton count={8} /> : <CardsSkeleton round={kind === 'artist'} />
  if (!list.items.length) return <Empty q={q} />

  const tail = (
    <>
      {list.error ? <SpotifyErrorState error={list.error} onRetry={list.more} className="mt-3" /> : null}
      {list.hasMore && !list.error && <LoadMore loading={list.loading} onClick={list.more} />}
    </>
  )
  if (kind === 'track') {
    return (
      <>
        <SpTrackList tracks={list.items as never} context={searchContext(q)} />
        {tail}
      </>
    )
  }
  return (
    <>
      <Shelf title={TABS.find((tb) => tb.id === kind)!.label} wrap>
        {(list.items as never[]).map((item) => (
          <KindCard key={(item as { id: string }).id} kind={kind} item={item} />
        ))}
      </Shelf>
      {tail}
    </>
  )
}

function KindCard({ kind, item }: { kind: SpKind; item: never }) {
  if (kind === 'artist') {
    const a = item as import('../lib/spotify').SpArtist
    return (
      <SpCard
        id={a.id}
        to={`/sp/artist/${a.id}`}
        images={a.images}
        title={a.name}
        subtitle="Nghệ sĩ"
        round
        onPlay={() => openInDock('artist', a.id, a.name)}
      />
    )
  }
  if (kind === 'album') {
    const al = item as import('../lib/spotify').SpAlbum
    return (
      <SpCard
        id={al.id}
        to={`/sp/album/${al.id}`}
        images={al.images}
        title={al.name}
        subtitle={`${albumTypeName(al.album_type)} • ${spotifyArtistNames(al.artists)}`}
        onPlay={() => playSpotify('album', al.id, al.name)}
      />
    )
  }
  const p = item as import('../lib/spotify').SpPlaylist
  return (
    <SpCard
      id={p.id}
      to={`/sp/playlist/${p.id}`}
      images={p.images}
      title={p.name}
      subtitle={p.owner ? `Của ${p.owner}` : 'Danh sách phát'}
      state={{ name: p.name }}
      onPlay={() => openInDock('playlist', p.id, p.name)}
    />
  )
}

function Empty({ q }: { q: string }) {
  return (
    <div className="mx-4 rounded-2xl bg-white/[0.03] px-5 py-8 text-center ring-1 ring-white/[0.06] md:mx-7">
      <div className="font-bold">Không có kết quả cho "{q}"</div>
      <div className="mt-1 text-sm text-subdued">Thử viết khác đi, ví dụ thêm dấu hoặc tên đầy đủ của nghệ sĩ.</div>
    </div>
  )
}
