import { X } from 'lucide-react'
import { Link } from 'react-router'
import { artistById } from '../data/catalog'
import { formatNumber } from '../lib/format'
import { usePlayer, useUpNext } from '../store/player'
import { useTrack } from '../store/tracks'
import { useUi } from '../store/ui'
import { LikeButton, OutlineButton } from './Buttons'
import { Cover } from './Cover'
import { useLibrary } from '../store/library'

export function NowPlayingPanel() {
  const currentId = usePlayer((s) => s.currentId)
  const context = usePlayer((s) => s.context)
  const track = useTrack(currentId)
  const upNext = useTrack(useUpNext())
  const artist = track?.artistId ? artistById[track.artistId] : undefined
  const following = useLibrary((s) => (artist ? s.followedArtists.includes(artist.id) : false))

  if (!track) return null

  return (
    <aside className="scroll-area hidden w-[300px] shrink-0 overflow-y-auto rounded-lg bg-surface xl:block 2xl:w-[340px]">
      <div className="sticky top-0 z-10 flex items-center justify-between bg-surface px-4 py-4">
        <span className="truncate font-bold">{context?.name ?? 'Đang phát'}</span>
        <button
          aria-label="Đóng"
          onClick={() => useUi.setState({ showNowPlaying: false })}
          className="rounded-full p-1.5 text-subdued hover:bg-white/10 hover:text-white"
        >
          <X size={18} />
        </button>
      </div>

      <div className="px-4 pb-4">
        <Cover spec={track.cover} className="aspect-square w-full rounded-lg shadow-xl" />
        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-2xl font-bold">{track.title}</div>
            <div className="truncate text-subdued">{track.artistName}</div>
          </div>
          <LikeButton trackId={track.id} size={20} />
        </div>

        {artist && (
          <div className="mt-6 overflow-hidden rounded-lg bg-elevated">
            <Cover spec={artist.cover} className="h-44 w-full rounded-none" />
            <div className="p-4">
              <div className="mb-1 text-sm font-bold">Giới thiệu về nghệ sĩ</div>
              <Link to={`/artist/${artist.id}`} className="font-bold hover:underline">
                {artist.name}
              </Link>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-sm text-subdued">
                  {formatNumber(artist.monthlyListeners)} người nghe hằng tháng
                </span>
                <OutlineButton onClick={() => useLibrary.getState().toggleFollow(artist.id)}>
                  {following ? 'Đang theo dõi' : 'Theo dõi'}
                </OutlineButton>
              </div>
              <p className="mt-3 line-clamp-3 text-sm text-subdued">{artist.bio}</p>
            </div>
          </div>
        )}

        <div className="mt-4 rounded-lg bg-elevated p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="font-bold">Tiếp theo trong danh sách chờ</span>
            <Link to="/queue" className="text-sm text-subdued hover:text-white hover:underline">
              Mở danh sách chờ
            </Link>
          </div>
          {upNext ? (
            <div className="flex items-center gap-3">
              <Cover spec={upNext.cover} className="h-12 w-12" />
              <div className="min-w-0">
                <div className="truncate">{upNext.title}</div>
                <div className="truncate text-sm text-subdued">{upNext.artistName}</div>
              </div>
            </div>
          ) : (
            <div className="text-sm text-subdued">Không còn bài nào trong danh sách chờ</div>
          )}
        </div>
      </div>
    </aside>
  )
}
