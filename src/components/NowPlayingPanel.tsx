import { BadgeCheck, ExternalLink, X } from 'lucide-react'
import { useAppleMusic } from '../lib/applemusic'
import { Link } from 'react-router'
import { artistById, tracksByArtist } from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { formatPlays } from '../lib/plays'
import { clampPanel, PANEL, useLayout } from '../store/layout'
import { useLibrary } from '../store/library'
import { usePlayer, usePlayingFrom, useProgress, useUpNext } from '../store/player'
import { useTrack } from '../store/tracks'
import { useUi } from '../store/ui'
import { ArtistLinks } from './ArtistLinks'
import { LikeButton, OutlineButton } from './Buttons'
import { Cover } from './Cover'
import { MixBadge, MixCover } from './MixTransition'
import { ResizeHandle } from './ResizeHandle'
import { VideoSlot } from './Video'

export function NowPlayingPanel() {
  const currentId = usePlayer((s) => s.currentId)
  const from = usePlayingFrom()
  const track = useTrack(currentId)
  const upNext = useTrack(useUpNext())
  const artist = track?.artistId ? artistById[track.artistId] : undefined
  const following = useLibrary((s) => (artist ? s.followedArtists.includes(artist.id) : false))
  const color = useCoverColor(track?.cover)
  const source = useProgress((s) => s.source)
  const appleOn = useAppleMusic((s) => s.status === 'connected')
  const width = useLayout((s) => s.panelWidth)

  if (!track) return null

  return (
    <div className="panel relative hidden shrink-0 xl:flex" style={{ width }}>
      <ResizeHandle
        edge="left"
        width={width}
        min={PANEL.min}
        max={PANEL.max}
        label="Đổi độ rộng khung Đang phát"
        onResize={(w) => useLayout.setState({ panelWidth: clampPanel(w) })}
        onReset={() => useLayout.setState({ panelWidth: PANEL.def })}
      />
      <aside
        className="np-wash glass flex w-full min-w-0 flex-col overflow-hidden rounded-[var(--radius-panel)]"
        style={{
          backgroundImage: `linear-gradient(to bottom, color-mix(in srgb, ${color} 45%, transparent), transparent 440px)`,
          ['--wash' as string]: color,
        }}
      >
        {/* The title row stays put and only what is below it scrolls, so nothing ever slides under its text. */}
        <div className="flex shrink-0 items-center justify-between px-5 py-4">
          <div className="min-w-0">
            <div className="text-[10px] font-bold tracking-[0.18em] text-white/55 uppercase">{from.label}</div>
            <div className="truncate text-sm font-bold">{from.name}</div>
          </div>
          <button
            aria-label="Đóng"
            onClick={() => useUi.setState({ showNowPlaying: false })}
            className="rounded-full p-1.5 text-subdued hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div
          className="np-scroll scroll-area min-h-0 flex-1 overflow-y-auto px-5 pb-5"
          onScroll={(e) => {
            const el = e.currentTarget
            if (el.scrollTop > 0) el.dataset.scrolled = ''
            else delete el.dataset.scrolled
          }}
        >
          <MixCover
            track={track}
            className="aspect-square w-full rounded-2xl shadow-[0_24px_50px_-12px_rgba(0,0,0,0.7)] ring-1 ring-white/10"
          />
          <MixBadge trackId={track.id} className="mt-4" />
          <div className="mt-5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              {track.albumId ? (
                <Link to={`/album/${track.albumId}`} className="block truncate text-2xl font-black tracking-[-0.01em] hover:underline">
                  {track.title}
                </Link>
              ) : (
                <div className="truncate text-2xl font-black tracking-[-0.01em]">{track.title}</div>
              )}
              <div className="truncate text-subdued">
                <ArtistLinks track={track} />
              </div>
            </div>
            <LikeButton trackId={track.id} size={22} />
          </div>

          {track.youtubeId && source === 'youtube' && (
            // YouTube requires its player to stay visible (at least 200×200), so it sits here, small.
            <div className="mt-5 flex flex-col items-center gap-2 glass-soft rounded-2xl p-3">
              <VideoSlot className="h-[200px] w-[200px] rounded-lg" />
              <div className="text-center text-xs text-subdued">Phát từ video chính thức trên YouTube • bật CC để xem lời</div>
            </div>
          )}

          {artist && (
            <div className="mt-6 overflow-hidden glass-soft rounded-2xl">
              <Link to={`/artist/${artist.id}`} className="relative block">
                <Cover
                  spec={artist.banner ? { ...artist.cover, image: artist.banner } : artist.cover}
                  eager
                  className="h-48 w-full rounded-none"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-transparent" />
                <div className="absolute top-3 left-4 text-sm font-bold">Giới thiệu về nghệ sĩ</div>
              </Link>
              <div className="p-4">
                <Link to={`/artist/${artist.id}`} className="inline-flex items-center gap-1.5 text-lg font-bold hover:underline">
                  {artist.name}
                  {artist.verified && (
                    <BadgeCheck size={18} className="shrink-0 text-on-accent" fill="var(--color-accent)" aria-label="Đã xác minh" />
                  )}
                </Link>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-sm text-subdued">
                    {artist.monthlyListeners
                      ? `${formatPlays(artist.monthlyListeners)} người nghe hằng tháng`
                      : `${tracksByArtist(artist.id).length} bài hát trên Spotifree`}
                  </span>
                  <OutlineButton onClick={() => useLibrary.getState().toggleFollow(artist.id)}>
                    {following ? 'Đang theo dõi' : 'Theo dõi'}
                  </OutlineButton>
                </div>
                {artist.bio && <p className="mt-3 line-clamp-4 text-sm leading-relaxed text-subdued">{artist.bio}</p>}
              </div>
            </div>
          )}

          {(track.youtubeId || track.catalogId) && (
            <div className="mt-4 glass-soft rounded-2xl p-4 text-sm">
              <div className="mb-2 font-bold">Nguồn</div>
              <div className="text-subdued">
                {source === 'preview'
                  ? track.youtubeId
                    ? 'Đang phát đoạn nghe thử 30 giây từ Apple Music, vì video không phát được ở đây.'
                    : 'Đang phát đoạn nghe thử 30 giây từ Apple Music: chưa có video chính thức trên YouTube cho bài này.'
                  : track.catalogId
                    ? `Phát cả bài từ video chính thức trên YouTube${track.youtubeChannel ? ` (kênh ${track.youtubeChannel})` : ''}. YouTube phát nhạc và có thể chèn quảng cáo; Spotifree không lưu bài hát.`
                    : 'Phát từ MV chính thức trên YouTube. Bật phụ đề (CC) trong video để xem lời nếu kênh có đăng.'}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                {track.youtubeId && (
                  <a
                    href={`https://www.youtube.com/watch?v=${track.youtubeId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 font-semibold text-subdued hover:text-white"
                  >
                    <ExternalLink size={14} /> Xem trên YouTube
                  </a>
                )}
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

          {track.appleId && (
            <div className="mt-4 glass-soft rounded-2xl p-4 text-sm">
              <div className="mb-2 font-bold">Nguồn</div>
              <div className="text-subdued">
                {source === 'apple' && appleOn
                  ? 'Phát cả bài qua tài khoản Apple Music của bạn. Apple phát nhạc; Spotifree không lưu bài hát.'
                  : 'Bài hát từ Apple Music: cần kết nối tài khoản Apple Music có gói đang hoạt động (Cài đặt) để nghe cả bài.'}
              </div>
              {track.appleUrl && (
                <a
                  href={track.appleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 font-semibold text-subdued hover:text-white"
                >
                  <ExternalLink size={14} /> Mở trên Apple Music
                </a>
              )}
            </div>
          )}

          {(track.license || track.sourceUrl) && (
            <div className="mt-4 glass-soft rounded-2xl p-4 text-sm">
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

          <div className="mt-4 glass-soft rounded-2xl p-4">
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
    </div>
  )
}
