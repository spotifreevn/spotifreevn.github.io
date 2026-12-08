import { Headphones } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { useIsMobile } from '../lib/platform'
import { t } from '../lib/i18n'

/**
 * Takes the place of the player for people who aren't signed in:
 * they can look around, but listening needs a (free) account.
 */
export function GuestBar() {
  const { pathname } = useLocation()
  const mobile = useIsMobile()
  const state = { from: pathname, reason: 'play' }

  if (mobile)
    return (
      <div className="shrink-0 px-2 pb-1">
        <div className="relative flex items-center gap-3 overflow-hidden rounded-2xl bg-elevated/90 p-2.5 pl-3.5 ring-1 ring-white/10 backdrop-blur-xl">
          <span className="bg-brand absolute inset-y-0 left-0 w-1" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">{t('Nghe nhạc miễn phí')}</div>
            <div className="text-xs text-subdued">{t('Đăng ký để bắt đầu nghe')}</div>
          </div>
          <Link to="/signup" state={state} className="bg-brand shrink-0 rounded-full px-4 py-2 text-sm font-bold text-on-accent">
            {t('Đăng ký')}
          </Link>
        </div>
      </div>
    )

  return (
    <div className="glass panel relative flex h-[88px] shrink-0 items-center gap-5 overflow-hidden rounded-[var(--radius-panel)] px-5">
      <div
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          background:
            'radial-gradient(60% 140% at 0% 50%, color-mix(in srgb, var(--color-accent) 22%, transparent), transparent 70%), radial-gradient(50% 140% at 100% 50%, color-mix(in srgb, var(--color-violet) 18%, transparent), transparent 70%)',
        }}
        aria-hidden
      />
      <span className="bg-brand relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-on-accent shadow-[0_8px_24px_-6px_color-mix(in_srgb,var(--color-accent)_60%,transparent)]">
        <Headphones size={24} />
      </span>
      <div className="relative min-w-0 flex-1">
        <div className="font-extrabold tracking-tight">{t('Bạn đang xem thử Spotifree')}</div>
        <div className="truncate text-sm text-white/75">
          {t('Tạo tài khoản miễn phí để nghe toàn bộ bài hát, lưu nhạc bạn thích và tạo danh sách phát riêng.')}
        </div>
      </div>
      <div className="relative flex shrink-0 items-center gap-2">
        <Link
          to="/login"
          state={state}
          className="rounded-full px-5 py-2.5 text-sm font-bold text-white/80 transition hover:scale-[1.03] hover:text-white"
        >
          {t('Đăng nhập')}
        </Link>
        <Link
          to="/signup"
          state={state}
          className="bg-brand rounded-full px-6 py-3 text-sm font-extrabold text-on-accent shadow-[0_8px_24px_-8px_color-mix(in_srgb,var(--color-accent)_60%,transparent)] transition hover:scale-[1.03] hover:brightness-110"
        >
          {t('Đăng ký miễn phí')}
        </Link>
      </div>
    </div>
  )
}
