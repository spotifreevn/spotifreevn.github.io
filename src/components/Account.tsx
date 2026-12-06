import {
  Check,
  ChevronRight,
  CloudOff,
  EyeOff,
  Heart,
  History,
  LifeBuoy,
  ListMusic,
  Loader2,
  LogOut,
  Megaphone,
  Mic2,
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
import { useLibrary } from '../store/library'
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
  const liked = useLibrary((s) => s.liked.length)
  const playlists = useLibrary((s) => s.playlists.length)
  const artists = useLibrary((s) => s.followedArtists.length)
  const [open, setOpen] = useState(false)
  const [fresh, setFresh] = useState(() => !updatesSeen())
  const ref = useRef<HTMLDivElement>(null)
  const name = displayName(user)
  const close = () => setOpen(false)
  const { pathname } = useLocation()
  // Another page opened (link, back button…): the menu closes.
  useEffect(() => setOpen(false), [pathname])
  const seen = () => {
    markUpdatesSeen()
    setFresh(false)
    close()
  }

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
          privateSession ? 'bg-violet/40 ring-2 ring-violet' : 'bg-black/40 hover:bg-black/60'
        }`}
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
          className="dialog-in scroll-area fixed inset-x-3 top-16 z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-[26px] bg-elevated/95 p-2 shadow-[0_30px_80px_-12px_rgba(0,0,0,0.9)] ring-1 ring-white/10 backdrop-blur-2xl md:absolute md:inset-x-auto md:top-12 md:right-0 md:w-[348px]"
        >
          {/* Who's signed in */}
          <Link
            to="/user/me"
            onClick={close}
            role="menuitem"
            className="group relative block overflow-hidden rounded-[20px] p-4"
            style={{
              background:
                'radial-gradient(120% 140% at 0% 0%, color-mix(in srgb, var(--color-accent) 28%, transparent), transparent 60%), radial-gradient(100% 120% at 100% 100%, color-mix(in srgb, var(--color-violet) 26%, transparent), transparent 60%), rgb(255 255 255 / 0.04)',
            }}
          >
            <div className="flex items-center gap-3.5">
              <div className="h-14 w-14 shrink-0 rounded-full shadow-[0_8px_24px_-6px_rgba(46,230,168,0.5)]">
                <Avatar name={name} large />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-lg leading-tight font-extrabold">{name}</div>
                <div className="truncate text-sm text-white/65">{user?.email}</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <SyncPill sync={sync} />
                  {privateSession && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-violet/25 px-2 py-0.5 text-[11px] font-bold text-[#c9c1ff]">
                      <EyeOff size={11} /> Riêng tư
                    </span>
                  )}
                </div>
              </div>
              <ChevronRight size={18} className="shrink-0 text-white/40 transition group-hover:translate-x-0.5 group-hover:text-white" />
            </div>
            <div className="mt-4 grid grid-cols-3 gap-1.5">
              <Stat icon={<Heart size={14} />} value={liked} label="Đã thích" />
              <Stat icon={<ListMusic size={14} />} value={playlists} label="Danh sách" />
              <Stat icon={<Mic2 size={14} />} value={artists} label="Nghệ sĩ" />
            </div>
          </Link>

          <div className="mt-1.5 space-y-0.5">
            <Item to="/user/me" icon={<UserRound size={18} />} label="Hồ sơ" hint="Trang cá nhân của bạn" onClick={close} />
            <Item to="/account" icon={<UserRoundCog size={18} />} label="Tài khoản" hint="Tên hiển thị, mật khẩu" onClick={close} />
            <Item to="/recent" icon={<History size={18} />} label="Gần đây" hint="Những gì bạn vừa nghe" onClick={close} />
            <button
              role="menuitemcheckbox"
              aria-checked={privateSession}
              onClick={togglePrivate}
              className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition hover:bg-white/[0.07]"
            >
              <IconTile tone={privateSession ? 'violet' : undefined}>
                <EyeOff size={18} />
              </IconTile>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">Chế độ nghe riêng tư</span>
                <span className="block text-xs text-subdued">
                  {privateSession ? 'Đang bật • không lưu lịch sử' : 'Nghe mà không lưu lịch sử'}
                </span>
              </span>
              <Switch on={privateSession} />
            </button>
            <Item to="/settings" icon={<Settings size={18} />} label="Cài đặt" hint="Hiển thị, quyền riêng tư, phím tắt" onClick={close} />
            <Item to="/help" icon={<LifeBuoy size={18} />} label="Hỗ trợ" hint="Câu hỏi thường gặp, góp ý" onClick={close} />
            {isAdmin && (
              <Item
                to="/admin"
                icon={<ShieldCheck size={18} />}
                tone="accent"
                label="Spotifree Studio"
                hint="Quản lý bài hát, album, nghệ sĩ"
                onClick={close}
              />
            )}
          </div>

          {/* What's new */}
          <div className="mx-1 mt-2 rounded-[20px] bg-black/25 p-3 ring-1 ring-white/[0.06]">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="flex items-center gap-2 text-sm font-extrabold">
                <Megaphone size={15} className="text-accent" /> Tin cập nhật
                {fresh && <span className="rounded-full bg-accent px-1.5 py-px text-[10px] font-black text-[#04130d] uppercase">Mới</span>}
              </span>
              <Link to="/updates" onClick={seen} className="text-xs font-bold text-subdued hover:text-white hover:underline">
                Xem tất cả
              </Link>
            </div>
            <ul className="space-y-0.5">
              {UPDATES.slice(0, 2).map((u, i) => (
                <li key={u.version}>
                  <Link to="/updates" onClick={seen} className="flex gap-3 rounded-xl p-2 transition hover:bg-white/[0.06]">
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i === 0 && fresh ? 'bg-accent shadow-[0_0_10px_var(--color-accent)]' : 'bg-white/20'}`}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{u.title}</span>
                      <span className="line-clamp-2 text-xs leading-snug text-subdued">{u.items[0]}</span>
                      <span className="mt-0.5 block text-[11px] text-white/40">
                        Phiên bản {u.version} • {new Date(u.date).toLocaleDateString('vi-VN')}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <button
            role="menuitem"
            onClick={async () => {
              close()
              await signOut()
              toast('Đã đăng xuất')
            }}
            className="mt-1.5 flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left font-semibold transition hover:bg-red-500/10 hover:text-red-200"
          >
            <IconTile>
              <LogOut size={18} />
            </IconTile>
            Đăng xuất
          </button>

          <p className="px-3 pt-2 pb-1.5 text-center text-[11px] text-white/40">
            <Heart size={10} className="mr-1 inline-block align-[-1px] text-accent" fill="currentColor" />
            Spotifree miễn phí mãi mãi • Dự án phi lợi nhuận
          </p>
        </div>
      )}
    </div>
  )
}

function Item({
  to,
  icon,
  label,
  hint,
  tone,
  onClick,
}: {
  to: string
  icon: ReactNode
  label: string
  hint: string
  tone?: 'accent'
  onClick: () => void
}) {
  return (
    <Link
      role="menuitem"
      to={to}
      onClick={onClick}
      className="group flex items-center gap-3 rounded-2xl px-2.5 py-2 transition hover:bg-white/[0.07]"
    >
      <IconTile tone={tone}>{icon}</IconTile>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{label}</span>
        <span className="block truncate text-xs text-subdued">{hint}</span>
      </span>
      <ChevronRight size={16} className="shrink-0 text-white/25 transition group-hover:translate-x-0.5 group-hover:text-white/70" />
    </Link>
  )
}

export function IconTile({ tone, children }: { tone?: 'accent' | 'violet'; children: ReactNode }) {
  const color =
    tone === 'accent' ? 'bg-accent/15 text-accent' : tone === 'violet' ? 'bg-violet/25 text-[#c9c1ff]' : 'bg-white/[0.07] text-white/80'
  return <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${color}`}>{children}</span>
}

export function Switch({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${on ? 'bg-violet' : 'bg-white/20'}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
    </span>
  )
}

function Stat({ icon, value, label }: { icon: ReactNode; value: number; label: string }) {
  return (
    <span className="rounded-xl bg-black/25 px-2 py-2 text-center">
      <span className="flex items-center justify-center gap-1 text-white/55">{icon}</span>
      <span className="mt-0.5 block text-base leading-tight font-extrabold tabular-nums">{value.toLocaleString('vi-VN')}</span>
      <span className="block text-[11px] text-white/55">{label}</span>
    </span>
  )
}

function SyncPill({ sync }: { sync: string }) {
  if (sync === 'error')
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-500/20 px-2 py-0.5 text-[11px] font-bold text-red-200">
        <CloudOff size={11} /> Chưa đồng bộ
      </span>
    )
  if (sync === 'syncing')
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white/75">
        <Loader2 size={11} className="animate-spin" /> Đang đồng bộ
      </span>
    )
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-bold text-accent">
      <Check size={11} strokeWidth={3} /> Đã đồng bộ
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
