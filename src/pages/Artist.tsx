import { BadgeCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { OutlineButton, PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import { useResolveContext } from '../components/contexts'
import { Cover } from '../components/Cover'
import { ActionBar } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { albumsByArtist, artistById, popularTracksByArtist } from '../data/catalog'
import { formatNumber, headerColorFor } from '../lib/format'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { toast, useHeaderColor } from '../store/ui'
import NotFound from './NotFound'

export default function ArtistPage() {
  const { id = '' } = useParams()
  const artist = artistById[id]
  const following = useLibrary((s) => s.followedArtists.includes(id))
  const { playing } = useContextState('artist', id)
  const resolve = useResolveContext()
  const [expanded, setExpanded] = useState(false)
  const popular = useMemo(() => popularTracksByArtist(id), [id])
  const rows = useMemo(() => popular.slice(0, expanded ? 10 : 5).map((track) => ({ track })), [popular, expanded])
  useHeaderColor(artist ? headerColorFor(artist.cover) : null)

  if (!artist) return <NotFound />
  const color = headerColorFor(artist.cover)
  const context = { type: 'artist' as const, id, name: artist.name }
  const discography = albumsByArtist(id).flatMap((a) => {
    const item = resolve({ type: 'album', id: a.id, name: a.title })
    return item ? [{ item, subtitle: `${a.year} • ${a.type}` }] : []
  })

  return (
    <div className="pb-10">
      <header className="relative flex h-[40vh] max-h-[400px] min-h-[300px] items-end overflow-hidden">
        <div className="absolute inset-0">
          <Cover spec={artist.cover} className="h-full w-full rounded-none" />
        </div>
        <div className="absolute inset-0 bg-linear-to-b from-transparent via-black/10 to-black/60" />
        <div className="relative px-4 pb-4 md:px-6 md:pb-6">
          <div className="flex items-center gap-2 text-sm">
            <BadgeCheck size={24} className="text-sky-400" fill="currentColor" stroke="white" />
            Nghệ sĩ được xác minh
          </div>
          <h1 className="my-2 text-5xl leading-none font-black tracking-tighter md:text-6xl xl:text-8xl">
            {artist.name}
          </h1>
          <div>{formatNumber(artist.monthlyListeners)} người nghe hằng tháng</div>
        </div>
      </header>

      <ActionBar color={color}>
        <PlayButton
          size="lg"
          playing={playing}
          onClick={() => usePlayer.getState().playContextOrToggle(popular.map((t) => t.id), context)}
        />
        <OutlineButton
          onClick={() => toast(useLibrary.getState().toggleFollow(id) ? `Đã theo dõi ${artist.name}` : `Đã bỏ theo dõi ${artist.name}`)}
        >
          {following ? 'Đang theo dõi' : 'Theo dõi'}
        </OutlineButton>
      </ActionBar>

      <h2 className="mb-2 px-6 text-2xl font-bold">Phổ biến</h2>
      <TrackList rows={rows} context={context} showHeader={false} showAlbum={false} showPlays showArtist={false} />
      {popular.length > 5 && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="mt-2 ml-6 px-4 text-sm font-bold text-subdued hover:text-white"
        >
          {expanded ? 'Ẩn bớt' : 'Xem thêm'}
        </button>
      )}

      <div className="mt-10 px-3">
        <Shelf title="Danh sách đĩa nhạc">
          {discography.map(({ item, subtitle }) => (
            <ContextCard key={item.ctx.id} item={item} subtitle={subtitle} />
          ))}
        </Shelf>
      </div>

      <section className="mt-6 px-6">
        <h2 className="mb-4 text-2xl font-bold">Giới thiệu</h2>
        <div className="relative max-w-3xl overflow-hidden rounded-lg">
          <Cover spec={artist.cover} className="h-[360px] w-full rounded-none" />
          <div className="absolute inset-0 flex flex-col justify-end bg-linear-to-t from-black/85 to-transparent p-8">
            <div className="font-bold">{formatNumber(artist.monthlyListeners)} người nghe hằng tháng</div>
            <p className="mt-2 max-w-xl text-subdued">{artist.bio}</p>
          </div>
        </div>
      </section>
    </div>
  )
}
