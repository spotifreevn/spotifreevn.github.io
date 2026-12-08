import {
  AlertCircle,
  CalendarDays,
  Check,
  Eye,
  Headphones,
  KeyRound,
  Loader2,
  MousePointerClick,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { confirmDialog } from '../components/ConfirmDialog'
import { supabase, type DbArtist, type DbSong } from '../lib/supabase'
import { useAuth } from '../store/auth'
import { toast } from '../store/ui'
import { viError } from '../lib/errors'

/**
 * Studio → Thống kê: accounts, visits, page views and plays (supabase/stats.sql). Admins only: the
 * database functions refuse anyone else, whatever this page does.
 */

interface Day {
  day: string
  visitors: number
  members: number
  sessions: number
  views: number
  plays: number
  signups: number
}
interface Stats {
  today: string
  tracking_since: string | null
  accounts: number
  accounts_google: number
  accounts_new_7d: number
  members_active_30d: number
  plays_total: number
  plays_today: number
  visitors_today: number
  sessions_today: number
  views_today: number
  visitors_30d: number
  sessions_30d: number
  views_30d: number
  daily: Day[]
}
interface PasswordRequest {
  id: number
  email: string
  created_at: string
  user_id: string | null
  providers: string[]
}
interface Account {
  id: string
  email: string | null
  name: string | null
  providers: string[]
  created_at: string
  last_sign_in_at: string | null
  last_seen_at: string | null
  liked: number
  playlists: number
  is_admin: boolean
  total: number
}

type Metric = 'visitors' | 'sessions' | 'views' | 'plays' | 'signups'
const METRICS: { key: Metric; label: string; unit: string }[] = [
  { key: 'visitors', label: 'Người vào', unit: 'người vào' },
  { key: 'sessions', label: 'Lượt truy cập', unit: 'lượt truy cập' },
  { key: 'views', label: 'Lượt xem trang', unit: 'lượt xem trang' },
  { key: 'plays', label: 'Lượt nghe', unit: 'lượt nghe' },
  { key: 'signups', label: 'Tài khoản mới', unit: 'tài khoản mới' },
]
const RANGES = [7, 30, 90]
const PAGE = 50

const num = (n: number) => n.toLocaleString('vi-VN')
const dayLabel = (d: string, long = false) =>
  new Date(`${d}T00:00:00`).toLocaleDateString(
    'vi-VN',
    long ? { weekday: 'long', day: 'numeric', month: 'numeric' } : { day: 'numeric', month: 'numeric' },
  )
const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—'

/** 0, then the next round number at or above the top, for the axis. */
function niceMax(v: number) {
  if (v <= 4) return 4
  const p = 10 ** Math.floor(Math.log10(v))
  const steps = [1, 2, 2.5, 5, 10]
  return (steps.find((s) => s * p >= v) ?? 10) * p
}

export function StatsPanel({ songs, artists }: { songs: (DbSong & { performers: string })[]; artists: DbArtist[] }) {
  const [days, setDays] = useState(30)
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState('')
  const [missing, setMissing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [listeners, setListeners] = useState<Map<string, number>>(new Map())

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const [s, m] = await Promise.all([supabase!.rpc('admin_stats', { days }), supabase!.rpc('monthly_listeners')])
    if (s.error) {
      if (/admin_stats|schema cache|does not exist/i.test(s.error.message)) setMissing(true)
      else setError(viError(s.error.message))
    } else {
      setMissing(false)
      setStats(s.data as Stats)
    }
    if (!m.error)
      setListeners(new Map((m.data as { artist_id: string; listeners: number }[]).map((r) => [r.artist_id, Number(r.listeners)])))
    setLoading(false)
  }, [days])

  useEffect(() => {
    void load()
  }, [load])

  const topSongs = useMemo(() => [...songs].sort((a, b) => (b.plays ?? 0) - (a.plays ?? 0)).slice(0, 10), [songs])
  const topArtists = useMemo(
    () =>
      artists
        .map((a) => ({ ...a, listeners: listeners.get(a.id) ?? 0 }))
        .filter((a) => a.listeners > 0)
        .sort((a, b) => b.listeners - a.listeners)
        .slice(0, 10),
    [artists, listeners],
  )

  if (missing)
    return (
      <div className="rounded-3xl bg-surface/80 p-6 ring-1 ring-white/[0.08] md:p-8">
        <h2 className="text-xl font-black tracking-tight">Chưa bật thống kê</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-subdued">
          Mở Supabase → <b className="text-white">SQL Editor</b> → New query, dán toàn bộ file{' '}
          <code className="rounded bg-white/10 px-1.5 py-0.5">supabase/stats.sql</code> rồi bấm <b className="text-white">Run</b>. File chỉ
          thêm bảng và hàm mới, không xóa hay đổi dữ liệu nào. Sau đó bấm Làm mới.
        </p>
        <button
          onClick={() => void load()}
          className="mt-5 flex items-center gap-2 rounded-full bg-white/[0.06] px-4 py-2.5 text-sm font-semibold ring-1 ring-white/10 transition hover:bg-white/10"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Làm mới
        </button>
      </div>
    )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-2xl leading-[1.3] font-black tracking-[-0.01em]">Thống kê</h2>
          <p className="mt-0.5 text-sm text-subdued">
            Tính theo giờ Việt Nam.
            {stats?.tracking_since
              ? ` Đếm lượt truy cập từ ${dayLabel(stats.tracking_since)}.`
              : ' Lượt truy cập bắt đầu được đếm từ hôm nay.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label="Khoảng thời gian" className="flex rounded-full bg-white/[0.05] p-1 ring-1 ring-white/10">
            {RANGES.map((r) => (
              <button
                key={r}
                role="radio"
                aria-checked={days === r}
                onClick={() => setDays(r)}
                className={`rounded-full px-3.5 py-1.5 text-[13px] font-bold transition ${days === r ? 'bg-white text-black' : 'text-white/70 hover:text-white'}`}
              >
                {r} ngày
              </button>
            ))}
          </div>
          <button
            onClick={() => void load()}
            disabled={loading}
            aria-label="Làm mới thống kê"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] ring-1 ring-white/10 transition hover:bg-white/10 disabled:opacity-60"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl bg-red-500/[0.12] px-4 py-3 text-sm text-red-200 ring-1 ring-red-400/20"
        >
          <AlertCircle size={18} className="mt-px shrink-0" /> {error}
        </p>
      )}

      {!stats ? (
        <div className="flex justify-center py-16 text-subdued">
          <Loader2 size={28} className="animate-spin" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
            <Tile icon={<Users size={18} />} label="Tài khoản" value={stats.accounts}>
              +{num(stats.accounts_new_7d)} trong 7 ngày · {num(stats.accounts_google)} qua Google
            </Tile>
            <Tile icon={<UserPlus size={18} />} label="Đang hoạt động" value={stats.members_active_30d}>
              thành viên vào trong 30 ngày
            </Tile>
            <Tile icon={<Eye size={18} />} label="Người vào" value={stats.visitors_today}>
              hôm nay · {num(stats.visitors_30d)} trong 30 ngày
            </Tile>
            <Tile icon={<MousePointerClick size={18} />} label="Lượt truy cập" value={stats.sessions_today}>
              hôm nay · {num(stats.sessions_30d)} trong 30 ngày
            </Tile>
            <Tile icon={<CalendarDays size={18} />} label="Lượt xem trang" value={stats.views_today}>
              hôm nay · {num(stats.views_30d)} trong 30 ngày
            </Tile>
            <Tile icon={<Headphones size={18} />} label="Lượt nghe" value={stats.plays_total}>
              +{num(stats.plays_today)} hôm nay
            </Tile>
          </div>

          <DailyChart daily={stats.daily} />

          <div className="grid gap-6 xl:grid-cols-2 [&>*]:min-w-0">
            <Ranked
              title="Bài được nghe nhiều nhất"
              empty="Chưa có lượt nghe nào."
              rows={topSongs
                .filter((s) => (s.plays ?? 0) > 0)
                .map((s) => ({ id: s.id, name: s.title, sub: s.performers, value: s.plays ?? 0 }))}
              unit="lượt nghe"
            />
            <Ranked
              title="Nghệ sĩ nhiều người nghe nhất (28 ngày)"
              empty="Chưa có ai nghe trong 28 ngày qua."
              rows={topArtists.map((a) => ({ id: a.id, name: a.name, value: a.listeners }))}
              unit="người nghe"
            />
          </div>
        </>
      )}

      <Accounts onChanged={() => void load()} />
    </div>
  )
}

function Tile({ icon, label, value, children }: { icon: ReactNode; label: string; value: number; children: ReactNode }) {
  return (
    <div className="rounded-2xl bg-surface/80 p-4 ring-1 ring-white/[0.08]">
      <div className="flex items-center gap-2 text-[13px] font-medium text-subdued">
        <span className="text-accent">{icon}</span>
        {label}
      </div>
      <div className="mt-1.5 text-[26px] leading-tight font-black tracking-tight tabular-nums">{num(value)}</div>
      <div className="mt-0.5 text-xs leading-snug text-subdued">{children}</div>
    </div>
  )
}

/** One measure per day as bars; hover (or focus) a day for its number; the same numbers as a table below. */
function DailyChart({ daily }: { daily: Day[] }) {
  const [metric, setMetric] = useState<Metric>('visitors')
  const [hover, setHover] = useState<number | null>(null)
  const m = METRICS.find((x) => x.key === metric)!
  const values = daily.map((d) => d[metric])
  const max = niceMax(Math.max(0, ...values))
  const total = values.reduce((a, b) => a + b, 0)
  const ticks = [max, max / 2, 0]
  const labelEvery = Math.ceil(daily.length / 7)
  const shown = hover ?? daily.length - 1

  return (
    <section className="rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6" aria-labelledby="daily-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="daily-title" className="text-lg leading-[1.3] font-extrabold tracking-[-0.01em]">
            {m.label} theo ngày
          </h3>
          <p className="text-sm text-subdued">
            Tổng {num(total)} {m.unit} trong {daily.length} ngày
          </p>
        </div>
        <div role="radiogroup" aria-label="Số liệu" className="flex flex-wrap gap-1.5">
          {METRICS.map((x) => (
            <button
              key={x.key}
              role="radio"
              aria-checked={metric === x.key}
              onClick={() => setMetric(x.key)}
              className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1 transition ${
                metric === x.key ? 'bg-white text-black ring-white' : 'text-white/75 ring-white/12 hover:text-white hover:ring-white/25'
              }`}
            >
              {x.label}
            </button>
          ))}
        </div>
      </div>

      {/* The day under the pointer (or today): its number, always in the same place. */}
      <p className="mt-4 text-sm tabular-nums" aria-live="polite">
        <span className="text-subdued">{dayLabel(daily[shown].day, true)}: </span>
        <b>{num(values[shown])}</b> <span className="text-subdued">{m.unit}</span>
      </p>

      <div className="mt-3 flex gap-2">
        <div className="relative flex w-9 shrink-0 flex-col justify-between text-right text-[11px] text-white/45 tabular-nums" aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="-translate-y-1/2 first:translate-y-0 last:translate-y-0">
              {num(t)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-48">
            {ticks.map((t) => (
              <span
                key={t}
                className="pointer-events-none absolute inset-x-0 border-t border-white/[0.07]"
                style={{ top: `${(1 - t / max) * 100}%` }}
                aria-hidden
              />
            ))}
            <div className="absolute inset-0 flex items-end" onMouseLeave={() => setHover(null)}>
              {daily.map((d, i) => (
                <button
                  key={d.day}
                  type="button"
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  aria-label={`${dayLabel(d.day, true)}: ${num(values[i])} ${m.unit}`}
                  className="group flex h-full min-w-0 flex-1 items-end px-px outline-none"
                >
                  <span
                    className={`block w-full rounded-t-[4px] transition-colors ${hover === i ? 'bg-accent-hover' : 'bg-accent'} group-focus-visible:ring-2 group-focus-visible:ring-white`}
                    style={{
                      height: values[i] ? `max(2px, ${(values[i] / max) * 100}%)` : 0,
                      opacity: hover === null || hover === i ? 1 : 0.55,
                    }}
                  />
                </button>
              ))}
            </div>
          </div>
          <div className="mt-1.5 flex text-[11px] text-white/45 tabular-nums" aria-hidden>
            {daily.map((d, i) => (
              <span key={d.day} className="min-w-0 flex-1 overflow-visible text-center whitespace-nowrap">
                {(daily.length - 1 - i) % labelEvery === 0 ? dayLabel(d.day) : ''}
              </span>
            ))}
          </div>
        </div>
      </div>

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-semibold text-subdued hover:text-white">Xem bảng số liệu</summary>
        <div className="mt-3 max-h-72 overflow-auto rounded-xl ring-1 ring-white/[0.08]">
          <table className="w-full text-left tabular-nums">
            <thead className="sticky top-0 bg-elevated text-xs text-subdued">
              <tr>
                <th className="px-3 py-2 font-semibold">Ngày</th>
                {METRICS.map((x) => (
                  <th key={x.key} className="px-3 py-2 text-right font-semibold">
                    {x.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...daily].reverse().map((d) => (
                <tr key={d.day} className="border-t border-white/[0.05]">
                  <td className="px-3 py-1.5 whitespace-nowrap">{dayLabel(d.day, true)}</td>
                  {METRICS.map((x) => (
                    <td key={x.key} className="px-3 py-1.5 text-right">
                      {num(d[x.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

function Ranked({
  title,
  rows,
  unit,
  empty,
}: {
  title: string
  rows: { id: string; name: string; sub?: string; value: number }[]
  unit: string
  empty: string
}) {
  const top = rows[0]?.value ?? 0
  return (
    <section className="rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6">
      <h3 className="text-lg leading-[1.3] font-extrabold tracking-[-0.01em]">{title}</h3>
      {rows.length ? (
        <ol className="mt-3 space-y-2.5">
          {rows.map((r, i) => (
            <li key={r.id} className="flex items-center gap-3">
              <span className="w-5 shrink-0 text-right text-sm font-bold text-white/45 tabular-nums">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-sm font-semibold">
                    {r.name}
                    {r.sub && <span className="font-normal text-subdued"> · {r.sub}</span>}
                  </span>
                  <span className="shrink-0 text-sm text-subdued tabular-nums">
                    {num(r.value)} {unit}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(2, (r.value / top) * 100)}%` }} />
                </div>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-3 text-sm text-subdued">{empty}</p>
      )}
    </section>
  )
}

/** The member accounts, newest first, with a search. */
/** Signs in with email only (no Google): its email and password can be changed here. */
const emailOnly = (a: Account) => a.providers.every((p) => p === 'email')
const accountName = (a: Account) => a.name || a.email?.split('@')[0] || 'Không tên'
/** The database's own message, or a hint to run stats.sql again when the function is missing. */
const accountError = (msg: string) =>
  /admin_(update|delete)_account|schema cache|does not exist/i.test(msg)
    ? 'Chưa có chức năng này: chạy lại file supabase/stats.sql trong Supabase → SQL Editor.'
    : viError(msg)

function Accounts({ onChanged }: { onChanged: () => void }) {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<Account[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Account | null>(null)
  const [requests, setRequests] = useState<PasswordRequest[]>([])

  /** "Quên mật khẩu" requests waiting for an admin (features.sql); none when it isn't run yet. */
  const loadRequests = useCallback(async () => {
    const { data, error } = await supabase!.rpc('admin_password_requests')
    setRequests(error ? [] : ((data ?? []) as PasswordRequest[]))
  }, [])
  useEffect(() => void loadRequests(), [loadRequests])

  const closeRequest = async (email: string) => {
    const { error } = await supabase!.rpc('admin_close_password_request', { email })
    if (error) toast(viError(error.message))
    void loadRequests()
  }

  /** Open the account a request is about, to set its new password. */
  const answerRequest = async (r: PasswordRequest) => {
    const { data, error } = await supabase!.rpc('admin_accounts', { search: r.email, lim: 5, off: 0 })
    const account = ((data ?? []) as Account[]).find((a) => a.email?.toLowerCase() === r.email.toLowerCase())
    if (error || !account) return toast(error ? viError(error.message) : 'Không tìm thấy tài khoản này')
    setEditing(account)
  }
  const [deleting, setDeleting] = useState<string | null>(null)
  const me = useAuth((s) => s.user?.id)

  const remove = async (a: Account) => {
    if (a.is_admin) {
      toast('Không xóa được tài khoản quản trị viên')
      return
    }
    const ok = await confirmDialog({
      title: 'Xóa tài khoản?',
      message: (
        <>
          <b className="text-white">{a.email ?? accountName(a)}</b> sẽ bị xóa vĩnh viễn cùng thư viện của họ (bài đã thích, danh sách phát).
          Họ có thể đăng ký lại sau.
        </>
      ),
      details: [`${num(a.liked)} bài thích`, `${num(a.playlists)} danh sách phát`],
      confirmLabel: 'Xóa tài khoản',
      cancelLabel: 'Giữ lại',
    })
    if (!ok) return
    setDeleting(a.id)
    const { error } = await supabase!.rpc('admin_delete_account', { target: a.id })
    setDeleting(null)
    if (error) {
      toast(accountError(error.message))
      return
    }
    setRows((r) => r.filter((x) => x.id !== a.id))
    setTotal((t) => Math.max(0, t - 1))
    toast(`Đã xóa tài khoản ${a.email ?? accountName(a)}`)
    onChanged()
  }

  const fetchPage = useCallback(
    async (offset: number) => {
      setLoading(true)
      const { data, error } = await supabase!.rpc('admin_accounts', { search: search || null, lim: PAGE, off: offset })
      setLoading(false)
      if (error) {
        setError(/admin_accounts|schema cache|does not exist/i.test(error.message) ? '' : viError(error.message))
        return
      }
      setError('')
      const page = (data ?? []) as Account[]
      setRows((r) => (offset ? [...r, ...page] : page))
      setTotal(page[0] ? Number(page[0].total) : offset ? total : 0)
    },
    [search, total],
  )

  useEffect(() => {
    void fetchPage(0)
    // Only when the search changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 350)
    return () => clearTimeout(t)
  }, [query])

  return (
    <section className="rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6" aria-labelledby="accounts-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="accounts-title" className="text-lg leading-[1.3] font-extrabold tracking-[-0.01em]">
            Tài khoản người nghe
          </h3>
          <p className="text-sm text-subdued">
            {search ? `${num(total)} tài khoản khớp "${search}"` : `${num(total)} tài khoản, mới nhất trước`}
          </p>
        </div>
        <label className="relative w-full sm:w-72">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-white/40" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo email hoặc tên"
            aria-label="Tìm tài khoản theo email hoặc tên"
            className="h-10 w-full rounded-full bg-white/[0.04] pr-4 pl-10 text-sm text-white ring-1 ring-white/10 outline-none placeholder:text-white/35 focus:ring-2 focus:ring-accent/80"
          />
        </label>
      </div>

      {error && <p className="mt-3 text-sm text-red-200">{error}</p>}

      {requests.length > 0 && (
        <div className="mt-4 rounded-2xl bg-accent/[0.07] p-4 ring-1 ring-accent/20">
          <h4 className="flex items-center gap-2 text-sm font-bold">
            <KeyRound size={16} className="text-accent" /> Yêu cầu quên mật khẩu ({num(requests.length)})
          </h4>
          <p className="mt-1 text-xs text-subdued">
            Đặt mật khẩu mới rồi tự gửi cho người đó qua email của bạn. Spotifree chưa gửi được email tự động.
          </p>
          <p className="mt-1 text-xs text-amber-200/90">
            Chỉ gửi mật khẩu mới tới đúng địa chỉ email của tài khoản, không gửi qua tin nhắn, số điện thoại hay email khác dù người hỏi nói
            gì: kẻ gian thường giả làm chủ tài khoản để xin mật khẩu.
          </p>
          <ul className="mt-3 divide-y divide-white/[0.06]">
            {requests.map((r) => {
              const google = r.user_id && !r.providers.includes('email')
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{r.email}</div>
                    <div className="text-xs text-subdued">
                      {when(r.created_at)} ·{' '}
                      {!r.user_id ? 'không có tài khoản' : google ? 'tài khoản Google: không có mật khẩu' : 'tài khoản email'}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {r.user_id && !google && (
                      <button
                        onClick={() => void answerRequest(r)}
                        className="bg-brand rounded-full px-4 py-1.5 text-xs font-bold text-on-accent transition hover:brightness-110"
                      >
                        Đặt mật khẩu mới
                      </button>
                    )}
                    <button
                      onClick={() => void closeRequest(r.email)}
                      className="rounded-full bg-white/[0.07] px-4 py-1.5 text-xs font-bold ring-1 ring-white/10 transition hover:bg-white/[0.12]"
                    >
                      {r.user_id && !google ? 'Bỏ qua' : 'Xong'}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <div className="mt-4 divide-y divide-white/[0.06] overflow-hidden rounded-2xl ring-1 ring-white/[0.08]">
        <div className="hidden grid-cols-[minmax(0,2fr)_110px_150px_150px_100px_84px] gap-4 bg-white/[0.03] px-4 py-2.5 text-xs font-semibold text-subdued lg:grid">
          <span>Tài khoản</span>
          <span>Đăng nhập bằng</span>
          <span>Ngày tạo</span>
          <span>Lần cuối vào</span>
          <span className="text-right">Thư viện</span>
          <span className="sr-only">Sửa / xóa</span>
        </div>
        {rows.map((a) => (
          <div
            key={a.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-4 py-3 text-sm lg:grid-cols-[minmax(0,2fr)_110px_150px_150px_100px_84px] lg:items-center"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="bg-brand flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-black text-on-accent uppercase">
                {(a.name || a.email || '?')[0]}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 truncate font-semibold">
                  <span className="truncate">{accountName(a)}</span>
                  {a.is_admin && <ShieldCheck size={14} className="shrink-0 text-accent" aria-label="Quản trị viên" />}
                </div>
                <div className="truncate text-xs text-subdued">{a.email ?? '—'}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-start justify-end gap-1 lg:justify-start">
              {a.providers.map((p) => (
                <span key={p} className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-semibold text-white/80">
                  {p === 'google' ? 'Google' : p === 'email' ? 'Email' : p}
                </span>
              ))}
            </div>
            <div className="col-span-2 text-xs text-subdued lg:col-span-1 lg:text-sm lg:text-white/85">
              <span className="lg:hidden">Tạo: </span>
              {when(a.created_at)}
            </div>
            <div className="col-span-2 text-xs text-subdued lg:col-span-1 lg:text-sm lg:text-white/85">
              <span className="lg:hidden">Lần cuối vào: </span>
              {when(a.last_seen_at ?? a.last_sign_in_at)}
            </div>
            <div className="self-center text-xs text-subdued lg:text-right">
              {num(a.liked)} bài thích · {num(a.playlists)} DS phát
            </div>
            <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                onClick={() => setEditing(a)}
                aria-label={`Sửa tài khoản ${accountName(a)}`}
                title="Sửa"
                className="flex h-9 w-9 items-center justify-center rounded-full text-subdued transition hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
              >
                <Pencil size={16} />
              </button>
              <button
                type="button"
                onClick={() => void remove(a)}
                disabled={deleting === a.id}
                aria-disabled={a.is_admin || undefined}
                aria-label={a.is_admin ? `${accountName(a)}: tài khoản quản trị viên, không xóa được` : `Xóa tài khoản ${accountName(a)}`}
                title={a.is_admin ? 'Không xóa được tài khoản quản trị viên' : 'Xóa'}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none ${
                  a.is_admin ? 'cursor-not-allowed text-white/20' : 'text-subdued hover:bg-red-500/15 hover:text-red-300'
                }`}
              >
                {deleting === a.id ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
              </button>
            </div>
          </div>
        ))}
        {!rows.length && !loading && <p className="px-4 py-6 text-center text-sm text-subdued">Chưa có tài khoản nào.</p>}
      </div>

      {loading ? (
        <div className="mt-4 flex justify-center text-subdued">
          <Loader2 size={20} className="animate-spin" />
        </div>
      ) : (
        rows.length < total && (
          <button
            onClick={() => void fetchPage(rows.length)}
            className="mx-auto mt-4 block rounded-full bg-white/[0.06] px-5 py-2 text-sm font-semibold ring-1 ring-white/10 transition hover:bg-white/10"
          >
            Xem thêm ({num(total - rows.length)})
          </button>
        )
      )}

      {editing && (
        <AccountEditor
          account={editing}
          self={editing.id === me}
          onClose={() => setEditing(null)}
          onSaved={(patch, passwordSet) => {
            setRows((r) => r.map((x) => (x.id === editing.id ? { ...x, ...patch } : x)))
            // A new password answers this account's "Quên mật khẩu" request.
            const email = (patch.email ?? editing.email ?? '').toLowerCase()
            if (passwordSet && requests.some((q) => q.email.toLowerCase() === email || q.user_id === editing.id))
              for (const q of requests.filter((q) => q.email.toLowerCase() === email || q.user_id === editing.id))
                void closeRequest(q.email)
            setEditing(null)
          }}
        />
      )}
    </section>
  )
}

const fieldCls =
  'h-11 w-full rounded-xl bg-white/[0.04] px-4 text-[15px] text-white ring-1 ring-white/10 outline-none transition placeholder:text-white/30 hover:bg-white/[0.06] focus:bg-white/[0.06] focus:ring-2 focus:ring-accent/80 disabled:cursor-not-allowed disabled:opacity-50'

/** "Sửa tài khoản": name for everyone; email and a new password for accounts that sign in with email. */
function AccountEditor({
  account,
  self,
  onClose,
  onSaved,
}: {
  account: Account
  self: boolean
  onClose: () => void
  onSaved: (patch: Partial<Account>, passwordSet: boolean) => void
}) {
  const canLogin = emailOnly(account)
  const [name, setName] = useState(account.name ?? '')
  const [email, setEmail] = useState(account.email ?? '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const newName = name.trim()
    const newEmail = email.trim().toLowerCase()
    const nameChanged = newName !== (account.name ?? '')
    const emailChanged = canLogin && newEmail !== (account.email ?? '').toLowerCase()
    if (!nameChanged && !emailChanged && !password) {
      onClose()
      return
    }
    if (password && password.length < 8) {
      setError('Mật khẩu cần ít nhất 8 ký tự.')
      return
    }
    setBusy(true)
    setError('')
    const { error } = await supabase!.rpc('admin_update_account', {
      target: account.id,
      new_name: nameChanged ? newName : null,
      new_email: emailChanged ? newEmail : null,
      new_password: password || null,
    })
    setBusy(false)
    if (error) {
      setError(accountError(error.message))
      return
    }
    toast(password ? 'Đã lưu, kể cả mật khẩu mới' : 'Đã lưu thay đổi')
    onSaved({ name: newName || null, ...(emailChanged ? { email: newEmail } : {}) }, !!password)
  }

  return createPortal(
    <div
      className="backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-editor-title"
        className="dialog-in scroll-area max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-surface p-5 shadow-[0_30px_80px_-10px_rgba(0,0,0,0.9)] ring-1 ring-white/10 sm:rounded-3xl sm:p-7"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="account-editor-title" className="text-xl leading-[1.3] font-black tracking-[-0.01em]">
              Sửa tài khoản
            </h2>
            <p className="mt-0.5 truncate text-sm text-subdued">
              {account.email ?? accountName(account)}
              {account.is_admin && ' · quản trị viên'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-subdued hover:bg-white/10 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={save} className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">Tên hiển thị</span>
            <input
              autoFocus
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              placeholder={account.email?.split('@')[0]}
              className={fieldCls}
            />
            <span className="mt-1 block text-xs text-subdued">Để trống thì dùng tên Google hoặc phần đầu email.</span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">Email</span>
            <input
              type="email"
              required={canLogin}
              disabled={!canLogin}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="off"
              className={fieldCls}
            />
            {!canLogin && <span className="mt-1 block text-xs text-subdued">Tài khoản Google: email do Google quản lý.</span>}
          </label>

          {canLogin && (
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold">Mật khẩu mới</span>
              <input
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                spellCheck={false}
                placeholder="Để trống nếu không đổi"
                className={fieldCls}
              />
              <span className="mt-1 block text-xs text-subdued">
                {self
                  ? 'Đây là tài khoản của bạn: lần sau đăng nhập bằng mật khẩu mới.'
                  : 'Dùng khi người nghe quên mật khẩu. Ít nhất 8 ký tự; tự báo cho họ qua kênh riêng.'}
              </span>
            </label>
          )}

          {error && (
            <p role="alert" className="text-sm text-red-300">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="rounded-full px-5 py-3 font-bold text-subdued hover:text-white">
              Hủy
            </button>
            <button
              disabled={busy}
              className="bg-brand flex items-center justify-center gap-2 rounded-full px-6 py-3 font-bold text-on-accent transition enabled:hover:brightness-110 enabled:active:scale-[0.98] disabled:opacity-60"
            >
              {busy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Lưu thay đổi
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
