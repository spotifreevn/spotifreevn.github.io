import { Download } from 'lucide-react'
import { Link } from 'react-router'
import { isElectron } from '../lib/platform'
import { useAuth } from '../store/auth'
import { toast } from '../store/ui'
import { t } from '../lib/i18n'

/** Links at the bottom of every page (computers only), like Spotify's footer. */
export function SiteFooter() {
  const signedIn = useAuth((s) => !!s.user)
  const columns: { title: string; links: { label: string; to: string; external?: boolean }[] }[] = [
    {
      title: 'Spotifree',
      links: [
        { label: t('Trang chủ'), to: '/' },
        { label: t('Khám phá'), to: '/search' },
        { label: t('Thư viện'), to: '/library' },
        { label: t('Bản quyền & gỡ bỏ'), to: '/copyright' },
      ],
    },
    {
      title: t('Của bạn'),
      links: [
        { label: t('Bài hát đã thích'), to: '/collection/tracks' },
        { label: t('Nhạc trong máy'), to: '/local' },
        { label: t('Danh sách chờ'), to: '/queue' },
      ],
    },
    ...(signedIn
      ? []
      : [
          {
            title: t('Tài khoản'),
            links: [
              { label: t('Đăng nhập'), to: '/login' },
              { label: t('Đăng ký miễn phí'), to: '/signup' },
            ],
          },
        ]),
  ]

  return (
    <footer className="mx-4 mt-6 hidden border-t border-white/10 pt-10 pb-12 md:mx-7 md:block">
      <div className="flex flex-wrap gap-x-16 gap-y-8">
        {columns.map((c) => (
          <div key={c.title} className="min-w-[140px]">
            <div className="mb-3 font-bold">{c.title}</div>
            <ul className="space-y-2.5">
              {c.links.map((l) => (
                <li key={l.label}>
                  <Link to={l.to} className="text-subdued transition hover:text-white hover:underline">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!isElectron && (
          <div className="ml-auto">
            <a
              href="https://github.com/spotifreevn/spotifreevn.github.io/releases/latest/download/Spotifree-Setup.exe"
              download="Spotifree-Setup.exe"
              onClick={() => toast(t('Đang tải bộ cài Spotifree cho Windows…'))}
              className="glass-soft flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition hover:bg-white/10"
            >
              <Download size={16} /> {t('Tải app cho Windows')}
            </a>
          </div>
        )}
      </div>
      <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-6 text-sm text-subdued">
        <span>
          {t('Dự án phi lợi nhuận • Bản quyền bài hát thuộc về tác giả và đơn vị phát hành •{0}', ' ')}
          <Link to="/copyright" className="underline hover:text-white">
            {t('Yêu cầu gỡ bỏ')}
          </Link>
        </span>
        <span>© {new Date().getFullYear()} Spotifree</span>
      </div>
    </footer>
  )
}
