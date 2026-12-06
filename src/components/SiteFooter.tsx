import { Download } from 'lucide-react'
import { Link } from 'react-router'
import { isElectron } from '../lib/platform'
import { useAuth } from '../store/auth'
import { toast } from '../store/ui'

/** Links at the bottom of every page (computers only), like Spotify's footer. */
export function SiteFooter() {
  const signedIn = useAuth((s) => !!s.user)
  const columns: { title: string; links: { label: string; to: string; external?: boolean }[] }[] = [
    {
      title: 'Spotifree',
      links: [
        { label: 'Trang chủ', to: '/' },
        { label: 'Khám phá', to: '/search' },
        { label: 'Thư viện', to: '/library' },
        { label: 'Bản quyền & gỡ bỏ', to: '/copyright' },
      ],
    },
    {
      title: 'Của bạn',
      links: [
        { label: 'Bài hát đã thích', to: '/collection/tracks' },
        { label: 'Nhạc trong máy', to: '/local' },
        { label: 'Danh sách chờ', to: '/queue' },
      ],
    },
    ...(signedIn
      ? []
      : [
          {
            title: 'Tài khoản',
            links: [
              { label: 'Đăng nhập', to: '/login' },
              { label: 'Đăng ký miễn phí', to: '/signup' },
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
              onClick={() => toast('Đang tải bộ cài Spotifree cho Windows…')}
              className="glass-soft flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition hover:bg-white/10"
            >
              <Download size={16} /> Tải app cho Windows
            </a>
          </div>
        )}
      </div>
      <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-6 text-sm text-subdued">
        <span>
          Dự án phi lợi nhuận • Bản quyền bài hát thuộc về tác giả và đơn vị phát hành •{' '}
          <Link to="/copyright" className="underline hover:text-white">
            Yêu cầu gỡ bỏ
          </Link>
        </span>
        <span>© {new Date().getFullYear()} Spotifree</span>
      </div>
    </footer>
  )
}
