import { ChevronLeft, ChevronRight, ScanLine, Search, X } from 'lucide-react'
import { openScanner } from './SpotifreeCode'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { useUi } from '../store/ui'
import { AccountButton } from './Account'
import { DisplaySettingsButton } from './DisplaySettings'
import { NotificationBell } from './NotificationBell'
import { t } from '../lib/i18n'
import { LanguageButton } from './LanguagePicker'

/** Bar floating over the top of the main panel: history buttons, search, profile. */
export function TopBar() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const scrolled = useUi((s) => s.scrolled)
  const headerColor = useUi((s) => s.headerColor)

  return (
    <div
      className={`topbar pointer-events-none absolute inset-x-0 top-0 z-20 flex h-16 items-center gap-2 px-4 [&_a]:pointer-events-auto [&_button]:pointer-events-auto [&_input]:pointer-events-auto [&_[role=dialog]]:pointer-events-auto [&_[role=menu]]:pointer-events-auto transition-[background-color,backdrop-filter] duration-300 md:rounded-t-[var(--radius-panel)] md:px-6 ${
        scrolled ? 'is-scrolled backdrop-blur-2xl' : ''
      }`}
      // The bar floats outside the scrolling page: the wheel over it still scrolls the page (not over its menus).
      onWheel={(e) => {
        if ((e.target as HTMLElement).closest('[role=dialog], [role=menu]')) return
        document.getElementById('main')?.scrollBy({ top: e.deltaY, left: e.deltaX })
      }}
      style={{
        background: scrolled ? `color-mix(in srgb, ${headerColor ?? '#14141c'} 30%, rgb(12 12 18 / 0.95))` : 'transparent',
      }}
    >
      <NavButton label={t('Quay lại')} onClick={() => navigate(-1)}>
        <ChevronLeft size={20} />
      </NavButton>
      <span className="hidden md:contents">
        <NavButton label={t('Tiến tới')} onClick={() => navigate(1)}>
          <ChevronRight size={20} />
        </NavButton>
      </span>
      <div className={`ml-2 min-w-0 flex-1 ${pathname === '/search' ? 'block' : 'hidden md:block'}`}>
        <SearchInput />
      </div>
      {/* Phones: on the search page the box takes the room (the flag and display settings are on the other pages). */}
      {pathname !== '/search' && <div className="flex-1 md:hidden" />}
      <NotificationBell />
      <span className={pathname === '/search' ? 'hidden md:contents' : 'contents'}>
        <LanguageButton />
        <DisplaySettingsButton />
      </span>
      <AccountButton />
    </div>
  )
}

function NavButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className="glass-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/40 text-white transition hover:bg-black/70"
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
    const tk = setTimeout(() => {
      const q = value.trim()
      navigate(q ? `/search?q=${encodeURIComponent(value)}` : '/search', { replace: onSearch })
    }, 200)
    return () => clearTimeout(tk)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  return (
    <div className="lens group relative w-full max-w-[440px] rounded-full" data-bezel="14">
      <Search
        size={18}
        className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-subdued transition group-focus-within:text-accent"
      />
      <input
        ref={ref}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={t('Tìm bài hát, nghệ sĩ, album…')}
        aria-label={t('Tìm kiếm')}
        className="glass-field h-11 w-full min-w-0 rounded-full bg-elevated pr-11 pl-11 lg:pr-28 text-[15px] text-white ring-1 ring-white/10 outline-none transition placeholder:text-subdued hover:ring-white/20 focus:ring-2 focus:ring-accent"
      />
      <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5">
        {value ? (
          <button aria-label={t('Xóa')} onClick={() => setValue('')} className="rounded-full p-1.5 text-subdued hover:text-white">
            <X size={18} />
          </button>
        ) : (
          <kbd className="pointer-events-none mr-1 hidden rounded-md bg-white/[0.08] px-1.5 py-0.5 font-sans text-[11px] text-subdued lg:block">
            Ctrl K
          </kbd>
        )}
        <button
          aria-label={t('Quét mã Spotifree')}
          title={t('Quét mã Spotifree')}
          onClick={openScanner}
          className="flex h-8 w-8 items-center justify-center rounded-full text-subdued transition hover:bg-white/10 hover:text-white"
        >
          <ScanLine size={18} />
        </button>
      </div>
    </div>
  )
}
