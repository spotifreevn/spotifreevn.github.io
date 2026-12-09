import { ArrowLeft, ChevronRight, Plus } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'
import { useLibrary } from '../store/library'
import { editCollab, useSocial } from '../store/social'
import { playSimilar, usePlayer } from '../store/player'
import { useIsMobile } from '../lib/platform'
import { toast } from '../store/ui'
import { shareLink, trackLink } from './LibraryMenu'
import { addToJam, useJam } from '../lib/jam'
import { openGift } from './Gift'
import { hasCode, openCode } from './SpotifreeCode'
import type { Track } from '../types'
import { viError } from '../lib/errors'
import { t } from '../lib/i18n'

export interface MenuState {
  x: number
  y: number
  track: Track
  /** Position in the playlist, when the menu is opened from a playlist page. */
  playlistIndex?: number
}

export function TrackMenu({
  menu,
  playlistId,
  onRemove,
  onClose,
}: {
  menu: MenuState
  playlistId?: string
  onRemove?: () => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: menu.x, top: menu.y })
  const [view, setView] = useState<'main' | 'playlists'>('main')
  const navigate = useNavigate()
  const { track } = menu
  const mobile = useIsMobile()

  const playlists = useLibrary((s) => s.playlists)
  const collabs = useSocial((s) => s.collabs)
  const liked = useLibrary((s) => s.liked.some((l) => l.id === track.id))
  const lib = useLibrary.getState()
  const jamOn = useJam((s) => !!s.id) && !track.local

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    setPos({
      left: Math.min(menu.x, window.innerWidth - width - 8),
      top: Math.min(menu.y, window.innerHeight - height - 8),
    })
  }, [menu.x, menu.y, view])

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    // A positioned popup would drift on scroll; the mobile sheet scrolls itself.
    const onScroll = (e: Event) => {
      if (!mobile && !ref.current?.contains(e.target as Node)) onClose()
    }
    window.addEventListener('resize', onClose)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onClose)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [onClose, mobile])

  const act = (fn: () => void) => () => {
    fn()
    onClose()
  }

  const addTo = (pid: string, name: string) => {
    lib.addToPlaylist(pid, track.id)
    toast(t('Đã thêm vào {0}', name))
  }

  return createPortal(
    <>
      {mobile && <div className="fixed inset-0 z-50 bg-black/60" />}
      <div
        ref={ref}
        style={mobile ? undefined : pos}
        className={
          mobile
            ? 'fixed inset-x-0 bottom-0 z-50 max-h-[calc(75dvh/var(--zoom))] overflow-y-auto rounded-t-2xl bg-popover p-2 pb-[calc(env(safe-area-inset-bottom)+8px)] text-base shadow-2xl'
            : 'fixed z-50 max-h-[calc(70dvh/var(--zoom))] min-w-56 overflow-y-auto rounded-xl bg-popover p-1.5 text-sm shadow-2xl shadow-black/60 ring-1 ring-white/10'
        }
        onContextMenu={(e) => e.preventDefault()}
      >
        {mobile && (
          <div className="mb-2 flex items-center gap-3 border-b border-white/10 px-3 pt-2 pb-3">
            <div className="min-w-0">
              <div className="truncate font-bold">{track.title}</div>
              <div className="truncate text-sm text-subdued">{track.artistName}</div>
            </div>
          </div>
        )}
        {view === 'main' ? (
          <>
            <Item onClick={() => setView('playlists')} right={<ChevronRight size={16} />}>
              {t('Thêm vào danh sách phát')}
            </Item>
            {onRemove && <Item onClick={act(onRemove)}>{t('Xóa khỏi danh sách phát này')}</Item>}
            {playlistId && menu.playlistIndex != null && (
              <Item
                onClick={act(() => {
                  lib.removeFromPlaylist(playlistId, menu.playlistIndex!)
                  toast(t('Đã xóa khỏi danh sách phát'))
                })}
              >
                {t('Xóa khỏi danh sách phát này')}
              </Item>
            )}
            <Item
              onClick={act(() => {
                const now = lib.toggleLike(track.id)
                toast(now ? t('Đã thêm vào Bài hát đã thích') : t('Đã xóa khỏi Bài hát đã thích'))
              })}
            >
              {liked ? t('Xóa khỏi Bài hát đã thích') : t('Lưu vào Bài hát đã thích')}
            </Item>
            <Item
              onClick={act(() => {
                if (useJam.getState().id) return addToJam(track.id)
                usePlayer.getState().addToQueue(track.id)
                toast(t('Đã thêm vào hàng đợi'))
              })}
            >
              {jamOn ? t('Thêm vào Jam') : t('Thêm vào hàng đợi')}
            </Item>
            {!track.local && track.src && <Item onClick={act(() => playSimilar(track.id))}>{t('Phát nhạc tương tự')}</Item>}
            <div className="my-1 h-px bg-white/10" />
            {track.artistId && <Item onClick={act(() => navigate(`/artist/${track.artistId}`))}>{t('Chuyển tới nghệ sĩ')}</Item>}
            {track.albumId && <Item onClick={act(() => navigate(`/album/${track.albumId}`))}>{t('Chuyển tới album')}</Item>}
            {!track.local && <Item onClick={act(() => navigate(`/track/${encodeURIComponent(track.id)}`))}>{t('Xem trang bài hát')}</Item>}
            {!track.local && (
              <Item onClick={act(() => void shareLink(trackLink(track.id), `${track.title} – ${track.artistName}`))}>
                {t('Chia sẻ bài hát')}
              </Item>
            )}
            {hasCode(track.id) && (
              <Item onClick={act(() => openCode({ id: track.id, title: track.title, subtitle: track.artistName, cover: track.cover }))}>
                {t('Hiện mã Spotifree')}
              </Item>
            )}
            {!track.local && <Item onClick={act(() => openGift(track))}>{t('Gửi tặng bài hát')}</Item>}
          </>
        ) : (
          <>
            <Item onClick={() => setView('main')} right={<ArrowLeft size={16} />}>
              <span className="text-subdued">{t('Quay lại')}</span>
            </Item>
            <Item
              onClick={act(() => {
                const id = lib.createPlaylist()
                const name = useLibrary.getState().playlists.find((p) => p.id === id)!.name
                addTo(id, name)
              })}
              right={<Plus size={16} />}
            >
              {t('Danh sách phát mới')}
            </Item>
            <div className="my-1 h-px bg-white/10" />
            {playlists.length === 0 && !collabs.length && <div className="px-3 py-2 text-subdued">{t('Chưa có danh sách phát nào')}</div>}
            {playlists.map((p) => (
              <Item key={p.id} onClick={act(() => addTo(p.id, p.name))}>
                {p.name}
              </Item>
            ))}
            {!track.local &&
              collabs.map((c) => (
                <Item
                  key={c.id}
                  onClick={act(() =>
                    editCollab(c.id, [track.id], [])
                      .then(() => toast(t('Đã thêm vào {0}', c.name)))
                      .catch((e: Error) => toast(viError(e))),
                  )}
                >
                  {c.name} <span className="text-subdued">{t('• cộng tác')}</span>
                </Item>
              ))}
          </>
        )}
      </div>
    </>,
    document.body,
  )
}

function Item({ children, onClick, right }: { children: ReactNode; onClick: () => void; right?: ReactNode }) {
  return (
    <button onClick={onClick} className="flex w-full items-center justify-between gap-6 rounded-sm px-3 py-2.5 text-left hover:bg-white/10">
      <span className="truncate">{children}</span>
      {right}
    </button>
  )
}
