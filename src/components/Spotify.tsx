import { Check, Copy, ExternalLink, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  getClientId,
  hasBuiltInClientId,
  login,
  logout,
  redirectUri,
  setClientId,
  spotifySearchUrl,
  spotifySupported,
  useSpotify,
} from '../lib/spotify'
import type { Track } from '../types'

const openDialog = () => useSpotify.setState({ dialogOpen: true })

/** The Spotify icon, to mark where Spotify content and actions are (per Spotify's branding rules). */
export function SpotifyIcon({ size = 16, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden>
      <circle cx="12" cy="12" r="12" fill="#1ed760" />
      <path
        d="M6.5 9.3c3.7-1.1 8-.8 11.2 1.1M7 12.5c3-.9 6.6-.6 9.3 1M7.6 15.5c2.4-.7 5.1-.5 7.3.8"
        stroke="#000"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  )
}

/** Top bar: connect / connected state. */
export function SpotifyConnectButton() {
  const status = useSpotify((s) => s.status)
  const user = useSpotify((s) => s.user)
  if (!spotifySupported) return null
  if (status === 'ready' && user) {
    return (
      <button
        onClick={openDialog}
        title={`Đã kết nối Spotify: ${user.name}`}
        className="hidden items-center gap-2 rounded-full bg-black/60 py-1 pr-3 pl-1 text-sm font-semibold transition hover:bg-black md:flex"
      >
        {user.image ? (
          <img src={user.image} alt="" className="h-6 w-6 rounded-full object-cover" />
        ) : (
          <SpotifyIcon size={24} />
        )}
        <span className="max-w-[140px] truncate">{user.name}</span>
        <SpotifyIcon size={14} />
      </button>
    )
  }
  return (
    <button
      onClick={openDialog}
      className="hidden items-center gap-2 rounded-full bg-white px-4 py-1.5 text-sm font-bold text-black transition hover:scale-105 md:flex"
    >
      <SpotifyIcon size={18} />
      {status === 'connecting' ? 'Đang kết nối…' : 'Kết nối Spotify'}
    </button>
  )
}

/** "Listen to the full song" actions for a Vietnamese (preview) track. */
export function ListenFull({ track, className = '' }: { track: Track; className?: string }) {
  const status = useSpotify((s) => s.status)
  const link = 'inline-flex items-center gap-1.5 font-semibold text-subdued hover:text-white'
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${className}`}>
      {spotifySupported && status !== 'ready' && (
        <button
          onClick={openDialog}
          className="inline-flex items-center gap-2 rounded-full bg-[#1ed760] px-3.5 py-1.5 text-sm font-bold text-black transition hover:scale-105"
        >
          <SpotifyIcon size={16} className="[&>circle]:fill-black [&>path]:stroke-[#1ed760]" /> Nghe trọn bài
        </button>
      )}
      <a href={spotifySearchUrl(track)} target="_blank" rel="noreferrer" className={link}>
        <SpotifyIcon size={14} /> Mở trong Spotify
      </a>
      {track.appleUrl && (
        <a href={track.appleUrl} target="_blank" rel="noreferrer" className={link}>
          <ExternalLink size={14} /> Apple Music
        </a>
      )}
    </div>
  )
}

/** Sign-in dialog, with the one-time setup of a Spotify app when no Client ID is configured. */
export function SpotifyDialog() {
  const open = useSpotify((s) => s.dialogOpen)
  const status = useSpotify((s) => s.status)
  const error = useSpotify((s) => s.error)
  const user = useSpotify((s) => s.user)
  const [clientId, setId] = useState(getClientId())
  const [editing, setEditing] = useState(!getClientId())
  const [copied, setCopied] = useState(false)
  const close = () => useSpotify.setState({ dialogOpen: false })

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  if (!open) return null
  const copy = () => {
    navigator.clipboard.writeText(redirectUri())
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={close}>
      <div
        role="dialog"
        aria-label="Kết nối Spotify"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-[520px] overflow-y-auto rounded-2xl bg-[#1c1c1e] p-6 shadow-2xl"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <SpotifyIcon size={36} />
            <div>
              <h2 className="text-xl font-bold">Nghe trọn bài với Spotify</h2>
              <p className="text-sm text-subdued">Phát nhạc thẳng từ tài khoản Spotify Premium của bạn.</p>
            </div>
          </div>
          <button aria-label="Đóng" onClick={close} className="rounded-full p-1 text-subdued hover:bg-white/10 hover:text-white">
            <X size={20} />
          </button>
        </div>

        {error && <div className="mb-4 rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-200">{error}</div>}

        {!spotifySupported ? (
          <div className="space-y-3 text-sm text-subdued">
            <p>
              Spotify chỉ cho phát trọn bài trong trình duyệt trên máy tính (Chrome, Edge, Firefox, Safari). Trên
              điện thoại và app Windows, Spotifree phát đoạn nghe thử 30 giây.
            </p>
            <p>
              Để nghe trọn bài ở đây, bấm <b className="text-white">Mở trong Spotify</b> ở mỗi bài, hoặc mở Spotifree
              trên web:{' '}
              <a href="https://spotifreevn.github.io/" target="_blank" rel="noreferrer" className="text-white underline">
                spotifreevn.github.io
              </a>
            </p>
          </div>
        ) : status === 'ready' && user ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl bg-white/[0.06] p-3">
              {user.image ? (
                <img src={user.image} alt="" className="h-12 w-12 rounded-full object-cover" />
              ) : (
                <SpotifyIcon size={48} />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate font-bold">{user.name}</div>
                <div className="text-sm text-[#1ed760]">Đã kết nối • phát trọn bài</div>
              </div>
            </div>
            <p className="text-sm text-subdued">
              Các bài nhạc Việt giờ phát đầy đủ qua Spotify. Trong ứng dụng Spotify, Spotifree hiện là thiết bị
              "Spotifree".
            </p>
            <button
              onClick={() => {
                logout()
                close()
              }}
              className="rounded-full border border-white/30 px-5 py-2 text-sm font-bold hover:border-white"
            >
              Ngắt kết nối
            </button>
          </div>
        ) : editing && !hasBuiltInClientId ? (
          <div className="space-y-4 text-sm">
            <p className="text-subdued">
              Làm một lần (khoảng 3 phút). Spotify yêu cầu mỗi ứng dụng có một "app" riêng trên trang dành cho nhà
              phát triển. Cần tài khoản <b className="text-white">Spotify Premium</b>.
            </p>
            <ol className="list-decimal space-y-2.5 pl-5 text-subdued marker:text-white">
              <li>
                Mở{' '}
                <a
                  href="https://developer.spotify.com/dashboard"
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-white underline"
                >
                  developer.spotify.com/dashboard
                </a>
                , đăng nhập, bấm <b className="text-white">Create app</b>.
              </li>
              <li>
                Đặt tên bất kỳ (ví dụ Spotifree). Ô <b className="text-white">Redirect URI</b> dán địa chỉ này:
                <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-black/40 px-3 py-2 font-mono text-xs text-white">
                  <span className="min-w-0 flex-1 truncate">{redirectUri()}</span>
                  <button onClick={copy} className="shrink-0 text-subdued hover:text-white" aria-label="Sao chép">
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              </li>
              <li>
                Tích chọn <b className="text-white">Web API</b> và <b className="text-white">Web Playback SDK</b>,
                đồng ý điều khoản, bấm Save.
              </li>
              <li>
                Vào <b className="text-white">Settings → User Management</b>, thêm email Spotify của bạn (và tối đa 4
                người khác muốn dùng).
              </li>
              <li>
                Sao chép <b className="text-white">Client ID</b> và dán vào đây:
              </li>
            </ol>
            <input
              value={clientId}
              onChange={(e) => setId(e.target.value)}
              placeholder="Client ID (32 ký tự)"
              className="w-full rounded-lg bg-[#2a2a2d] px-3 py-2.5 font-mono text-sm text-white outline-none placeholder:text-subdued focus:ring-2 focus:ring-white"
            />
            <button
              disabled={!/^[0-9a-f]{32}$/i.test(clientId.trim())}
              onClick={() => {
                setClientId(clientId)
                setEditing(false)
                void login()
              }}
              className="w-full rounded-full bg-[#1ed760] py-3 font-bold text-black transition enabled:hover:scale-[1.02] disabled:opacity-40"
            >
              Lưu và kết nối Spotify
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-subdued">
              Đăng nhập Spotify để Spotifree phát trọn bài, chỉ âm thanh, ngay trong trình duyệt. Cần tài khoản{' '}
              <b className="text-white">Spotify Premium</b>.
            </p>
            <button
              onClick={() => void login()}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-[#1ed760] py-3 font-bold text-black transition hover:scale-[1.02]"
            >
              Đăng nhập Spotify
            </button>
            {!hasBuiltInClientId && (
              <button onClick={() => setEditing(true)} className="text-xs text-subdued underline hover:text-white">
                Đổi Client ID
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
