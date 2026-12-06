import { EyeOff, Megaphone } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { markUpdatesSeen, UPDATES, updatesSeen } from '../data/updates'
import { timeAgo } from '../lib/format'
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
  const { user, isAdmin } = useAuth()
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
          className="dialog-in fixed top-16 right-3 z-50 flex max-h-[calc(100dvh/var(--zoom)-5rem)] w-[min(300px,calc(100vw-1.5rem))] scroll-area flex-col overflow-y-auto overscroll-contain rounded-2xl bg-popover p-1 shadow-[0_20px_50px_-10px_rgba(0,0,0,0.85)] ring-1 ring-white/[0.08] md:absolute md:top-12 md:right-0 md:max-h-[calc(100dvh/var(--zoom)-13rem)]"
        >
          <div className="shrink-0">
            <Row to="/account" label="Tài khoản" onClick={close} />
            <Row to="/user/me" label="Hồ sơ" onClick={close} />
            <Row to="/recent" label="Gần đây" onClick={close} />
            <Row to="/help" label="Hỗ trợ" onClick={close} />
            <button
              role="menuitemcheckbox"
              aria-checked={privateSession}
              onClick={togglePrivate}
              className="flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-left text-[15px] font-medium text-white/90 transition hover:bg-white/[0.08] hover:text-white"
            >
              <span className="flex-1">Chế độ nghe riêng tư</span>
              <Switch on={privateSession} />
            </button>
            <Row to="/settings" label="Cài đặt" onClick={close} />
            {isAdmin && <Row to="/admin" label="Spotifree Studio" accent onClick={close} />}
            <button
              role="menuitem"
              onClick={async () => {
                close()
                await signOut()
                toast('Đã đăng xuất')
              }}
              className="flex h-10 w-full items-center rounded-[10px] px-3 text-left text-[15px] font-medium text-white/90 transition hover:bg-white/[0.08] hover:text-white"
            >
              Đăng xuất
            </button>
          </div>

          <div className="mx-3 my-1 h-px shrink-0 bg-white/[0.08]" />

          <div className="flex min-h-0 flex-1 flex-col">
            <Link
              to="/updates"
              onClick={close}
              className="flex shrink-0 items-center gap-2 px-3 pt-2.5 pb-1.5 text-base font-bold hover:underline"
            >
              Tin cập nhật
              {fresh && <span className="h-2 w-2 rounded-full bg-accent" aria-label="Có tin mới" />}
              <span className="ml-auto text-xs font-semibold text-subdued">Xem tất cả</span>
            </Link>
            {/* Column + wrap + overflow-hidden: an update that doesn't fit whole wraps into a hidden second
                column, so the list never shows one cut in half. The empty first item lets even the newest one go. */}
            <ul className="flex min-h-0 flex-1 flex-col flex-wrap overflow-hidden pb-1">
              <li aria-hidden className="h-0 w-full" />
              {UPDATES.slice(0, 3).map((u, i) => (
                <li key={u.version} className="w-full">
                  <Link
                    to="/updates"
                    onClick={close}
                    className="flex items-start gap-3 rounded-[10px] p-2 transition hover:bg-white/[0.06]"
                  >
                    <span
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-lg ${
                        i === 0 ? 'bg-brand text-on-accent' : 'bg-white/[0.07] text-white/75'
                      }`}
                    >
                      <Megaphone size={20} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-[13px] leading-snug text-white/85">
                        <b className="font-bold text-white">{u.title}.</b> {u.items[0]}
                      </span>
                      <span className="mt-0.5 block text-xs text-white/40">{timeAgo(u.date)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}

function Row({ to, label, accent, onClick }: { to: string; label: string; accent?: boolean; onClick: () => void }) {
  return (
    <Link
      role="menuitem"
      to={to}
      onClick={onClick}
      className={`flex h-10 items-center rounded-[10px] px-3 text-[15px] font-medium transition hover:bg-white/[0.08] ${
        accent ? 'text-accent' : 'text-white/90 hover:text-white'
      }`}
    >
      {label}
    </Link>
  )
}

export function Switch({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? 'bg-violet' : 'bg-white/25'}`}>
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
    </span>
  )
}

export function Avatar({ name, large }: { name: string; large?: boolean }) {
  return (
    <span
      aria-hidden
      className={`bg-brand flex h-full w-full items-center justify-center rounded-full font-extrabold text-on-accent uppercase ${
        large ? 'text-xl' : 'text-sm'
      }`}
    >
      {[...name][0] ?? '?'}
    </span>
  )
}
