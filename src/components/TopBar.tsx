import { ChevronLeft, ChevronRight, Search, User, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { useUi } from '../store/ui'

/** Sticky bar at the top of the main panel: history buttons, search, profile. */
export function TopBar() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const scrolled = useUi((s) => s.scrolled)
  const headerColor = useUi((s) => s.headerColor)

  return (
    <div
      className={`sticky top-0 z-20 flex h-16 items-center gap-2 px-4 transition-[background-color,backdrop-filter] duration-300 md:rounded-t-[var(--radius-panel)] md:px-6 ${
        scrolled ? 'backdrop-blur-2xl' : ''
      }`}
      style={{
        background: scrolled ? `color-mix(in srgb, ${headerColor ?? '#14141c'} 30%, rgb(12 12 18 / 0.95))` : 'transparent',
      }}
    >
      <NavButton label="Quay lại" onClick={() => navigate(-1)}>
        <ChevronLeft size={20} />
      </NavButton>
      <span className="hidden md:contents">
        <NavButton label="Tiến tới" onClick={() => navigate(1)}>
          <ChevronRight size={20} />
        </NavButton>
      </span>
      <div className={`ml-2 min-w-0 flex-1 ${pathname === '/search' ? 'block' : 'hidden md:block'}`}>
        <SearchInput />
      </div>
      <div className="flex-1 md:hidden" />
      <button
        aria-label="Hồ sơ"
        title="Hồ sơ"
        className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/40 p-[3px] transition hover:scale-105 md:flex"
      >
        <span className="bg-brand flex h-full w-full items-center justify-center rounded-full text-[#04130d]">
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
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/35 text-white/90 backdrop-blur transition hover:bg-black/60 hover:text-white"
    >
      {children}
    </button>
  )
}

/**
 * Search box available on every page. Typing opens the search page with the
 * query; "/" or Ctrl+K focuses it from anywhere.
 */
function SearchInput() {
  const [params] = useSearchParams()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const onSearch = pathname === '/search'
  const [value, setValue] = useState(onSearch ? (params.get('q') ?? '') : '')
  const ref = useRef<HTMLInputElement>(null)

  // Leaving the search page clears the box; arriving focuses it.
  useEffect(() => {
    if (onSearch) ref.current?.focus()
    else setValue('')
  }, [onSearch])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, [contenteditable]')
      if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault()
        ref.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!onSearch && !value.trim()) return
    const t = setTimeout(() => {
      const q = value.trim()
      navigate(q ? `/search?q=${encodeURIComponent(value)}` : '/search', { replace: onSearch })
    }, 200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  return (
    <div className="group relative w-full max-w-[440px]">
      <Search
        size={18}
        className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-subdued transition group-focus-within:text-accent"
      />
      <input
        ref={ref}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Tìm bài hát, nghệ sĩ, album…"
        className="h-11 w-full rounded-full bg-white/[0.07] pr-16 pl-11 text-sm text-white ring-1 ring-white/[0.06] outline-none transition placeholder:text-subdued hover:bg-white/[0.1] focus:bg-white/[0.1] focus:ring-2 focus:ring-accent/60"
      />
      {value ? (
        <button
          aria-label="Xóa"
          onClick={() => setValue('')}
          className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-subdued hover:text-white"
        >
          <X size={18} />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute top-1/2 right-4 hidden -translate-y-1/2 rounded-md bg-white/[0.08] px-1.5 py-0.5 font-sans text-[11px] text-subdued lg:block">
          Ctrl K
        </kbd>
      )}
    </div>
  )
}
