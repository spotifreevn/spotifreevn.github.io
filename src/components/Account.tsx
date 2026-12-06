import { Check, CloudOff, Loader2, LogOut, ShieldCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { supabase } from '../lib/supabase'
import { displayName, signOut, useAuth } from '../store/auth'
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
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const name = displayName(user)

  useEffect(() => {
    if (!open) return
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
  }, [open])

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        aria-label={`Tài khoản: ${name}`}
        title={name}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen(!open)}
        className="flex h-10 w-10 items-center justify-center rounded-full bg-black/40 p-1 transition hover:scale-105 hover:bg-black/60"
      >
        <Avatar name={name} />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Tài khoản"
          className="fixed inset-x-3 top-16 z-50 overflow-hidden rounded-3xl bg-elevated p-2 shadow-[0_24px_60px_-10px_rgba(0,0,0,0.8)] ring-1 ring-white/10 md:absolute md:inset-x-auto md:top-12 md:right-0 md:w-[300px]"
        >
          <div className="flex items-center gap-3 px-3 pt-3 pb-4">
            <div className="h-12 w-12 shrink-0">
              <Avatar name={name} large />
            </div>
            <div className="min-w-0">
              <div className="truncate text-[17px] font-extrabold">{name}</div>
              <div className="truncate text-sm text-subdued">{user?.email}</div>
            </div>
          </div>
          <div className="mx-3 mb-2 flex items-center gap-2 rounded-xl bg-black/25 px-3 py-2.5 text-sm text-subdued">
            {sync === 'error' ? (
              <>
                <CloudOff size={16} className="shrink-0 text-red-300" /> Chưa đồng bộ được thư viện. Kiểm tra mạng.
              </>
            ) : sync === 'syncing' ? (
              <>
                <Loader2 size={16} className="shrink-0 animate-spin" /> Đang đồng bộ thư viện…
              </>
            ) : (
              <>
                <Check size={16} className="shrink-0 text-accent" /> Thư viện đã lưu vào tài khoản
              </>
            )}
          </div>
          <div className="h-px bg-white/10" />
          {isAdmin && (
            <Link
              role="menuitem"
              to="/admin"
              onClick={() => setOpen(false)}
              className="mt-1 flex items-center gap-3 rounded-xl px-3 py-3 font-semibold hover:bg-white/10"
            >
              <ShieldCheck size={18} className="text-accent" /> Spotifree Studio
              <span className="ml-auto rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-bold text-accent">Quản trị</span>
            </Link>
          )}
          <button
            role="menuitem"
            onClick={async () => {
              setOpen(false)
              await signOut()
              toast('Đã đăng xuất')
            }}
            className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left font-semibold hover:bg-white/10"
          >
            <LogOut size={18} className="text-subdued" /> Đăng xuất
          </button>
        </div>
      )}
    </div>
  )
}

function Avatar({ name, large }: { name: string; large?: boolean }) {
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
