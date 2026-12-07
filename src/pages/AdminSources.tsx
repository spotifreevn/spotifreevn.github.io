import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Database,
  ExternalLink,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Star,
  XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'
import { STOREFRONT_NAMES, VERSION_NAMES, fold, type Version } from '../lib/music'
import { supabase } from '../lib/supabase'
import { toast } from '../store/ui'

/**
 * Studio → Nguồn dữ liệu: the catalog that fills itself from free music APIs (iTunes Search / lookup,
 * Apple Music charts, MusicBrainz) through the Edge Function music-sync and supabase/music-catalog.sql.
 * Status, tasks and their schedules, "run now", search-and-import, the review list, the catalog itself
 * and the history. No API key exists or is shown anywhere.
 */

type TaskId = 'charts' | 'artists' | 'albums' | 'metadata'
interface Provider {
  id: string
  name: string
  status: 'idle' | 'ok' | 'error' | 'not_configured' | 'disabled'
  last_sync_at: string | null
  last_success_at: string | null
  last_error: string | null
  note: string | null
}
interface Settings {
  storefronts: string[]
  chart_size: number
  musicbrainz_per_run: number
}
interface Task {
  id: TaskId
  position: number
  interval_hours: number
  enabled: boolean
  next_run_at: string
  last_run_at: string | null
  last_status: 'success' | 'partial' | 'failed' | null
  has_more: boolean
}
interface Run {
  id: number
  job: string
  trigger: 'manual' | 'cron'
  status: 'running' | 'success' | 'partial' | 'failed'
  started_at: string
  finished_at: string | null
  artists: number
  albums: number
  tracks: number
  new_artists?: number
  new_albums?: number
  new_tracks?: number
  api_calls: number
  cache_hits: number
  errors: { job: string; message: string }[]
  log: string[]
}
interface ImportRow {
  id: number
  kind: 'artist' | 'album' | 'track'
  name: string | null
  status: 'pending' | 'done' | 'failed'
  entity_id: string | null
  error: string | null
  created_at: string
}
interface Review {
  id: number
  kind: 'artist' | 'album' | 'track'
  entity_id: string
  reason: 'local_artist' | 'local_album' | 'local_song' | 'isrc'
  title: string
  detail: string | null
  candidates: { id: string; name: string }[]
}
interface Data {
  providers: Provider[]
  settings: Settings | null
  tasks: Task[]
  runs: Run[]
  imports: ImportRow[]
  reviews: Review[]
  counts: { artists: number; albums: number; tracks: number }
  fresh: { artists: number; albums: number; tracks: number }
}

const TASK_INFO: Record<TaskId, { name: string; hint: string }> = {
  charts: { name: 'Nhạc mới & bảng xếp hạng', hint: 'Bảng xếp hạng Apple Music theo khu vực: bài hát, album, nghệ sĩ.' },
  artists: { name: 'Nghệ sĩ', hint: 'Bản phát hành mới của nghệ sĩ đang theo dõi và nghệ sĩ trên bảng xếp hạng.' },
  albums: { name: 'Album', hint: 'Danh sách bài của từng album còn thiếu.' },
  metadata: {
    name: 'Bài hát & metadata',
    hint: 'MusicBrainz (ISRC, quốc gia, bí danh, loại bản phát hành) và liên kết với dữ liệu Studio.',
  },
}
const JOB_NAMES: Record<string, string> = {
  ...Object.fromEntries(Object.entries(TASK_INFO).map(([k, v]) => [k, v.name])),
  imports: 'Nhập từ iTunes',
  import: 'Nhập',
  studio: 'Liên kết Studio',
}
const INTERVALS = [6, 12, 24, 48, 168]
const intervalName = (h: number) =>
  h === 168 ? 'Mỗi tuần' : h % 24 === 0 ? (h === 24 ? 'Mỗi ngày' : `Mỗi ${h / 24} ngày`) : `Mỗi ${h} giờ`
const KIND_NAMES = { artist: 'Nghệ sĩ', album: 'Album', track: 'Bài hát' } as const

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '—'
const seconds = (r: Run) => (r.finished_at ? Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000) : null)

/** What a failed call to the Edge Function means, in words. */
async function functionError(error: unknown) {
  if (error instanceof FunctionsHttpError) {
    const status = error.context instanceof Response ? error.context.status : 0
    const body = error.context instanceof Response ? await error.context.json().catch(() => null) : null
    return status === 404 ? 'Chưa triển khai Edge Function "music-sync" (xem hướng dẫn bên dưới).' : (body?.error ?? `Lỗi ${status}`)
  }
  if (error instanceof FunctionsFetchError) return 'Không gọi được Edge Function "music-sync": chưa triển khai, hoặc mất kết nối.'
  return error instanceof Error ? error.message : 'Lỗi không rõ'
}

export function SourcesPanel() {
  const [data, setData] = useState<Data | null>(null)
  const [setup, setSetup] = useState<'sql' | 'upgrade' | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const db = supabase!
    const count = (t: string, since?: string) => {
      const q = db.from(t).select('id', { count: 'exact', head: true })
      return since ? q.gt('created_at', since) : q
    }
    const day = new Date(Date.now() - 86_400_000).toISOString()
    const [p, s, t, r, im, rv, a, al, tr, na, nal, ntr] = await Promise.all([
      db.from('music_providers').select('*').order('id'),
      db.from('music_settings').select('storefronts, chart_size, musicbrainz_per_run').eq('id', 1).maybeSingle(),
      db.from('music_sync_tasks').select('*').order('position'),
      db.from('music_sync_runs').select('*').order('started_at', { ascending: false }).limit(15),
      db
        .from('music_import_requests')
        .select('id, kind, name, status, entity_id, error, created_at')
        .order('id', { ascending: false })
        .limit(8),
      db.from('music_review').select('*').eq('status', 'open').order('id').limit(50),
      count('music_artists'),
      count('music_albums'),
      count('music_tracks'),
      count('music_artists', day),
      count('music_albums', day),
      count('music_tracks', day),
    ])
    if (p.error) return setSetup('sql')
    // The first version of music-catalog.sql: run it again for tasks, imports and review.
    if (t.error || im.error || rv.error) return setSetup('upgrade')
    setSetup(null)
    setData({
      providers: p.data as Provider[],
      settings: (s.data as Settings | null) ?? null,
      tasks: t.data as Task[],
      runs: (r.data ?? []) as Run[],
      imports: (im.data ?? []) as ImportRow[],
      reviews: (rv.data ?? []) as Review[],
      counts: { artists: a.count ?? 0, albums: al.count ?? 0, tracks: tr.count ?? 0 },
      fresh: { artists: na.count ?? 0, albums: nal.count ?? 0, tracks: ntr.count ?? 0 },
    })
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // While something is going (or about to), follow it.
  const running = data?.runs.some((r) => r.status === 'running')
  const waiting =
    data?.imports.some((i) => i.status === 'pending') || data?.tasks.some((t) => t.enabled && Date.parse(t.next_run_at) <= Date.now())
  useEffect(() => {
    if (!running && !waiting) return
    const t = setInterval(() => void refresh(), 4000)
    return () => clearInterval(t)
  }, [running, waiting, refresh])

  const runNow = async (tasks: TaskId[], label: string) => {
    setBusy(label)
    const { data: started, error } = await supabase!.rpc('music_run_now', { p_tasks: tasks })
    setBusy(null)
    if (error) return toast(`Không chạy được: ${error.message}`)
    toast(started ? `Đã bắt đầu: ${label}` : `Đã xếp hàng: ${label} (chạy ngay sau lượt đang chạy)`)
    await refresh()
  }

  if (setup) return <SetupGuide step={setup} />
  if (!data)
    return (
      <div className="flex justify-center py-16 text-subdued">
        <Loader2 size={26} className="animate-spin" />
      </div>
    )

  const all = data.tasks.filter((t) => t.enabled).map((t) => t.id)
  return (
    <div className="space-y-6">
      <Box
        title="Đồng bộ kho nhạc"
        hint="Tự lấy nghệ sĩ, album, bài hát, ảnh bìa và bảng xếp hạng từ iTunes Search, Apple Music và MusicBrainz, theo lịch. Không cần khóa API. Dữ liệu Studio chỉ được đọc để liên kết, không bị sửa. Spotifree chỉ phát được đoạn nghe thử 30 giây của những bài này."
      >
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Nghệ sĩ" value={data.counts.artists} fresh={data.fresh.artists} />
          <Stat label="Album" value={data.counts.albums} fresh={data.fresh.albums} />
          <Stat label="Bài hát" value={data.counts.tracks} fresh={data.fresh.tracks} />
        </div>
        <div className="flex flex-wrap gap-2">
          <SyncButton busy={busy === 'Tất cả'} disabled={!!busy} onClick={() => void runNow(all, 'Tất cả')}>
            Đồng bộ tất cả
          </SyncButton>
          {data.tasks.map((t) => (
            <SyncButton
              key={t.id}
              secondary
              busy={busy === TASK_INFO[t.id].name}
              disabled={!!busy || !t.enabled}
              onClick={() => void runNow([t.id], TASK_INFO[t.id].name)}
            >
              {TASK_INFO[t.id].name}
            </SyncButton>
          ))}
          <button
            onClick={() => void refresh()}
            className="flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-subdued transition hover:bg-white/[0.07] hover:text-white"
          >
            <RefreshCw size={15} /> Làm mới
          </button>
        </div>
        {running ? (
          <p className="flex items-center gap-2 text-sm text-subdued">
            <Loader2 size={14} className="animate-spin" /> Đang đồng bộ… Mỗi lượt tối đa khoảng 2 phút; việc còn dở tự chạy tiếp ở lượt sau.
          </p>
        ) : waiting ? (
          <p className="flex items-center gap-2 text-sm text-subdued">
            <Clock3 size={14} /> Có việc đang chờ chạy (trong vòng 10 phút).
          </p>
        ) : null}
        <TaskTable tasks={data.tasks} busy={!!busy} onRun={(t) => void runNow([t.id], TASK_INFO[t.id].name)} />
      </Box>

      <ImportBox storefronts={data.settings?.storefronts ?? ['vn', 'us']} imports={data.imports} onChange={refresh} />

      {data.reviews.length > 0 && <ReviewBox reviews={data.reviews} onChange={refresh} />}

      <CatalogBrowser />

      <Box title="Nguồn dữ liệu" hint="Cả hai nguồn miễn phí, không cần khóa API.">
        <div className="grid gap-3 md:grid-cols-2">
          {data.providers.map((p) => (
            <ProviderCard key={p.id} p={p} />
          ))}
        </div>
      </Box>

      {data.settings && <SettingsForm settings={data.settings} tasks={data.tasks} onSaved={refresh} />}

      <Box title="Lịch sử đồng bộ" hint="15 lượt gần nhất. Bấm một lượt để xem chi tiết và lỗi.">
        {data.runs.length ? (
          <ul className="divide-y divide-white/[0.06]">
            {data.runs.map((r) => (
              <RunRow key={r.id} r={r} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-subdued">Chưa có lượt đồng bộ nào. Bấm "Đồng bộ tất cả" để bắt đầu.</p>
        )}
      </Box>
      {data.runs.length === 0 && <SetupGuide step="function" />}
    </div>
  )
}

function Box({ title, hint, children, action }: { title: string; hint?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
          {hint && <p className="mt-0.5 text-sm leading-relaxed text-subdued">{hint}</p>}
        </div>
        {action}
      </div>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  )
}

function Stat({ label, value, fresh }: { label: string; value: number; fresh: number }) {
  return (
    <div className="rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/[0.06]">
      <div className="text-[13px] text-subdued">{label}</div>
      <div className="text-2xl font-black tracking-tight tabular-nums">{value.toLocaleString('vi-VN')}</div>
      <div className={`mt-0.5 text-xs tabular-nums ${fresh ? 'text-emerald-300' : 'text-subdued'}`}>
        +{fresh.toLocaleString('vi-VN')} trong 24 giờ
      </div>
    </div>
  )
}

function SyncButton({
  busy,
  disabled,
  onClick,
  secondary,
  children,
}: {
  busy: boolean
  disabled: boolean
  onClick: () => void
  secondary?: boolean
  children: ReactNode
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition disabled:opacity-50 ${
        secondary ? 'bg-white/[0.07] ring-1 ring-white/10 enabled:hover:bg-white/[0.12]' : 'bg-white text-black enabled:hover:scale-[1.02]'
      }`}
    >
      {busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
      {children}
    </button>
  )
}

const RUN_STATUS: Record<Run['status'], { label: string; cls: string }> = {
  running: { label: 'Đang chạy', cls: 'text-sky-200 bg-sky-400/10' },
  success: { label: 'Thành công', cls: 'text-emerald-300 bg-emerald-400/10' },
  partial: { label: 'Có lỗi', cls: 'text-amber-200 bg-amber-300/10' },
  failed: { label: 'Thất bại', cls: 'text-red-300 bg-red-400/10' },
}

function TaskTable({ tasks, busy, onRun }: { tasks: Task[]; busy: boolean; onRun: (t: Task) => void }) {
  return (
    <div className="overflow-x-auto rounded-2xl ring-1 ring-white/[0.06]">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="text-xs text-subdued">
          <tr className="border-b border-white/[0.06]">
            <th className="px-4 py-2.5 font-semibold">Việc</th>
            <th className="px-3 py-2.5 font-semibold">Lịch</th>
            <th className="px-3 py-2.5 font-semibold">Lần gần nhất</th>
            <th className="px-3 py-2.5 font-semibold">Lần tới</th>
            <th className="px-4 py-2.5" />
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => {
            const s = t.last_status ? RUN_STATUS[t.last_status] : null
            const due = Date.parse(t.next_run_at) <= Date.now()
            return (
              <tr key={t.id} className="border-b border-white/[0.04] last:border-0">
                <td className="px-4 py-3">
                  <div className="font-semibold">{TASK_INFO[t.id].name}</div>
                  <div className="text-xs text-subdued">{TASK_INFO[t.id].hint}</div>
                </td>
                <td className="px-3 py-3 whitespace-nowrap">
                  {t.enabled ? intervalName(t.interval_hours) : <span className="text-subdued">Đang tắt</span>}
                </td>
                <td className="px-3 py-3 whitespace-nowrap">
                  <span className="text-subdued tabular-nums">{when(t.last_run_at)}</span>{' '}
                  {s && <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>}
                </td>
                <td className="px-3 py-3 whitespace-nowrap text-subdued tabular-nums">
                  {!t.enabled ? '—' : due ? <span className="text-sky-200">Đang chờ chạy</span> : when(t.next_run_at)}
                  {t.has_more && <span className="ml-1.5 text-xs text-amber-200">(còn việc)</span>}
                </td>
                <td className="px-4 py-3 text-right">
                  {(t.last_status === 'failed' || t.last_status === 'partial') && (
                    <button
                      onClick={() => onRun(t)}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.07] px-3 py-1.5 text-xs font-bold ring-1 ring-white/10 transition hover:bg-white/[0.12] disabled:opacity-50"
                    >
                      <RefreshCw size={13} /> Chạy lại
                    </button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ---------- search and import (iTunes Search) ----------

interface Found {
  externalId: string
  entityId: string | null
  name?: string
  title?: string
  artistName?: string
  genre?: string
  kind?: string
  releaseDate?: string
  artworkUrl?: string
  albumTitle?: string
  durationMs?: number
  url?: string
}
interface SearchResult {
  storefront: string
  artists: Found[]
  albums: Found[]
  songs: Found[]
}

function ImportBox({ storefronts, imports, onChange }: { storefronts: string[]; imports: ImportRow[]; onChange: () => Promise<void> }) {
  const [term, setTerm] = useState('')
  const [sf, setSf] = useState(storefronts[0] ?? 'vn')
  const [result, setResult] = useState<SearchResult | null>(null)
  const [searching, setSearching] = useState(false)
  const [queued, setQueued] = useState<Set<string>>(new Set())

  const search = async () => {
    if (term.trim().length < 2) return
    setSearching(true)
    const { data, error } = await supabase!.functions.invoke('music-sync', {
      body: { action: 'search', term: term.trim(), storefront: sf },
    })
    setSearching(false)
    if (error) return toast(await functionError(error))
    setResult(data as SearchResult)
  }

  const request = async (kind: 'artist' | 'album' | 'track', f: Found) => {
    const { error } = await supabase!.rpc('music_request_import', {
      p_kind: kind,
      p_external_id: f.externalId,
      p_storefront: result?.storefront ?? sf,
      p_name: f.name ?? (f.title ? `${f.title} — ${f.artistName ?? ''}` : null),
    })
    if (error) return toast(`Không nhập được: ${error.message}`)
    setQueued((q) => new Set(q).add(`${kind}:${f.externalId}`))
    toast(kind === 'artist' ? 'Đã xếp hàng: nghệ sĩ và toàn bộ album của họ' : 'Đã xếp hàng nhập')
    await onChange()
  }

  const action = (kind: 'artist' | 'album' | 'track', f: Found) =>
    f.entityId ? (
      <a
        href={`/discover/${kind}/${f.entityId}`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/30"
      >
        <CheckCircle2 size={13} /> Đã có
      </a>
    ) : queued.has(`${kind}:${f.externalId}`) ? (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-sky-200 ring-1 ring-sky-300/30">
        <Clock3 size={13} /> Đang chờ
      </span>
    ) : (
      <button
        onClick={() => void request(kind, f)}
        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-black transition hover:scale-[1.03]"
      >
        <Plus size={13} /> Nhập
      </button>
    )

  return (
    <Box
      title="Tìm và nhập từ iTunes"
      hint='Tìm nghệ sĩ, album hoặc bài hát rồi bấm "Nhập". Nhập một nghệ sĩ sẽ lấy toàn bộ album, EP, đĩa đơn có trên iTunes của họ và tự cập nhật bản phát hành mới sau đó. Không tạo bản trùng: mục đã có hiện "Đã có".'
    >
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void search()
        }}
      >
        <label className="relative min-w-[220px] flex-1">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-subdued" />
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Tên nghệ sĩ, album hoặc bài hát…"
            className="w-full rounded-full bg-white/[0.06] py-2.5 pr-4 pl-10 text-sm ring-1 ring-white/10 outline-none focus:ring-white/30"
          />
        </label>
        <select
          value={sf}
          onChange={(e) => setSf(e.target.value)}
          aria-label="Khu vực"
          className="rounded-full bg-white/[0.06] px-4 py-2.5 text-sm ring-1 ring-white/10 outline-none"
        >
          {[...new Set([...storefronts, 'vn', 'us'])].map((k) => (
            <option key={k} value={k}>
              {STOREFRONT_NAMES[k] ?? k.toUpperCase()}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={searching || term.trim().length < 2}
          className="flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black transition enabled:hover:scale-[1.02] disabled:opacity-50"
        >
          {searching ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} Tìm
        </button>
      </form>
      {searching && <p className="text-sm text-subdued">Đang hỏi iTunes Search (vài giây, iTunes giới hạn khoảng 20 lần mỗi phút)…</p>}
      {result && (
        <div className="grid gap-5 lg:grid-cols-3">
          <FoundList title="Nghệ sĩ" empty="Không có nghệ sĩ nào">
            {result.artists.map((a) => (
              <FoundRow key={a.externalId} title={a.name ?? ''} sub={a.genre ?? 'Nghệ sĩ'} href={a.url} action={action('artist', a)} />
            ))}
          </FoundList>
          <FoundList title="Album" empty="Không có album nào">
            {result.albums.map((a) => (
              <FoundRow
                key={a.externalId}
                image={a.artworkUrl}
                title={a.title ?? ''}
                sub={[a.artistName, a.kind, a.releaseDate?.slice(0, 4)].filter(Boolean).join(' • ')}
                href={a.url}
                action={action('album', a)}
              />
            ))}
          </FoundList>
          <FoundList title="Bài hát" empty="Không có bài hát nào">
            {result.songs.map((t) => (
              <FoundRow
                key={t.externalId}
                image={t.artworkUrl}
                title={t.title ?? ''}
                sub={[t.artistName, t.albumTitle].filter(Boolean).join(' • ')}
                href={t.url}
                action={action('track', t)}
              />
            ))}
          </FoundList>
        </div>
      )}
      {imports.length > 0 && (
        <div>
          <div className="mb-2 text-sm font-semibold">Yêu cầu nhập gần đây</div>
          <ul className="space-y-1.5 text-sm">
            {imports.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="w-24 shrink-0 text-xs text-subdued tabular-nums">{when(i.created_at)}</span>
                <span className="text-xs text-subdued">{KIND_NAMES[i.kind]}</span>
                <span className="min-w-0 truncate font-semibold">{i.name ?? '—'}</span>
                {i.status === 'pending' ? (
                  <span className="inline-flex items-center gap-1 text-xs text-sky-200">
                    <Loader2 size={12} className="animate-spin" /> Đang chờ lượt đồng bộ
                  </span>
                ) : i.status === 'done' ? (
                  <a
                    href={`/discover/${i.kind}/${i.entity_id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-emerald-300 hover:underline"
                  >
                    <CheckCircle2 size={12} /> Đã nhập — xem
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs break-words text-red-300">
                    <XCircle size={12} /> {i.error ?? 'Không nhập được'}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Box>
  )
}

function FoundList({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <div className="min-w-0">
      <div className="mb-2 text-sm font-semibold">{title}</div>
      {children.length ? <ul className="space-y-1">{children}</ul> : <p className="text-sm text-subdued">{empty}</p>}
    </div>
  )
}

function FoundRow({ image, title, sub, href, action }: { image?: string; title: string; sub: string; href?: string; action: ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-white/[0.04]">
      {image ? (
        <img
          src={image.replace(/\/\d+x\d+bb/, '/100x100bb')}
          alt=""
          className="h-10 w-10 shrink-0 rounded-lg object-cover"
          loading="lazy"
        />
      ) : (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-sm font-bold text-subdued">
          {title.slice(0, 1).toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{title}</div>
        <div className="truncate text-xs text-subdued">{sub}</div>
      </div>
      {href && (
        <a href={href} target="_blank" rel="noreferrer" aria-label="Mở trên Apple Music" className="shrink-0 text-subdued hover:text-white">
          <ExternalLink size={14} />
        </a>
      )}
      {action}
    </li>
  )
}

// ---------- review ----------

const REASONS: Record<Review['reason'], string> = {
  local_artist: 'Có thể là nghệ sĩ trong Studio',
  local_album: 'Có thể là album trong Studio',
  local_song: 'Có thể là bài đã tải lên Studio',
  isrc: 'Trùng mã ISRC',
}

function ReviewBox({ reviews, onChange }: { reviews: Review[]; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState<number | null>(null)
  const resolve = async (r: Review, action: 'link' | 'dismiss', target?: string) => {
    setBusy(r.id)
    const { error } = await supabase!.rpc('music_resolve_review', { p_id: r.id, p_action: action, p_target: target ?? null })
    setBusy(null)
    if (error) return toast(`Không lưu được: ${error.message}`)
    toast(action === 'link' ? 'Đã liên kết' : 'Đã bỏ qua')
    await onChange()
  }
  return (
    <Box
      title={`Cần xác minh (${reviews.length})`}
      hint="Những mục có thể trùng nhưng không chắc chắn. Hệ thống không tự gộp: chọn liên kết nếu đúng là một, hoặc bỏ qua."
    >
      <ul className="divide-y divide-white/[0.06]">
        {reviews.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs text-subdued">
                {KIND_NAMES[r.kind]} • {REASONS[r.reason]}
              </div>
              <a href={`/discover/${r.kind}/${r.entity_id}`} target="_blank" rel="noreferrer" className="font-semibold hover:underline">
                {r.title}
              </a>
              {r.detail && <p className="text-sm text-subdued">{r.detail}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {r.reason !== 'isrc' &&
                r.candidates.map((c) => (
                  <button
                    key={c.id}
                    disabled={busy === r.id}
                    onClick={() => void resolve(r, 'link', c.id)}
                    className="rounded-full bg-white/[0.07] px-3 py-1.5 text-xs font-bold ring-1 ring-white/10 transition hover:bg-white/[0.12] disabled:opacity-50"
                  >
                    Liên kết với “{c.name}”
                  </button>
                ))}
              <button
                disabled={busy === r.id}
                onClick={() => void resolve(r, 'dismiss')}
                className="rounded-full px-3 py-1.5 text-xs font-semibold text-subdued ring-1 ring-white/10 transition hover:text-white disabled:opacity-50"
              >
                {r.reason === 'isrc' ? 'Đã xem' : 'Không phải, bỏ qua'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Box>
  )
}

// ---------- the catalog itself ----------

type BrowseTab = 'artists' | 'albums' | 'tracks'
interface CatalogRow {
  id: string
  name?: string
  title?: string
  artist_name?: string
  genre?: string | null
  country?: string | null
  followed?: boolean
  local_artist_id?: string | null
  local_album_id?: string | null
  local_song_id?: string | null
  mbid?: string | null
  isrc?: string | null
  kind?: string
  release_date?: string | null
  version?: Version
  tracks_synced_at?: string | null
  created_at: string
}
const PAGE = 25

function CatalogBrowser() {
  const [tab, setTab] = useState<BrowseTab>('artists')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const [rows, setRows] = useState<CatalogRow[] | null>(null)
  const [total, setTotal] = useState(0)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let live = true
    const table = tab === 'artists' ? 'music_artists' : tab === 'albums' ? 'music_albums' : 'music_tracks'
    const needle = fold(q)
    let query = supabase!.from(table).select('*', { count: 'exact' })
    if (needle.length >= 2) query = query.ilike('search', `%${needle.replace(/ /g, '%')}%`)
    query = query
      .order('created_at', { ascending: false })
      .order('id')
      .range(page * PAGE, page * PAGE + PAGE - 1)
    void query.then(({ data, count, error }) => {
      if (!live) return
      if (error) {
        setRows([])
        setTotal(0)
        return
      }
      setRows(data as CatalogRow[])
      setTotal(count ?? 0)
    })
    return () => {
      live = false
    }
  }, [tab, q, page, nonce])

  const follow = async (r: CatalogRow) => {
    const { error } = await supabase!.rpc('music_follow', { p_artist: r.id, p_follow: !r.followed })
    if (error) return toast(`Không lưu được: ${error.message}`)
    toast(r.followed ? `Đã bỏ theo dõi ${r.name}` : `Đang theo dõi ${r.name}: sẽ lấy toàn bộ album`)
    setNonce((n) => n + 1)
  }

  const kind = tab === 'artists' ? 'artist' : tab === 'albums' ? 'album' : 'track'
  const pages = Math.max(1, Math.ceil(total / PAGE))
  return (
    <Box
      title="Kho nhạc đã nhập"
      hint="Dữ liệu lấy từ API, mới nhất trước. Tách riêng khỏi bài hát, album, nghệ sĩ bạn tải lên Studio; mục trùng được liên kết (nhãn “Studio”)."
    >
      <div className="flex flex-wrap items-center gap-2">
        {(['artists', 'albums', 'tracks'] as const).map((t) => (
          <button
            key={t}
            onClick={() => {
              setTab(t)
              setPage(0)
              setRows(null)
            }}
            aria-pressed={tab === t}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold ring-1 transition ${
              tab === t ? 'bg-white text-black ring-white' : 'bg-white/[0.05] ring-white/10 hover:bg-white/[0.1]'
            }`}
          >
            {t === 'artists' ? 'Nghệ sĩ' : t === 'albums' ? 'Album' : 'Bài hát'}
          </button>
        ))}
        <label className="relative ml-auto min-w-[200px] flex-1 sm:max-w-xs">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-subdued" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(0)
            }}
            placeholder="Lọc theo tên…"
            className="w-full rounded-full bg-white/[0.06] py-2 pr-3 pl-9 text-sm ring-1 ring-white/10 outline-none focus:ring-white/30"
          />
        </label>
      </div>
      {!rows ? (
        <div className="flex justify-center py-6 text-subdued">
          <Loader2 size={20} className="animate-spin" />
        </div>
      ) : !rows.length ? (
        <p className="text-sm text-subdued">Không có mục nào.</p>
      ) : (
        <ul className="divide-y divide-white/[0.05]">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
              <a
                href={`/discover/${kind}/${r.id}`}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 basis-full truncate font-semibold hover:underline sm:basis-0 sm:flex-1"
              >
                {r.name ?? r.title}
                {r.artist_name && <span className="font-normal text-subdued"> — {r.artist_name}</span>}
              </a>
              <span className="flex flex-wrap items-center gap-1.5 text-xs">
                {r.kind && <Tag>{r.kind}</Tag>}
                {r.version && r.version !== 'original' && <Tag>{VERSION_NAMES[r.version]}</Tag>}
                {r.release_date && <Tag>{r.release_date.slice(0, 4)}</Tag>}
                {r.genre && <Tag>{r.genre}</Tag>}
                {r.country && <Tag>{r.country}</Tag>}
                {(r.local_artist_id || r.local_album_id || r.local_song_id) && <Tag tone="ok">Studio</Tag>}
                {r.mbid && <Tag tone="ok">MusicBrainz</Tag>}
                {r.isrc && <Tag tone="ok">ISRC</Tag>}
                {tab === 'albums' && !r.tracks_synced_at && <Tag tone="wait">Chờ danh sách bài</Tag>}
              </span>
              {tab === 'artists' && (
                <button
                  onClick={() => void follow(r)}
                  aria-pressed={!!r.followed}
                  title={r.followed ? 'Bỏ theo dõi' : 'Theo dõi: lấy toàn bộ album và bản phát hành mới'}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ring-1 transition ${
                    r.followed ? 'bg-accent text-on-accent ring-accent' : 'ring-white/15 hover:bg-white/[0.08]'
                  }`}
                >
                  <Star size={12} fill={r.followed ? 'currentColor' : 'none'} /> {r.followed ? 'Đang theo dõi' : 'Theo dõi'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between text-sm text-subdued">
        <span className="tabular-nums">{total.toLocaleString('vi-VN')} mục</span>
        <span className="flex items-center gap-2">
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            aria-label="Trang trước"
            className="rounded-full p-1.5 transition hover:bg-white/[0.08] disabled:opacity-40"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="tabular-nums">
            {page + 1}/{pages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}
            disabled={page >= pages - 1}
            aria-label="Trang sau"
            className="rounded-full p-1.5 transition hover:bg-white/[0.08] disabled:opacity-40"
          >
            <ChevronRight size={16} />
          </button>
        </span>
      </div>
    </Box>
  )
}

function Tag({ children, tone }: { children: ReactNode; tone?: 'ok' | 'wait' }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 font-semibold ring-1 ring-inset ${
        tone === 'ok'
          ? 'text-emerald-300 ring-emerald-400/30'
          : tone === 'wait'
            ? 'text-sky-200 ring-sky-300/30'
            : 'text-subdued ring-white/12'
      }`}
    >
      {children}
    </span>
  )
}

// ---------- providers, settings, history ----------

const STATUS: Record<Provider['status'], { label: string; icon: ReactNode; cls: string }> = {
  ok: { label: 'Hoạt động', icon: <CheckCircle2 size={14} />, cls: 'text-emerald-300 bg-emerald-400/10' },
  error: { label: 'Lỗi', icon: <XCircle size={14} />, cls: 'text-red-300 bg-red-400/10' },
  not_configured: { label: 'Chưa cấu hình', icon: <AlertTriangle size={14} />, cls: 'text-amber-200 bg-amber-300/10' },
  disabled: { label: 'Tắt', icon: <XCircle size={14} />, cls: 'text-subdued bg-white/[0.06]' },
  idle: { label: 'Chưa chạy', icon: <Clock3 size={14} />, cls: 'text-subdued bg-white/[0.06]' },
}

function ProviderCard({ p }: { p: Provider }) {
  const s = STATUS[p.status] ?? STATUS.idle
  return (
    <div className="rounded-2xl bg-white/[0.035] p-4 ring-1 ring-white/[0.06]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 font-bold">
          <Database size={16} className="shrink-0 text-subdued" />
          <span className="truncate">{p.name}</span>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}>
          {s.icon}
          {s.label}
        </span>
      </div>
      {p.note && <p className="mt-2 text-sm leading-relaxed text-subdued">{p.note}</p>}
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-subdued">
        <dt>Lần chạy gần nhất</dt>
        <dd className="text-right text-white/80">{when(p.last_sync_at)}</dd>
        <dt>Thành công gần nhất</dt>
        <dd className="text-right text-white/80">{when(p.last_success_at)}</dd>
      </dl>
      {p.last_error && <p className="mt-2 rounded-lg bg-red-400/10 px-2.5 py-1.5 text-xs break-words text-red-200">{p.last_error}</p>}
    </div>
  )
}

function SettingsForm({ settings, tasks, onSaved }: { settings: Settings; tasks: Task[]; onSaved: () => Promise<void> }) {
  const [storefronts, setStorefronts] = useState(settings.storefronts)
  const [size, setSize] = useState(settings.chart_size)
  const [mb, setMb] = useState(settings.musicbrainz_per_run)
  const [intervals, setIntervals] = useState<Record<string, number>>(Object.fromEntries(tasks.map((t) => [t.id, t.interval_hours])))
  const [enabled, setEnabled] = useState<Record<string, boolean>>(Object.fromEntries(tasks.map((t) => [t.id, t.enabled])))
  const [saving, setSaving] = useState(false)

  const toggle = (sf: string) =>
    setStorefronts((list) =>
      list.includes(sf) ? list.filter((x) => x !== sf) : [...list, sf].sort((a, b) => (a === 'vn' ? -1 : b === 'vn' ? 1 : 0)),
    )

  const save = async () => {
    setSaving(true)
    const { error } = await supabase!.rpc('music_update_settings', {
      p_storefronts: storefronts,
      p_chart_size: size,
      p_musicbrainz_per_run: mb,
      p_intervals: Object.fromEntries(Object.entries(intervals).map(([k, v]) => [k, String(v)])),
      p_enabled: enabled,
    })
    setSaving(false)
    toast(error ? `Không lưu được: ${error.message}` : 'Đã lưu cài đặt đồng bộ')
    if (!error) await onSaved()
  }

  const select = 'w-full rounded-xl bg-white/[0.06] px-3 py-2.5 text-sm ring-1 ring-white/10 outline-none focus:ring-white/30'
  return (
    <Box title="Cài đặt đồng bộ" hint="Khu vực đầu tiên được ưu tiên (mặc định Việt Nam). Lịch của từng việc chỉnh riêng.">
      <div>
        <div className="mb-2 text-sm font-semibold">Khu vực (Apple Music)</div>
        <div className="flex flex-wrap gap-2">
          {Object.entries(STOREFRONT_NAMES)
            .filter(([k]) => k !== 'global')
            .map(([k, name]) => (
              <button
                key={k}
                onClick={() => toggle(k)}
                aria-pressed={storefronts.includes(k)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 transition ${
                  storefronts.includes(k) ? 'bg-white text-black ring-white' : 'bg-white/[0.05] ring-white/10 hover:bg-white/[0.1]'
                }`}
              >
                {name}
              </button>
            ))}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold">Số bài mỗi bảng xếp hạng</span>
          <select value={size} onChange={(e) => setSize(Number(e.target.value))} className={select}>
            {[25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold">MusicBrainz mỗi lượt (mỗi loại)</span>
          <select value={mb} onChange={(e) => setMb(Number(e.target.value))} className={select}>
            {[0, 10, 20, 40, 60].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'Tắt' : `${n} mục`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {tasks.map((t) => (
          <div key={t.id} className="rounded-2xl bg-white/[0.035] p-3.5 ring-1 ring-white/[0.06]">
            <label className="flex items-center justify-between gap-3 text-sm font-semibold">
              {TASK_INFO[t.id].name}
              <input
                type="checkbox"
                checked={enabled[t.id]}
                onChange={(e) => setEnabled((x) => ({ ...x, [t.id]: e.target.checked }))}
                className="h-4 w-4 accent-[var(--color-accent)]"
                aria-label={`Bật ${TASK_INFO[t.id].name}`}
              />
            </label>
            <select
              value={intervals[t.id]}
              disabled={!enabled[t.id]}
              onChange={(e) => setIntervals((x) => ({ ...x, [t.id]: Number(e.target.value) }))}
              className={`${select} mt-2 disabled:opacity-50`}
              aria-label={`Lịch ${TASK_INFO[t.id].name}`}
            >
              {[...new Set([...INTERVALS, t.interval_hours])]
                .sort((a, b) => a - b)
                .map((h) => (
                  <option key={h} value={h}>
                    {intervalName(h)}
                  </option>
                ))}
            </select>
          </div>
        ))}
      </div>
      <button
        onClick={() => void save()}
        disabled={saving || storefronts.length === 0}
        className="flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black transition enabled:hover:scale-[1.02] disabled:opacity-50"
      >
        {saving && <Loader2 size={15} className="animate-spin" />} Lưu cài đặt
      </button>
    </Box>
  )
}

function RunRow({ r }: { r: Run }) {
  const [open, setOpen] = useState(false)
  const s = RUN_STATUS[r.status]
  const secs = seconds(r)
  const fresh = (r.new_artists ?? 0) + (r.new_albums ?? 0) + (r.new_tracks ?? 0)
  return (
    <li className="py-3">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 text-left text-sm"
        aria-expanded={open}
      >
        <span className="w-28 shrink-0 text-subdued tabular-nums">{when(r.started_at)}</span>
        <span className="min-w-24 font-semibold">{JOB_NAMES[r.job] ?? r.job}</span>
        <span className="text-xs text-subdued">{r.trigger === 'cron' ? 'Tự động' : 'Thủ công'}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>
        <span className="text-subdued tabular-nums">
          {fresh > 0
            ? `mới: ${r.new_artists ?? 0} nghệ sĩ • ${r.new_albums ?? 0} album • ${r.new_tracks ?? 0} bài`
            : `${r.artists} nghệ sĩ • ${r.albums} album • ${r.tracks} bài`}
        </span>
        <span className="ml-auto flex items-center gap-2 text-xs text-subdued tabular-nums">
          {r.api_calls} lần gọi API, {r.cache_hits} từ cache
          {secs !== null ? ` • ${secs} giây` : ''}
          <ChevronDown size={15} className={`transition ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && (
        <div className="mt-2 space-y-1 rounded-xl bg-white/[0.03] p-3 text-xs leading-relaxed">
          <p className="text-subdued">
            Đã lưu {r.artists} nghệ sĩ, {r.albums} album, {r.tracks} bài (mới: {r.new_artists ?? 0}, {r.new_albums ?? 0},{' '}
            {r.new_tracks ?? 0}).
          </p>
          {r.log.map((l, i) => (
            <p key={i} className="text-white/80">
              {l}
            </p>
          ))}
          {r.errors.map((e, i) => (
            <p key={i} className="break-words text-red-200">
              {JOB_NAMES[e.job.split(':')[0]] ?? e.job}
              {e.job.includes(':') ? ` (${e.job.split(':')[1]})` : ''}: {e.message}
            </p>
          ))}
          {!r.log.length && !r.errors.length && <p className="text-subdued">Không có ghi chú.</p>}
        </div>
      )}
    </li>
  )
}

/** What an admin (or the developer) still has to do on Supabase. */
function SetupGuide({ step }: { step: 'sql' | 'upgrade' | 'function' }) {
  const deploy = (
    <>
      Triển khai Edge Function: <code className="rounded bg-white/10 px-1">npx supabase login</code>, rồi{' '}
      <code className="rounded bg-white/10 px-1 break-all">
        npx supabase functions deploy music-sync --project-ref umxeotpvwdpcpoxexgvh --no-verify-jwt
      </code>
      .
    </>
  )
  return (
    <Box
      title={
        step === 'sql'
          ? 'Kho nhạc tự động chưa được cài đặt'
          : step === 'upgrade'
            ? 'Cần cập nhật kho nhạc tự động'
            : 'Chưa có lượt đồng bộ nào'
      }
      hint={
        step === 'upgrade'
          ? 'Phiên bản mới (iTunes Search, MusicBrainz, lịch từng việc, nhập nghệ sĩ) cần chạy lại file SQL và triển khai lại Edge Function. Dữ liệu đã có được giữ nguyên.'
          : step === 'sql'
            ? 'Làm một lần trên Supabase. Không cần khóa API nào.'
            : 'Nếu bấm đồng bộ mà không thấy lượt nào chạy sau 1 phút, kiểm tra bước 2.'
      }
    >
      <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-white/85">
        <li className={step === 'function' ? 'text-subdued line-through' : ''}>
          Supabase → SQL Editor: chạy toàn bộ file <code className="rounded bg-white/10 px-1">supabase/music-catalog.sql</code> (sau{' '}
          <code className="rounded bg-white/10 px-1">setup.sql</code>). Chạy lại nhiều lần vẫn an toàn; không xóa dữ liệu Studio.
        </li>
        <li>{deploy}</li>
        <li>Quay lại đây, bấm "Đồng bộ tất cả".</li>
      </ol>
    </Box>
  )
}
