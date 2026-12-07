import { AlertTriangle, CheckCircle2, Link2, Link2Off, Loader2, Music2, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import {
  checkAppleMusic,
  connectAppleMusic,
  disconnectAppleMusic,
  probeAppleMusic,
  useAppleMusic,
  type AppleStatus,
} from '../lib/applemusic'

/**
 * Cài đặt → Apple Music: connect an Apple Music account to hear catalog songs in full in Spotifree's
 * player (MusicKit). Apple's own window does the sign-in; Spotifree never sees the password, and the
 * listener's token stays with MusicKit in this browser.
 */

const STATUS: Record<AppleStatus, { label: string; tone: 'ok' | 'warn' | 'off' | 'busy' }> = {
  unknown: { label: 'Đang kiểm tra…', tone: 'busy' },
  unsupported: { label: 'Chỉ có trên web', tone: 'off' },
  unconfigured: { label: 'Chưa bật', tone: 'off' },
  disconnected: { label: 'Chưa kết nối', tone: 'off' },
  connecting: { label: 'Đang kết nối…', tone: 'busy' },
  connected: { label: 'Đã kết nối', tone: 'ok' },
  'no-subscription': { label: 'Chưa có quyền nghe cả bài', tone: 'warn' },
  error: { label: 'Lỗi xác thực', tone: 'warn' },
}

const TONES = {
  ok: 'text-emerald-300 bg-emerald-400/10',
  warn: 'text-amber-200 bg-amber-300/10',
  off: 'text-subdued bg-white/[0.06]',
  busy: 'text-sky-200 bg-sky-400/10',
}

const btn =
  'inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-bold transition disabled:opacity-50 enabled:hover:scale-[1.02]'

export function AppleMusicSettings() {
  const { status, message, storefront } = useAppleMusic()
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLElement>(null)
  const { hash } = useLocation()

  useEffect(() => {
    void probeAppleMusic()
  }, [])
  useEffect(() => {
    if (hash !== '#apple-music') return
    // After the page has settled (the route change scrolls to the top first).
    const t = setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 350)
    return () => clearTimeout(t)
  }, [hash])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } finally {
      setBusy(false)
    }
  }

  const s = STATUS[status]
  const linked = status === 'connected' || status === 'no-subscription' || status === 'error'
  return (
    <section
      ref={ref}
      id="apple-music"
      className="scroll-mt-24 rounded-3xl bg-white/[0.035] p-5 ring-1 ring-white/[0.07] md:p-6"
      aria-labelledby="apple-music-title"
    >
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fa2d48] text-white">
          <Music2 size={17} />
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
            <h2 id="apple-music-title" className="text-lg font-extrabold tracking-tight">
              Apple Music
            </h2>
            <p className="mt-0.5 text-sm text-subdued">
              Nghe cả bài các bài hát từ bảng xếp hạng và kho nhạc, ngay trong trình phát Spotifree.
            </p>
          </div>
          <span
            className={`order-first inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold sm:order-none ${TONES[s.tone]}`}
          >
            {s.tone === 'busy' ? (
              <Loader2 size={13} className="animate-spin" />
            ) : s.tone === 'ok' ? (
              <CheckCircle2 size={13} />
            ) : s.tone === 'warn' ? (
              <AlertTriangle size={13} />
            ) : null}
            {s.label}
          </span>
        </div>
      </div>

      <p className="text-sm leading-relaxed text-white/80">
        {status === 'unsupported'
          ? 'Nghe cả bài qua Apple Music hiện chỉ có trên trang web spotifreevn.github.io (mở bằng trình duyệt), chưa có trong ứng dụng Windows và iOS.'
          : status === 'unconfigured'
            ? 'Spotifree chưa bật Apple Music. Khi được bật, bạn có thể kết nối tài khoản Apple Music tại đây.'
            : status === 'connected'
              ? `Các bài có trên Apple Music phát cả bài qua tài khoản của bạn${storefront ? ` (khu vực ${storefront.toUpperCase()})` : ''}. Apple phát nhạc; Spotifree không lưu bài hát nào.`
              : status === 'no-subscription'
                ? 'Tài khoản đã kết nối nhưng Apple chỉ cho nghe đoạn thử 30 giây. Cần gói Apple Music (cá nhân, sinh viên hoặc gia đình) để nghe cả bài.'
                : 'Cần tài khoản Apple Music có gói đang hoạt động. Bạn đăng nhập trong cửa sổ của Apple; Spotifree không thấy mật khẩu của bạn.'}
      </p>
      {message && <p className="mt-2 rounded-lg bg-amber-300/10 px-3 py-2 text-sm break-words text-amber-100">{message}</p>}

      {status !== 'unsupported' && status !== 'unconfigured' && (
        <div className="mt-4 flex flex-wrap gap-2">
          {!linked ? (
            <button
              className={`${btn} bg-white text-black`}
              disabled={busy || status === 'connecting' || status === 'unknown'}
              onClick={() => void run(connectAppleMusic)}
            >
              {status === 'connecting' ? <Loader2 size={15} className="animate-spin" /> : <Link2 size={15} />} Kết nối Apple Music
            </button>
          ) : (
            <>
              <button className={`${btn} bg-white/[0.08] ring-1 ring-white/12`} disabled={busy} onClick={() => void run(checkAppleMusic)}>
                {busy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} Kiểm tra kết nối
              </button>
              <button
                className={`${btn} text-subdued ring-1 ring-white/12 hover:text-white`}
                disabled={busy}
                onClick={() => void run(disconnectAppleMusic)}
              >
                <Link2Off size={15} /> Ngắt kết nối
              </button>
            </>
          )}
          {status === 'no-subscription' && (
            <a href="https://www.apple.com/vn/apple-music/" target="_blank" rel="noreferrer" className={`${btn} bg-[#fa2d48] text-white`}>
              Đăng ký Apple Music
            </a>
          )}
        </div>
      )}
    </section>
  )
}
