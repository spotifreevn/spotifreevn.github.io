import {
  Check,
  Copyright,
  ChevronDown,
  Eraser,
  ExternalLink,
  Flag,
  EyeOff,
  Heart,
  HeartHandshake,
  History,
  KeyRound,
  LifeBuoy,
  Loader2,
  LogOut,
  Mail,
  Megaphone,
  MessageCircleQuestion,
  Pencil,
  Radio,
  Settings,
  Sparkles,
  Trash2,
  UserRoundCog,
} from 'lucide-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { Avatar } from '../components/Account'
import { ContextCard, Shelf } from '../components/Card'
import { confirmDialog } from '../components/ConfirmDialog'
import { LIKED_CONTEXT, useResolveContext, type ResolvedContext } from '../components/contexts'
import { DisplayControls, PlaybackControls, ShortcutList, Toggle } from '../components/DisplaySettings'
import { LATEST_UPDATE, markUpdatesSeen, UPDATES } from '../data/updates'
import { MySocial } from './Social'
import { supabase } from '../lib/supabase'
import { authMessage, deleteMyAccount, displayName, signOut, useAuth } from '../store/auth'
import { useLibrary } from '../store/library'
import { useSettings } from '../store/settings'
import { toast, useHeaderColor } from '../store/ui'
import type { PlayContext } from '../types'
import { viError } from '../lib/errors'
import { locale, t } from '../lib/i18n'

const REPO = 'https://github.com/spotifreevn/spotifreevn.github.io'

/** Pages for one member only: guests are asked to sign in first. */
function useMember() {
  const { ready, user } = useAuth()
  const { pathname } = useLocation()
  const redirect = ready && !user ? <Navigate to="/login" state={{ from: pathname }} replace /> : null
  return { user, redirect }
}

/** Header of the account pages: soft colour wash, icon tile, title. */
function SimpleHeader({
  icon,
  kind,
  title,
  subtitle,
  color,
}: {
  icon: ReactNode
  kind: string
  title: string
  subtitle: string
  color: string
}) {
  useHeaderColor(color)
  return (
    <header
      className="lg-wash grain relative isolate overflow-hidden px-4 pt-20 pb-8 md:rounded-t-[var(--radius-panel)] md:px-7 md:pt-24"
      style={{
        background: `linear-gradient(180deg, color-mix(in srgb, ${color} 70%, var(--color-canvas)), transparent)`,
        ['--wash' as string]: color,
      }}
    >
      <div className="fade-up flex items-end gap-5">
        <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-3xl bg-black/25 text-white ring-1 ring-white/15 backdrop-blur md:h-24 md:w-24">
          {icon}
        </span>
        <div className="min-w-0">
          <span className="text-[11px] font-bold tracking-[0.16em] text-white/70 uppercase">{kind}</span>
          <h1 className="title-shadow mt-1 text-4xl leading-none font-black tracking-[-0.01em] md:text-6xl">{title}</h1>
          <p className="mt-2 text-sm text-white/75 md:text-base">{subtitle}</p>
        </div>
      </div>
    </header>
  )
}

function Card({ title, hint, icon, children }: { title: string; hint?: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-3xl bg-white/[0.035] p-5 ring-1 ring-white/[0.07] md:p-6">
      <div className="mb-4 flex items-start gap-3">
        {icon && <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] text-white/85">{icon}</span>}
        <div>
          <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
          {hint && <p className="mt-0.5 text-sm text-subdued">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  )
}

const inputCls =
  'h-11 w-full rounded-xl bg-black/30 px-4 text-[15px] text-white ring-1 ring-white/10 outline-none transition placeholder:text-white/30 hover:ring-white/20 focus:ring-2 focus:ring-accent'
const primaryBtn =
  'bg-brand inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 font-bold text-on-accent transition enabled:hover:brightness-110 disabled:opacity-50'
const ghostBtn =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-white/[0.08] px-5 font-bold transition hover:bg-white/[0.14]'

// ---------- Hồ sơ ----------

export function ProfilePage() {
  const { user, redirect } = useMember()
  const resolve = useResolveContext()
  const playlists = useLibrary((s) => s.playlists)
  const followed = useLibrary((s) => s.followedArtists)
  const saved = useLibrary((s) => s.savedAlbums)
  const recent = useLibrary((s) => s.recent)
  const liked = useLibrary((s) => s.liked.length)
  useHeaderColor('#13795b')
  if (redirect) return redirect
  const name = displayName(user)
  const items = (list: PlayContext[]) => list.map(resolve).filter((x): x is ResolvedContext => !!x)
  const playlistItems = items([LIKED_CONTEXT, ...playlists.map((p) => ({ type: 'playlist' as const, id: p.id, name: p.name }))])
  const artistItems = items(followed.map((id) => ({ type: 'artist' as const, id, name: '' })))
  const albumItems = items(saved.map((id) => ({ type: 'album' as const, id, name: '' })))
  const recentItems = items(recent)
  const joined = user?.created_at ? new Date(user.created_at).toLocaleDateString(locale(), { month: 'long', year: 'numeric' }) : ''

  return (
    <div>
      <header
        className="lg-wash grain relative isolate overflow-hidden md:rounded-t-[var(--radius-panel)]"
        style={{
          ['--wash' as string]: 'var(--color-accent)',
          background:
            'radial-gradient(80% 120% at 0% 0%, color-mix(in srgb, var(--color-accent) 55%, transparent), transparent 70%), radial-gradient(70% 120% at 100% 100%, color-mix(in srgb, var(--color-violet) 45%, transparent), transparent 70%), linear-gradient(180deg, #123c34, transparent)',
        }}
      >
        <div className="flex flex-col items-center gap-5 px-4 pt-20 pb-8 md:flex-row md:items-end md:gap-8 md:px-7 md:pt-24">
          <div className="fade-up h-40 w-40 shrink-0 rounded-full text-6xl shadow-[0_24px_60px_-12px_rgba(0,0,0,0.7)] ring-4 ring-white/10 md:h-52 md:w-52 [&>span]:text-6xl md:[&>span]:text-7xl">
            <Avatar name={name} large />
          </div>
          <div className="fade-up min-w-0 text-center md:text-left" style={{ animationDelay: '60ms' }}>
            <span className="inline-block rounded-full bg-black/25 px-3 py-1 text-[11px] font-bold tracking-[0.16em] uppercase backdrop-blur">
              {t('Hồ sơ')}
            </span>
            <h1 className="title-shadow my-3 line-clamp-2 text-5xl leading-[1.3] font-black tracking-[-0.01em] md:text-7xl">{name}</h1>
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-white/85 md:justify-start">
              <span>{t('{0} danh sách phát', playlists.length)}</span>
              <span className="text-white/40">•</span>
              <span>{t('{0} bài hát đã thích', liked)}</span>
              <span className="text-white/40">•</span>
              <span>{t('Đang theo dõi {0} nghệ sĩ', followed.length)}</span>
              {joined && (
                <>
                  <span className="text-white/40">•</span>
                  <span>Tham gia {joined}</span>
                </>
              )}
            </div>
          </div>
        </div>
      </header>
      <div className="flex flex-wrap gap-3 px-4 py-6 md:px-7">
        <Link to="/account" className={ghostBtn}>
          <Pencil size={16} /> {t('Chỉnh sửa hồ sơ')}
        </Link>
        <Link to="/recent" className={ghostBtn}>
          <History size={16} /> {t('Nghe gần đây')}
        </Link>
        <Link to="/wrapped" className={ghostBtn}>
          <Sparkles size={16} /> {t('Tổng kết năm')}
        </Link>
      </div>
      <MySocial />
      {recentItems.length > 0 && (
        <Shelf title={t('Nghe gần đây')} subtitle={t('Chỉ mình bạn thấy')} to="/recent">
          {recentItems.map((i) => (
            <ContextCard key={`${i.ctx.type}:${i.ctx.id}`} item={i} />
          ))}
        </Shelf>
      )}
      <Shelf title={t('Danh sách phát')} to="/library">
        {playlistItems.map((i) => (
          <ContextCard key={`${i.ctx.type}:${i.ctx.id}`} item={i} />
        ))}
      </Shelf>
      {artistItems.length > 0 ? (
        <Shelf title={t('Nghệ sĩ đang theo dõi')}>
          {artistItems.map((i) => (
            <ContextCard key={i.ctx.id} item={i} />
          ))}
        </Shelf>
      ) : (
        <Empty title={t('Chưa theo dõi nghệ sĩ nào')} to="/search" action={t('Khám phá nghệ sĩ')}>
          {t('Bấm "Theo dõi" trên trang nghệ sĩ để thấy họ ở đây.')}
        </Empty>
      )}
      {albumItems.length > 0 && (
        <Shelf title={t('Album đã lưu')}>
          {albumItems.map((i) => (
            <ContextCard key={i.ctx.id} item={i} />
          ))}
        </Shelf>
      )}
    </div>
  )
}

function Empty({ title, to, action, children }: { title: string; to: string; action: string; children: ReactNode }) {
  return (
    <div className="mx-4 mb-10 rounded-3xl bg-white/[0.035] p-6 ring-1 ring-white/[0.07] md:mx-7">
      <div className="text-lg font-extrabold">{title}</div>
      <p className="mt-1 text-sm text-subdued">{children}</p>
      <Link to={to} className={`${ghostBtn} mt-4 h-10`}>
        {action}
      </Link>
    </div>
  )
}

// ---------- Tài khoản ----------

export function AccountPage() {
  const { user, redirect } = useMember()
  const sync = useAuth((s) => s.sync)
  const [name, setName] = useState(() => displayName(user))
  const [savingName, setSavingName] = useState(false)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [savingPw, setSavingPw] = useState(false)
  const [pwError, setPwError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const isAdmin = useAuth((s) => s.isAdmin)
  const navigate = useNavigate()
  /** Signs in with email and password (a Google-only account has no Spotifree password). */
  const hasPassword = ((user?.app_metadata?.providers as string[] | undefined) ?? [user?.app_metadata?.provider]).includes('email')

  useEffect(() => setName(displayName(user)), [user])
  if (redirect) return redirect

  const removeAccount = async () => {
    const lib = useLibrary.getState()
    const ok = await confirmDialog({
      title: t('Xóa tài khoản của bạn?'),
      message: (
        <>
          {t('Tài khoản')} <b className="text-white">{user?.email}</b>{' '}
          {t('và thư viện của bạn sẽ bị xóa vĩnh viễn, trên mọi thiết bị. Không khôi phục được.')}
        </>
      ),
      details: [t('{0} bài đã thích', lib.liked.length), t('{0} danh sách phát', lib.playlists.length)],
      confirmLabel: t('Xóa vĩnh viễn'),
      cancelLabel: t('Giữ lại'),
    })
    if (!ok) return
    setDeleting(true)
    try {
      await deleteMyAccount()
      toast(t('Đã xóa tài khoản của bạn'))
      navigate('/', { replace: true })
    } catch (err) {
      toast(viError(err))
      setDeleting(false)
    }
  }

  const saveName = async (e: FormEvent) => {
    e.preventDefault()
    const clean = name.trim()
    if (!clean || clean === displayName(user)) return
    setSavingName(true)
    const { error } = await supabase!.auth.updateUser({ data: { display_name: clean } })
    setSavingName(false)
    toast(error ? authMessage(error.message) : t('Đã đổi tên hiển thị'))
  }

  const savePassword = async (e: FormEvent) => {
    e.preventDefault()
    setPwError('')
    if (password.length < 8) return setPwError(t('Mật khẩu cần ít nhất 8 ký tự.'))
    if (password !== again) return setPwError(t('Hai mật khẩu chưa khớp nhau.'))
    setSavingPw(true)
    const { error } = await supabase!.auth.updateUser({ password })
    setSavingPw(false)
    if (error)
      return setPwError(
        /different from the old/i.test(error.message) ? t('Mật khẩu mới phải khác mật khẩu cũ.') : authMessage(error.message),
      )
    setPassword('')
    setAgain('')
    toast(t('Đã đổi mật khẩu'))
  }

  return (
    <div>
      <SimpleHeader
        icon={<UserRoundCog size={40} />}
        kind={t('Cài đặt tài khoản')}
        title={t('Tài khoản')}
        subtitle={t('Tên hiển thị, đăng nhập và thư viện của bạn')}
        color="#1d6f8f"
      />
      <div className="grid max-w-5xl gap-4 px-4 py-6 md:px-7 lg:grid-cols-2">
        <Card title={t('Tên hiển thị')} hint={t('Hiện trên hồ sơ và trong Giai điệu chung.')} icon={<Pencil size={17} />}>
          <form onSubmit={saveName} className="flex gap-2">
            <input
              value={name}
              maxLength={40}
              required
              onChange={(e) => setName(e.target.value)}
              className={inputCls}
              aria-label={t('Tên hiển thị')}
            />
            <button disabled={savingName || !name.trim() || name.trim() === displayName(user)} className={primaryBtn}>
              {savingName ? <Loader2 size={17} className="animate-spin" /> : <Check size={17} />} {t('Lưu')}
            </button>
          </form>
        </Card>
        <Card title={t('Email đăng nhập')} hint={hasPassword ? undefined : t('Bạn đăng nhập bằng Google.')} icon={<Mail size={17} />}>
          <div className="rounded-xl bg-black/30 px-4 py-3 text-[15px] break-all ring-1 ring-white/10">{user?.email}</div>
          {user?.created_at && (
            <p className="mt-2 text-sm text-subdued">{t('Thành viên từ {0}', new Date(user.created_at).toLocaleDateString(locale()))}</p>
          )}
        </Card>
        {hasPassword && (
          <Card title={t('Đổi mật khẩu')} hint={t('Ít nhất 8 ký tự.')} icon={<KeyRound size={17} />}>
            <form onSubmit={savePassword} className="space-y-2.5">
              <input
                type="password"
                autoComplete="new-password"
                placeholder={t('Mật khẩu mới')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
              />
              <input
                type="password"
                autoComplete="new-password"
                placeholder={t('Nhập lại mật khẩu mới')}
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                className={inputCls}
              />
              {pwError && <p className="rounded-xl bg-red-500/15 px-3.5 py-2.5 text-sm text-red-200">{pwError}</p>}
              <button disabled={savingPw || !password} className={primaryBtn}>
                {savingPw && <Loader2 size={17} className="animate-spin" />} {t('Đổi mật khẩu')}
              </button>
            </form>
          </Card>
        )}
        <Card title={t('Thư viện và đăng nhập')} icon={<Heart size={17} />}>
          <p className="text-sm text-subdued">
            {sync === 'error'
              ? t('Chưa đồng bộ được thư viện. Kiểm tra kết nối mạng.')
              : t('Bài hát đã thích, danh sách phát, album và nghệ sĩ bạn theo dõi được lưu vào tài khoản, mở trên máy nào cũng thấy.')}
          </p>
          <button
            onClick={async () => {
              await signOut()
              toast(t('Đã đăng xuất'))
            }}
            className={`${ghostBtn} mt-4`}
          >
            <LogOut size={16} /> {t('Đăng xuất khỏi máy này')}
          </button>
        </Card>
        <Card title={t('Xóa tài khoản')} hint={t('Xóa vĩnh viễn tài khoản và thư viện của bạn.')} icon={<Trash2 size={17} />}>
          {isAdmin ? (
            <p className="text-sm text-subdued">
              {t('Tài khoản quản trị viên không tự xóa được. Một quản trị viên khác cần gỡ quyền trước.')}
            </p>
          ) : (
            <>
              <p className="text-sm text-subdued">
                {t('Bài đã thích, danh sách phát, album và nghệ sĩ đã lưu sẽ mất. Sau này bạn vẫn đăng ký lại được bằng email này.')}
              </p>
              <button
                onClick={() => void removeAccount()}
                disabled={deleting}
                className="mt-4 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-red-500/15 px-5 font-bold text-red-200 ring-1 ring-red-400/25 transition hover:bg-red-500/25 disabled:opacity-50"
              >
                {deleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} {t('Xóa tài khoản của tôi')}
              </button>
            </>
          )}
        </Card>
      </div>
    </div>
  )
}

// ---------- Gần đây ----------

export function RecentPage() {
  const { redirect } = useMember()
  const resolve = useResolveContext()
  const recent = useLibrary((s) => s.recent)
  const privateSession = useSettings((s) => s.privateSession)
  if (redirect) return redirect
  const items = recent.map(resolve).filter((x): x is ResolvedContext => !!x)

  const clear = async () => {
    const ok = await confirmDialog({
      title: t('Xóa lịch sử nghe?'),
      message: t('Danh sách "Gần đây" trên mọi thiết bị của bạn sẽ được làm trống. Bài hát và danh sách phát vẫn còn nguyên.'),
      confirmLabel: t('Xóa lịch sử'),
    })
    if (!ok) return
    useLibrary.setState({ recent: [] })
    toast(t('Đã xóa lịch sử nghe'))
  }

  return (
    <div>
      <SimpleHeader
        icon={<History size={40} />}
        kind={t('Lịch sử')}
        title={t('Gần đây')}
        subtitle={t('Album, nghệ sĩ và danh sách phát bạn vừa nghe')}
        color="#6b4bd6"
      />
      <div className="flex flex-wrap items-center gap-3 px-4 py-6 md:px-7">
        {items.length > 0 && (
          <button onClick={clear} className={ghostBtn}>
            <Eraser size={16} /> {t('Xóa lịch sử nghe')}
          </button>
        )}
        {privateSession && (
          <span className="inline-flex items-center gap-2 rounded-full bg-violet/20 px-4 py-2 text-sm font-semibold text-[#c9c1ff]">
            <EyeOff size={15} /> {t('Đang nghe riêng tư: bài mới sẽ không thêm vào đây')}
          </span>
        )}
      </div>
      {items.length ? (
        <Shelf title={t('Đã nghe gần đây')} wrap>
          {items.map((i) => (
            <ContextCard key={`${i.ctx.type}:${i.ctx.id}`} item={i} />
          ))}
        </Shelf>
      ) : (
        <Empty title={t('Chưa có gì ở đây')} to="/" action={t('Tìm nhạc để nghe')}>
          {t('Những album, nghệ sĩ và danh sách phát bạn nghe sẽ hiện ở đây.')}
        </Empty>
      )}
    </div>
  )
}

// ---------- Cài đặt ----------

export function SettingsPage() {
  const user = useAuth((s) => s.user)
  const { privateSession, set } = useSettings()
  return (
    <div>
      <SimpleHeader
        icon={<Settings size={40} />}
        kind="Spotifree"
        title={t('Cài đặt')}
        subtitle={t('Hiển thị, quyền riêng tư và phím tắt')}
        color="#3b4a6b"
      />
      <div className="grid max-w-5xl gap-4 px-4 py-6 md:px-7 lg:grid-cols-2">
        <Card title={t('Hiển thị')} hint={t('Áp dụng ngay, lưu trên máy này.')} icon={<Sparkles size={17} />}>
          <DisplayControls />
        </Card>
        <div className="space-y-4">
          <Card title={t('Phát nhạc')} icon={<Radio size={17} />}>
            <PlaybackControls />
          </Card>
          <Card title={t('Quyền riêng tư')} icon={<EyeOff size={17} />}>
            <Toggle
              label={t('Chế độ nghe riêng tư')}
              hint={t('Không lưu vào Gần đây và không tính bạn vào người nghe hằng tháng')}
              checked={privateSession}
              onChange={(v) => set({ privateSession: v })}
            />
            {user && (
              <Link to="/recent" className={`${ghostBtn} mt-3 h-10 text-sm`}>
                <History size={15} /> {t('Xem và xóa lịch sử nghe')}
              </Link>
            )}
          </Card>
          {user && (
            <Card title={t('Tài khoản')} icon={<UserRoundCog size={17} />}>
              <Link to="/account" className={`${ghostBtn} h-10 text-sm`}>
                {t('Đổi tên hiển thị, mật khẩu')}
              </Link>
            </Card>
          )}
        </div>
        <Card title={t('Phím tắt')} hint={t('Dùng trên máy tính.')} icon={<KeyRound size={17} />}>
          <ShortcutList />
        </Card>
        <Card title={t('Về Spotifree')} icon={<Heart size={17} />}>
          <p className="text-sm leading-relaxed text-subdued">
            {t('Spotifree là ứng dụng nghe nhạc')} <b className="text-white">{t('miễn phí, phi lợi nhuận')}</b>
            {t(': không quảng cáo bán hàng, không gói trả phí. Phiên bản {0}.', LATEST_UPDATE.version)}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/updates" className={`${ghostBtn} h-10 text-sm`}>
              <Megaphone size={15} /> {t('Tin cập nhật')}
            </Link>
            <Link to="/help" className={`${ghostBtn} h-10 text-sm`}>
              <LifeBuoy size={15} /> {t('Hỗ trợ')}
            </Link>
          </div>
        </Card>
      </div>
    </div>
  )
}

// ---------- Hỗ trợ ----------

const faq = (): [string, ReactNode][] => [
  [
    t('Spotifree có mất phí không?'),
    t('Không. Spotifree miễn phí hoàn toàn và là dự án phi lợi nhuận: không có gói trả phí, không bán dữ liệu của bạn.'),
  ],
  [
    t('Vì sao phải đăng nhập mới nghe được?'),
    t(
      'Tài khoản giúp lưu bài hát đã thích, danh sách phát và lịch sử nghe của bạn, mở trên máy nào cũng thấy. Đăng ký miễn phí, chỉ cần email.',
    ),
  ],
  [
    t('Chế độ nghe riêng tư là gì?'),
    t(
      'Khi bật, những gì bạn nghe không được thêm vào mục Gần đây và không tính bạn vào số người nghe hằng tháng của nghệ sĩ. Bật/tắt trong menu tài khoản.',
    ),
  ],
  [
    t('Nghe nhạc có sẵn trong máy được không?'),
    t(
      'Được. Vào "Nhạc trong máy" (hoặc "Thêm nhạc từ máy của bạn" ở thư viện) rồi chọn file nhạc. File chỉ phát trên máy bạn, không tải lên mạng.',
    ),
  ],
  [
    t('Giai điệu chung là gì?'),
    t('Một danh sách phát trộn gu nghe nhạc của bạn và bạn bè. Bấm "Tạo" → "Giai điệu chung" rồi gửi lời mời cho bạn bè.'),
  ],
  [
    t('Cài app Windows thì Windows báo "Windows protected your PC"?'),
    t(
      'App chưa được ký số nên Windows cảnh báo. Bấm "More info" rồi "Run anyway" để cài tiếp. Bộ cài tải từ trang chính thức của Spotifree trên GitHub.',
    ),
  ],
  [
    t('Quên mật khẩu thì sao?'),
    t(
      'Bấm "Quên mật khẩu?" ở trang Đăng nhập và nhập email tài khoản. Nếu còn đăng nhập, bạn đổi mật khẩu ở trang Tài khoản. Tài khoản Google thì không có mật khẩu: dùng nút Đăng nhập bằng Google.',
    ),
  ],
  [t('Làm sao xóa tài khoản?'), t('Vào Tài khoản → Xóa tài khoản. Tài khoản và thư viện của bạn bị xóa vĩnh viễn trên mọi thiết bị.')],
  [
    t('Bài hát vi phạm bản quyền?'),
    <>
      {t('Bản quyền thuộc về tác giả và đơn vị phát hành. Nếu bạn là chủ sở hữu và muốn gỡ một bài, xem cách gửi yêu cầu ở trang{0}', ' ')}
      <Link to="/copyright" className="font-semibold text-white underline">
        {t('Bản quyền & gỡ bỏ')}
      </Link>
      {t(', bài sẽ được gỡ sớm nhất có thể.')}
    </>,
  ],
]

// ---------- Bản quyền & gỡ bỏ ----------

export function CopyrightPage() {
  return (
    <div>
      <SimpleHeader
        icon={<Copyright size={40} />}
        kind={t('Bản quyền')}
        title={t('Bản quyền & gỡ bỏ')}
        subtitle={t('Spotifree tôn trọng quyền của tác giả và nghệ sĩ')}
        color="#b5562b"
      />
      <div className="grid max-w-5xl gap-4 px-4 py-6 md:px-7 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          <Card title={t('Dự án phi lợi nhuận')} icon={<HeartHandshake size={17} />}>
            <p className="text-sm leading-relaxed text-subdued">
              {t(
                'Spotifree là dự án nghe nhạc miễn phí, làm vì yêu âm nhạc Việt. Spotifree không thu phí người nghe, không có gói trả phí, không bán dữ liệu và không kiếm tiền từ bất kỳ bài hát nào.',
              )}
            </p>
          </Card>
          <Card title={t('Quyền sở hữu nội dung')} icon={<Copyright size={17} />}>
            <p className="text-sm leading-relaxed text-subdued">
              {t(
                'Mọi bài hát, bản thu, lời bài hát, ảnh bìa và tên nghệ sĩ trên Spotifree thuộc quyền sở hữu của tác giả, nghệ sĩ và đơn vị phát hành tương ứng. Spotifree không nhận quyền sở hữu với bất kỳ nội dung nào. Nhạc miễn phí từ Jamendo được phát theo giấy phép Creative Commons của từng bài.',
              )}
            </p>
          </Card>
          <Card
            title={t('Yêu cầu gỡ bỏ')}
            hint={t('Dành cho tác giả, nghệ sĩ, đơn vị phát hành hoặc người được ủy quyền.')}
            icon={<Flag size={17} />}
          >
            <ol className="space-y-3 text-sm leading-relaxed text-subdued">
              {[
                t('Gửi yêu cầu qua nút bên dưới (mở trang góp ý của Spotifree trên GitHub).'),
                t('Ghi tên bài hát, tên nghệ sĩ, hoặc dán đường dẫn của bài trên Spotifree.'),
                t('Cho biết bạn là chủ sở hữu hoặc người được ủy quyền, kèm thông tin giúp xác minh (ví dụ kênh phát hành chính thức).'),
              ].map((step, i) => (
                <li key={step} className="flex gap-3">
                  <span className="bg-brand flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-black text-on-accent">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-sm leading-relaxed text-subdued">
              {t('Bài hát sẽ được gỡ khỏi Spotifree')} <b className="text-white">{t('sớm nhất có thể')}</b>
              {t(', không cần thủ tục phức tạp.')}
            </p>
            <a
              href={`${REPO}/issues/new?title=${encodeURIComponent(t('Yêu cầu gỡ bỏ: '))}`}
              target="_blank"
              rel="noreferrer"
              className={`${primaryBtn} mt-5`}
            >
              {t('Gửi yêu cầu gỡ bỏ')} <ExternalLink size={16} />
            </a>
            <p className="mt-3 text-xs text-white/45">
              {t('Trang góp ý trên GitHub là công khai: đừng ghi số điện thoại, mật khẩu hay giấy tờ cá nhân.')}
            </p>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title={t('Không liên kết')} icon={<Heart size={17} />}>
            <p className="text-sm leading-relaxed text-subdued">
              {t(
                'Spotifree là dự án độc lập, không liên kết, không được tài trợ hay xác nhận bởi Spotify hoặc bất kỳ nền tảng âm nhạc nào. Hãy ủng hộ nghệ sĩ bằng cách nghe và mua nhạc trên các kênh chính thức của họ.',
              )}
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}

export function HelpPage() {
  return (
    <div>
      <SimpleHeader
        icon={<LifeBuoy size={40} />}
        kind={t('Hỗ trợ')}
        title={t('Chúng tôi giúp gì được?')}
        subtitle={t('Câu hỏi thường gặp và cách liên hệ')}
        color="#0f7a6a"
      />
      <div className="grid max-w-5xl gap-4 px-4 py-6 md:px-7 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title={t('Câu hỏi thường gặp')} icon={<MessageCircleQuestion size={17} />}>
          <div className="divide-y divide-white/[0.07]">
            {faq().map(([q, a]) => (
              <details key={q} className="group py-1">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl px-2 py-3 font-semibold hover:bg-white/[0.04] [&::-webkit-details-marker]:hidden">
                  {q}
                  <ChevronDown size={18} className="shrink-0 text-subdued transition group-open:rotate-180" />
                </summary>
                <p className="px-2 pb-3 text-sm leading-relaxed text-subdued">{a}</p>
              </details>
            ))}
          </div>
        </Card>
        <div className="space-y-4">
          <Card
            title={t('Góp ý & báo lỗi')}
            hint={t('Gặp lỗi, muốn có tính năng mới hay cần hỗ trợ tài khoản?')}
            icon={<Megaphone size={17} />}
          >
            <a href={`${REPO}/issues/new`} target="_blank" rel="noreferrer" className={primaryBtn}>
              {t('Gửi góp ý')} <ExternalLink size={16} />
            </a>
            <p className="mt-3 text-xs text-white/45">{t('Mở trang GitHub của Spotifree. Đừng ghi mật khẩu vào góp ý.')}</p>
          </Card>
          <Card title={t('Spotifree miễn phí mãi mãi')} icon={<Heart size={17} />}>
            <p className="text-sm leading-relaxed text-subdued">
              {t('Dự án phi lợi nhuận, làm vì yêu âm nhạc Việt. Không quảng cáo bán hàng, không gói trả phí.')}
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}

// ---------- Tin cập nhật ----------

export function UpdatesPage() {
  useEffect(markUpdatesSeen, [])
  return (
    <div>
      <SimpleHeader
        icon={<Megaphone size={40} />}
        kind="Spotifree"
        title={t('Tin cập nhật')}
        subtitle={t('Những điều mới trên Spotifree')}
        color="#a0521d"
      />
      <ol className="relative mx-4 max-w-3xl py-6 md:mx-7">
        <span className="absolute top-8 bottom-8 left-[11px] w-px bg-white/10" aria-hidden />
        {UPDATES.map((u, i) => (
          <li key={u.version} className="relative mb-4 pl-10">
            <span
              className={`absolute top-6 left-1 h-[15px] w-[15px] rounded-full ring-4 ring-canvas ${i === 0 ? 'bg-brand shadow-[0_0_14px_var(--color-accent)]' : 'bg-white/25'}`}
            />
            <article className="rounded-3xl bg-white/[0.035] p-5 ring-1 ring-white/[0.07]">
              <div className="flex flex-wrap items-center gap-2 text-xs text-subdued">
                <span className="rounded-full bg-white/10 px-2 py-0.5 font-bold text-white/85">{t('Phiên bản {0}', u.version)}</span>
                {new Date(u.date).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' })}
                {i === 0 && (
                  <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-black text-on-accent uppercase">
                    {t('Mới nhất')}
                  </span>
                )}
              </div>
              <h2 className="mt-2 text-xl font-extrabold tracking-tight">{u.title}</h2>
              <ul className="mt-2 space-y-1.5">
                {u.items.map((tk) => (
                  <li key={tk} className="flex gap-2 text-sm leading-relaxed text-white/80">
                    <Check size={16} className="mt-0.5 shrink-0 text-accent" /> {tk}
                  </li>
                ))}
              </ul>
            </article>
          </li>
        ))}
      </ol>
    </div>
  )
}
