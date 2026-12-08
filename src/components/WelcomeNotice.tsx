import { HeartHandshake, ListMusic, MonitorSmartphone } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { LogoMark } from './Logo'
import { LanguageFlags } from './LanguagePicker'
import { t } from '../lib/i18n'

const KEY = 'spotifree-notice'

const seen = () => {
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Shown each time Spotifree is opened (once per tab: not again when moving between pages or reloading
 * after closing it): what the project is, with the way to the copyright and takedown page.
 */
export function WelcomeNotice() {
  const [open, setOpen] = useState(() => !seen())
  const okRef = useRef<HTMLButtonElement>(null)

  const close = () => {
    try {
      sessionStorage.setItem(KEY, '1')
    } catch {
      // No storage: it simply shows again on the next load.
    }
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    okRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!open) return null

  return createPortal(
    <div className="backdrop-in fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-3 backdrop-blur-md sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notice-title"
        className="dialog-in relative flex max-h-[calc(100dvh/var(--zoom)-1.5rem)] w-full max-w-[480px] flex-col overflow-hidden rounded-[28px] bg-elevated shadow-[0_40px_120px_-20px_rgba(0,0,0,0.9)] ring-1 ring-white/10"
      >
        <div className="bg-brand pointer-events-none absolute -top-28 left-1/2 h-48 w-80 -translate-x-1/2 rounded-full opacity-25 blur-3xl" />

        {/* The text scrolls on small screens; the buttons stay in view. */}
        <div className="scroll-area relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-6 sm:px-7 sm:pt-7">
          <div className="flex items-start justify-between gap-3">
            <LogoMark className="h-12 w-12" />
            <LanguageFlags />
          </div>
          <h2 id="notice-title" className="mt-4 text-[26px] leading-tight font-black tracking-[-0.01em]">
            {t('Chào mừng đến với Spotifree')}
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-white/75">
            {t('Một dự án nghe nhạc')} <b className="text-white">{t('miễn phí, phi lợi nhuận')}</b>
            {t(', làm vì yêu âm nhạc Việt. Trước khi nghe, bạn đọc qua đôi điều nhé.')}
          </p>

          <ul className="mt-5 space-y-3">
            <Point icon={<HeartHandshake size={18} />} title={t('Hoàn toàn phi lợi nhuận')}>
              {t('Không thu phí, không gói trả phí, không bán dữ liệu. Spotifree không kiếm tiền từ bất kỳ bài hát nào.')}
            </Point>
            <Point icon={<MonitorSmartphone size={18} />} title={t('Nghe ở mọi nơi')}>
              {t(
                'Nghe trên web hoặc cài app cho Windows. Bản web chạy tốt trên máy tính, laptop, máy tính bảng, điện thoại và cả màn hình phụ.',
              )}
            </Point>
            <Point icon={<ListMusic size={18} />} title={t('Thư viện của riêng bạn')}>
              {t('Thích bài hát, tạo danh sách phát, theo dõi nghệ sĩ và trộn gu nghe nhạc cùng bạn bè với Giai điệu chung.')}
            </Point>
          </ul>

          <p className="mt-5 text-xs leading-relaxed text-white/45">
            {t(
              'Spotifree là dự án độc lập, không liên kết với Spotify hay bất kỳ nền tảng âm nhạc nào. Hãy ủng hộ nghệ sĩ bạn yêu thích bằng cách nghe và mua nhạc trên các kênh chính thức.',
            )}
          </p>
        </div>

        <div className="relative flex shrink-0 flex-col-reverse gap-2 px-6 pt-5 pb-6 sm:flex-row sm:px-7 sm:pb-7">
          <Link
            to="/copyright"
            onClick={close}
            className="flex h-12 items-center justify-center rounded-full px-5 text-[15px] font-bold text-white/85 ring-1 ring-white/15 transition hover:bg-white/[0.06] hover:text-white"
          >
            {t('Bản quyền & gỡ bỏ')}
          </Link>
          <button
            ref={okRef}
            onClick={close}
            className="bg-brand flex h-12 shrink-0 items-center sm:flex-1 justify-center rounded-full px-5 text-[15px] font-bold text-on-accent shadow-glow transition hover:brightness-110"
          >
            {t('Tôi đã hiểu')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function Point({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3 rounded-2xl bg-white/[0.04] p-3.5 ring-1 ring-white/[0.06]">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">{icon}</span>
      <div className="min-w-0">
        <div className="text-[15px] font-bold">{title}</div>
        <p className="mt-0.5 text-[13px] leading-relaxed text-white/65">{children}</p>
      </div>
    </li>
  )
}
