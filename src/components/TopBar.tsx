import { ChevronLeft, ChevronRight, Search, User, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { useUi } from '../store/ui'
import { SpotifyConnectButton } from './Spotify'

export function TopBar() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const scrolled = useUi((s) => s.scrolled)
  const headerColor = useUi((s) => s.headerColor)

  return (
    <div
      className="sticky top-0 z-20 flex h-16 items-center gap-2 px-4 transition-colors duration-300 md:rounded-t-xl md:px-6"
      style={{ background: scrolled ? `color-mix(in srgb, ${headerColor ?? '#121212'} 70%, #121212)` : 'transparent' }}
    >
      <NavButton label="Quay lại" onClick={() => navigate(-1)}>
        <ChevronLeft size={22} />
      </NavButton>
      <span className="hidden md:contents">
        <NavButton label="Tiến tới" onClick={() => navigate(1)}>
          <ChevronRight size={22} />
        </NavButton>
      </span>
      {pathname === '/search' && <SearchInput />}
      <div className="flex-1" />
      <SpotifyConnectButton />
      <button
        aria-label="Hồ sơ"
        className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/60 p-1 transition hover:scale-105 md:flex"
      >
        <span className="flex h-full w-full items-center justify-center rounded-full bg-accent text-black">
          <User size={16} />
        </span>
      </button>
    </div>
  )
}

function NavButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
    >
      {children}
    </button>
  )
}

function SearchInput() {
  const [params, setParams] = useSearchParams()
  const [value, setValue] = useState(params.get('q') ?? '')
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => ref.current?.focus(), [])
  useEffect(() => {
    const t = setTimeout(() => setParams(value.trim() ? { q: value } : {}, { replace: true }), 200)
    return () => clearTimeout(t)
  }, [value, setParams])

  return (
    <div className="relative ml-2 w-full max-w-[364px]">
      <Search size={20} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-subdued" />
      <input
        ref={ref}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Bạn muốn nghe gì?"
        className="h-12 w-full rounded-full bg-[#242424] pr-10 pl-11 text-sm text-white outline-none placeholder:text-subdued hover:bg-[#2a2a2a] focus:ring-2 focus:ring-white"
      />
      {value && (
        <button
          aria-label="Xóa"
          onClick={() => setValue('')}
          className="absolute top-1/2 right-3 -translate-y-1/2 text-subdued hover:text-white"
        >
          <X size={20} />
        </button>
      )}
    </div>
  )
}
