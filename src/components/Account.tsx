import {
  Check,
  ChevronRight,
  CloudOff,
  EyeOff,
  Heart,
  History,
  LifeBuoy,
  Loader2,
  LogOut,
  Megaphone,
  Settings,
  ShieldCheck,
  UserRound,
  UserRoundCog,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { markUpdatesSeen, UPDATES, updatesSeen } from '../data/updates'
import { supabase } from '../lib/supabase'
import { displayName, signOut, useAuth } from '../store/auth'
import { useSettings } from '../store/settings'
import { toast } from '../store/ui'

/** Top bar: "Đăng ký" / "Đăng nhập" for guests, the member's avatar and menu once signed in. */
export function AccountButton() {
  const { ready, user } = useAuth()
  const { pathname } = useLocation()

  if (!supabase) return null
  if (!ready) return <div className="h-10 w-10 shrink-0" aria-hidden />
  if (!user)
    return (
      <div className="flex shrink-0 items-center gap-1 md:gap-2">
        <Link
          to="/signup"
          state={{ from: pathname }}
          className="hidden rounded-full px-3 py-2 font-bold text-subdued transition hover:scale-[1.03] hover:text-white sm:block"
        >
          Đăng ký
        </Link>
        <Link
          to="/login"
          state={{ from: pathname }}
          className="flex h-10 items-center rounded-full bg-white px-5 font-bold text-black transition hover:scale-[1.03] hover:bg-white/90 md:h-11 md:px-7"
        >
          Đăng nhập
        </Link>
      </div>
    )
  return <AccountMenu />
}

function AccountMenu() {
  const { user, isAdmin, sync } = useAuth()
  const privateSession = useSettings((s) => s.privateSession)
  const setSettings = useSettings((s) => s.set)
  const [open, setOpen] = useState(false)
  const [fresh, setFresh] = useState(() => !updatesSeen())
  const ref = useRef<HTMLDivElement>(null)
  const name = displayName(user)
  const close = () => setOpen(false)
  const { pathname } = useLocation()
  // Another page opened (link, back button…): the menu closes.
  useEffect(() => setOpen(false), [pathname])

  useEffect(() => {
    if (!open) {
      // The news was shown while the menu was open: no more "Mới" after closing it.
      if (fresh && updatesSeen()) setFresh(false)
      return
    }
    markUpdatesSeen()
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, fresh])

  const togglePrivate = () => {
    const on = !privateSession
    setSettings({ privateSession: on })
    toast(on ? 'Đã bật nghe riêng tư: bài bạn nghe sẽ không lưu vào lịch sử' : 'Đã tắt chế độ nghe riêng tư')
  }

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        aria-label={`Tài khoản: ${name}${privateSession ? ' (đang nghe riêng tư)' : ''}`}
        title={name}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen(!open)}
        className={`relative flex h-10 w-10 items-center justify-center rounded-full p-1 transition hover:scale-105 ${
          open ? 'bg-white/20' : privateSession ? 'bg-violet/40' : 'bg-black/40 hover:bg-black/60'
        } ${privateSession ? 'ring-2 ring-violet' : ''}`}
      >
        <Avatar name={name} />
        {privateSession ? (
          <span className="absolute -right-1 -bottom-1 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-violet text-white ring-2 ring-canvas">
            <EyeOff size={10} strokeWidth={3} />
          </span>
        ) : (
          fresh && <span className="absolute top-0 right-0 h-2.5 w-2.5 rounded-full bg-accent ring-2 ring-canvas" aria-hidden />
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Tài khoản"
          className="dialog-in fixed inset-x-3 top-16 z-50 flex max-h-[calc(100dvh-5rem)] flex-col overflow-hidden rounded-[22px] md:max-h-[calc(100dvh-13rem)] bg-[#1c1c22]/95 shadow-[0_30px_80px_-12px_rgba(0,0,0,0.9)] ring-1 ring-white/[0.09] backdrop-blur-2xl md:absolute md:inset-x-auto md:top-12 md:right-0 md:w-[330px]"
        >
          {/* Who's signed in: small and quiet, the list is what matters */}
          <Link
            to="/user/me"
            role="menuitem"
            onClick={close}
            className="group mx-1.5 mt-1.5 flex items-center gap-3 rounded-2xl p-2.5 transition hover:bg-white/[0.07]"
          >
            <span className="h-11 w-11 shrink-0">
              <Avatar name={name} large />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate font-bold">{name}</span>
                {sync === 'error' ? (
                  <CloudOff size={13} className="shrink-0 text-red-300" aria-label="Chưa đồng bộ được thư viện" />
                ) : sync === 'syncing' ? (
                  <Loader2 size={13} className="shrink-0 animate-spin text-subdued" aria-label="Đang đồng bộ" />
                ) : (
                  <Check size={13} strokeWidth={3} className="shrink-0 text-accent" aria-label="Thư viện đã đồng bộ" />
                )}
              </span>
              <span className="block truncate text-[13px] text-subdued">{user?.email}</span>
            </span>
            <span className="shrink-0 rounded-full bg-white/[0.08] px-2.5 py-1 text-xs font-bold text-white/80 transition group-hover:bg-white group-hover:text-black">
              Xem hồ sơ
            </span>
          </Link>

          <div className="mx-4 my-1.5 h-px bg-white/[0.08]" />

          <div className="px-1.5">
            <Row to="/account" label="Tài khoản" icon={<UserRoundCog size={18} />} onClick={close} />
            <Row to="/user/me" label="Hồ sơ" icon={<UserRound size={18} />} onClick={close} />
            <Row to="/recent" label="Gần đây" icon={<History size={18} />} onClick={close} />
            <Row to="/help" label="Hỗ trợ" icon={<LifeBuoy size={18} />} onClick={close} />
            <button
              role="menuitemcheckbox"
              aria-checked={privateSession}
              onClick={togglePrivate}
              className="flex h-11 w-full items-center gap-3.5 rounded-xl px-3 text-left text-[15px] font-semibold transition hover:bg-white/[0.07]"
            >
              <EyeOff size={18} className={privateSession ? 'text-[#b9adff]' : 'text-white/55'} />
              <span className="flex-1">Chế độ nghe riêng tư</span>
              <Switch on={privateSession} />
            </button>
            <Row to="/settings" label="Cài đặt" icon={<Settings size={18} />} onClick={close} />
            {isAdmin && (
              <Row
                to="/admin"
                label="Spotifree Studio"
                icon={<ShieldCheck size={18} className="text-accent" />}
                badge={<span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-bold text-accent">Quản trị</span>}
                onClick={close}
              />
            )}
            <button
              role="menuitem"
              onClick={async () => {
                close()
                await signOut()
                toast('Đã đăng xuất')
              }}
              className="group flex h-11 w-full items-center gap-3.5 rounded-xl px-3 text-left text-[15px] font-semibold transition hover:bg-red-500/10 hover:text-red-200"
            >
              <LogOut size={18} className="text-white/55 group-hover:text-red-200" />
              Đăng xuất
            </button>
          </div>

          <div className="mx-4 mt-1.5 h-px bg-white/[0.08]" />

          {/* Tin cập nhật */}
          <div className="flex min-h-0 flex-col">
            <div className="flex items-center justify-between px-5 pt-4 pb-2">
              <span className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
                Tin cập nhật
                {fresh && <span className="rounded-full bg-accent px-1.5 py-px text-[10px] font-black text-[#04130d] uppercase">Mới</span>}
              </span>
              <Link to="/updates" onClick={close} className="text-[13px] font-bold text-subdued hover:text-white hover:underline">
                Xem tất cả
              </Link>
            </div>
            <ul className="scroll-area max-h-[236px] min-h-[120px] space-y-0.5 overflow-y-auto px-1.5 pb-1.5">
              {UPDATES.map((u, i) => (
                <li key={u.version}>
                  <Link to="/updates" onClick={close} className="flex gap-3.5 rounded-xl p-2.5 transition hover:bg-white/[0.06]">
                    <span
                      className={`relative flex h-14 w-14 shrink-0 items-center justify-center rounded-xl ${
                        i === 0 ? 'bg-brand text-[#04130d]' : 'bg-white/[0.07] text-white/80'
                      }`}
                    >
                      <Megaphone size={24} />
                      {i === 0 && fresh && (
                        <span className="absolute -top-1 -right-1 h-3 w-3 rounded-full bg-accent ring-2 ring-[#1c1c22]" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-snug font-bold">{u.title}</span>
                      <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-subdued">{u.items.join(' ')}</span>
                      <span className="mt-1 block text-xs text-white/40">{ago(u.date)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <p className="border-t border-white/[0.06] px-4 py-2.5 text-center text-[11px] text-white/40">
            <Heart size={10} className="mr-1 inline-block align-[-1px] text-accent" fill="currentColor" />
            Spotifree miễn phí mãi mãi • Dự án phi lợi nhuận
          </p>
        </div>
      )}
    </div>
  )
}

/** "Hôm nay", "Hôm qua", "3 ngày trước", "2 tháng trước". */
function ago(date: string) {
  const days = Math.floor((Date.now() - Date.parse(date)) / 864e5)
  if (days <= 0) return 'Hôm nay'
  const rtf = new Intl.RelativeTimeFormat('vi', { numeric: 'auto' })
  if (days < 30) return rtf.format(-days, 'day')
  if (days < 365) return rtf.format(-Math.floor(days / 30), 'month')
  return rtf.format(-Math.floor(days / 365), 'year')
}

function Row({ to, label, icon, badge, onClick }: { to: string; label: string; icon: ReactNode; badge?: ReactNode; onClick: () => void }) {
  return (
    <Link
      role="menuitem"
      to={to}
      onClick={onClick}
      className="group flex h-11 items-center gap-3.5 rounded-xl px-3 text-[15px] font-semibold transition hover:bg-white/[0.07]"
    >
      <span className="text-white/55 transition group-hover:text-white">{icon}</span>
      <span className="flex-1">{label}</span>
      {badge}
      <ChevronRight size={16} className="text-white/0 transition group-hover:translate-x-0.5 group-hover:text-white/50" />
    </Link>
  )
}

export function Switch({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${on ? 'bg-violet' : 'bg-white/20'}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
    </span>
  )
}

export function Avatar({ name, large }: { name: string; large?: boolean }) {
  return (
    <span
      aria-hidden
      className={`bg-brand flex h-full w-full items-center justify-center rounded-full font-extrabold text-[#04130d] uppercase ${
        large ? 'text-xl' : 'text-sm'
      }`}
    >
      {[...name][0] ?? '?'}
    </span>
  )
}
