import { ExternalLink, X } from 'lucide-react'
import { Link } from 'react-router'
import { artistById, tracksByArtist } from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { useLibrary } from '../store/library'
import { usePlayer, useProgress, useUpNext } from '../store/player'
import { useTrack } from '../store/tracks'
import { useUi } from '../store/ui'
import { LikeButton, OutlineButton } from './Buttons'
import { Cover } from './Cover'
import { VideoSlot } from './Video'

export function NowPlayingPanel() {
  const currentId = usePlayer((s) => s.currentId)
  const context = usePlayer((s) => s.context)
  const track = useTrack(currentId)
  const upNext = useTrack(useUpNext())
  const artist = track?.artistId ? artistById[track.artistId] : undefined
  const following = useLibrary((s) => (artist ? s.followedArtists.includes(artist.id) : false))
  const color = useCoverColor(track?.cover)
  const source = useProgress((s) => s.source)

  if (!track) return null

  return (
    <aside
      className="scroll-area hidden w-[300px] shrink-0 overflow-y-auto rounded-xl xl:block 2xl:w-[340px]"
      style={{ background: `linear-gradient(to bottom, color-mix(in srgb, ${color} 55%, #121212), #121212 420px)` }}
    >
      <div className="sticky top-0 z-10 flex items-center justify-between px-4 py-4 backdrop-blur-xl">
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
        {track.youtubeId && source === 'youtube' ? (
          <VideoSlot className="aspect-[4/3] w-full rounded-xl" />
        ) : (
          <Cover spec={track.cover} eager className="aspect-square w-full rounded-xl shadow-[0_16px_40px_rgba(0,0,0,0.5)]" />
        )}
        <div className="mt-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            {track.albumId ? (
              <Link to={`/album/${track.albumId}`} className="block truncate text-2xl font-bold hover:underline">
                {track.title}
              </Link>
            ) : (
              <div className="truncate text-2xl font-bold">{track.title}</div>
            )}
            <div className="truncate text-subdued">{track.artistName}</div>
          </div>
          <LikeButton trackId={track.id} size={22} />
        </div>

        {artist && (
          <div className="mt-6 overflow-hidden rounded-xl bg-white/[0.06]">
            <div className="relative">
              <Cover spec={artist.cover} eager className="h-48 w-full rounded-none" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
              <div className="absolute bottom-3 left-4 text-sm font-bold">Giới thiệu về nghệ sĩ</div>
            </div>
            <div className="p-4">
              <Link to={`/artist/${artist.id}`} className="text-lg font-bold hover:underline">
                {artist.name}
              </Link>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-sm text-subdued">{tracksByArtist(artist.id).length} bài hát trên Spotifree</span>
                <OutlineButton onClick={() => useLibrary.getState().toggleFollow(artist.id)}>
                  {following ? 'Đang theo dõi' : 'Theo dõi'}
                </OutlineButton>
              </div>
            </div>
          </div>
        )}

        {track.youtubeId && (
          <div className="mt-4 rounded-xl bg-white/[0.06] p-4 text-sm">
            <div className="mb-2 font-bold">Nguồn</div>
            <div className="text-subdued">
              {source === 'preview'
                ? 'Đang phát đoạn nghe thử 30 giây từ Apple Music, vì video không phát được ở đây.'
                : 'Phát từ MV chính thức trên YouTube. Bật phụ đề (CC) trong video để xem lời nếu kênh có đăng.'}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
              <a
                href={`https://www.youtube.com/watch?v=${track.youtubeId}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-subdued hover:text-white"
              >
                <ExternalLink size={14} /> Xem trên YouTube
              </a>
              {track.appleUrl && (
                <a
                  href={track.appleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold text-subdued hover:text-white"
                >
                  <ExternalLink size={14} /> Apple Music
                </a>
              )}
            </div>
          </div>
        )}

        {(track.license || track.sourceUrl) && (
          <div className="mt-4 rounded-xl bg-white/[0.06] p-4 text-sm">
            <div className="mb-2 font-bold">Ghi công</div>
            <div className="text-subdued">
              "{track.title}" của <span className="text-white">{track.artistName}</span>
              {track.license && (
                <>
                  {' '}
                  • giấy phép{' '}
                  {track.licenseUrl ? (
                    <a href={track.licenseUrl} target="_blank" rel="noreferrer" className="text-white underline">
                      {track.license}
                    </a>
                  ) : (
                    track.license
                  )}
                </>
              )}
            </div>
            {track.sourceUrl && (
              <a
                href={track.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 font-semibold text-subdued hover:text-white"
              >
                <ExternalLink size={14} /> Nghe trên Jamendo
              </a>
            )}
          </div>
        )}

        <div className="mt-4 rounded-xl bg-white/[0.06] p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="font-bold">Tiếp theo</span>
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
