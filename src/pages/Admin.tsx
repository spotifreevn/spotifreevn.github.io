import {
  BadgeCheck,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  Disc3,
  Headphones,
  ImagePlus,
  Loader2,
  LogOut,
  Mic2,
  Music2,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { BarChart3, FileSearch, Timer } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router'
import { ConfirmHost, confirmDialog } from '../components/ConfirmDialog'
import { Logo } from '../components/Logo'
import { Toast } from '../components/Overlays'
import { VN_GENRES } from '../data/catalog'
import { signIn, signOut, useAuth } from '../store/auth'
import { toast } from '../store/ui'
import { featNames, isFeatured, joinNames, splitFeat, splitNames, withFeat } from '../lib/names'
import { supabase, type DbAlbum, type DbArtist, type DbSong, type DbSongArtist } from '../lib/supabase'
import { AnalysisPanel, analyseAndStore } from './StudioAnalysis'
import { GenreAutoPanel, GenresInput } from './StudioGenres'
import { autoGenres, songGenres } from '../lib/genreAuto'
import { parseLyrics } from '../lib/lyrics'
import { findLyrics, SAME_LENGTH, type FoundLyrics } from '../lib/lyricsLookup'
import { formatTime, LyricsPreview, LyricsSync, SmallButton } from './StudioLyricsSync'
import { BulkImport } from './StudioBulk'
import { ArtistAutoFill, ArtistLookup, type Looked } from './StudioArtists'
import { LyricsLibraryPanel } from './StudioLyricsBulk'
import { MfaChallenge, MfaReminder, SecurityPanel, useAssurance, type Assurance } from './StudioSecurity'
import { StatsPanel } from './StudioStats'
import { audioDuration, ensureArtist, ensureReleaseOwner, findArtist, uploadFile } from '../lib/studio'
import { viError } from '../lib/errors'

// ---------- helpers ----------

/** How many real artists a combined "A, B, C" artist stands for (0 when it's one artist). */
function groupSize(lists: Lists, a: DbArtist) {
  const names = splitNames(a.name)
  const known = new Set(lists.artists.filter((x) => x.id !== a.id).map((x) => x.name.trim().toLowerCase()))
  return names.length > 1 && names.every((n) => known.has(n.toLowerCase())) ? names.length : 0
}

/**
 * The combined "A, B, C" artist a shared release is saved under. It's only how the
 * database stores "this release belongs to A, B and C": Studio never lists it.
 */
function isStandIn(lists: Lists, a: DbArtist) {
  return groupSize(lists, a) > 0 && !lists.links.some((l) => l.artist_id === a.id)
}

/** Artists to show and suggest in Studio: real artists only. */
const realArtists = (lists: Lists) => lists.artists.filter((a) => !isStandIn(lists, a))

/** The titles of each artist's songs (theirs or featuring them), to recognise who they are. */
function songTitles(lists: Lists) {
  const title = new Map(lists.songs.map((s) => [s.id, s.title]))
  const of = new Map<string, string[]>()
  for (const l of [...lists.links].sort((a, b) => a.position - b.position)) {
    const t = title.get(l.song_id)
    if (t) of.set(l.artist_id, [...(of.get(l.artist_id) ?? []), t])
  }
  return (id: string) => of.get(id) ?? []
}

/** The real main artists of a release: its owner, or each artist of a shared release (not "feat." guests). */
function releaseArtistIds(lists: Lists, album: DbAlbum) {
  const owner = lists.artists.find((a) => a.id === album.artist_id)
  if (!owner || !isStandIn(lists, owner)) return [album.artist_id]
  const idOf = new Map(lists.artists.map((a) => [a.name.trim().toLowerCase(), a.id]))
  const names = splitNames(owner.name)
  const main = names.filter((n) => !isFeatured(album.title, n))
  return (main.length ? main : names).map((n) => idOf.get(n.toLowerCase())).filter((x): x is string => !!x)
}

/**
 * A combined "A, B" artist left with nothing (its release now belongs to other
 * artists) is deleted, so it doesn't linger in Studio. Real artists are never touched.
 */
async function dropUnusedStandIn(lists: Lists, id: string, movedAlbumId: string) {
  const a = lists.artists.find((x) => x.id === id)
  if (!a || !groupSize(lists, a) || a.image_path || a.banner_path) return
  if (lists.albums.some((al) => al.artist_id === id && al.id !== movedAlbumId) || lists.links.some((l) => l.artist_id === id)) return
  await supabase!.from('artists').delete().eq('id', id)
}

/** Featured guests typed in their own field, minus anyone already a main artist. */
function guestsOf(main: string, guests: string) {
  const mains = new Set(splitNames(main).map((n) => n.toLowerCase()))
  return splitNames(guests).filter((n) => !mains.has(n.toLowerCase()))
}

/** Errors from columns added later (cover photo, bio, release type…) explained. */
function schemaError(message: string) {
  return /column|schema cache/i.test(message) && /banner|bio|verified|type/i.test(message)
    ? 'Cơ sở dữ liệu chưa cập nhật: mở Supabase → SQL Editor, dán lại toàn bộ file supabase/setup.sql rồi bấm Run, sau đó thử lại.'
    : viError(message)
}

const RELEASE_TYPES = ['Album', 'EP', 'Đĩa đơn'] as const
type ReleaseType = (typeof RELEASE_TYPES)[number]
const asReleaseType = (t: string | null | undefined): ReleaseType =>
  RELEASE_TYPES.includes(t as ReleaseType) ? (t as ReleaseType) : 'Album'

/** Length of an audio file in seconds, read in the browser before uploading. */
const fmtSize = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

// ---------- page ----------

/**
 * Admin page (/admin), the Studio: only for admin accounts (who can also use the
 * music app). Listener accounts that open it are sent back to the app.
 */
export default function AdminPage() {
  const { ready, user, isAdmin, adminChecked } = useAuth()
  const navigate = useNavigate()
  /** Signed in with the Studio form (not already signed in as a listener). */
  const [viaStudio, setViaStudio] = useState(false)
  const [denied, setDenied] = useState(false)

  useEffect(() => {
    if (!user || !adminChecked || isAdmin) return
    if (viaStudio) {
      // A listener account tried the Studio sign-in: not allowed here.
      setViaStudio(false)
      setDenied(true)
      void signOut()
    } else {
      toast('Trang quản trị chỉ dành cho tài khoản quản trị viên.')
      navigate('/', { replace: true })
    }
  }, [user, adminChecked, isAdmin, viaStudio, navigate])

  useEffect(() => {
    document.title = 'Spotifree Studio'
    return () => {
      document.title = 'Spotifree – Nghe nhạc miễn phí'
    }
  }, [])

  const admin = !!user && adminChecked && isAdmin
  const assurance = useAssurance()
  // 2FA on for this account but not passed in this sign-in: ask for the code first.
  const needsCode = !!assurance && assurance.next === 'aal2' && assurance.current !== 'aal2'

  return (
    <div className="admin-bg scroll-area h-full overflow-y-auto bg-canvas">
      <ConfirmHost />
      <Toast />
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-canvas/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-4 px-4 md:px-8">
          <Link to="/admin" aria-label="Spotifree Studio" className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            {/* Phones: just the mark, so "Nghe nhạc" and the account fit beside it. */}
            <span className="sm:hidden">
              <Logo withText={false} />
            </span>
            <span className="hidden sm:block">
              <Logo />
            </span>
            <span className="rounded-md bg-gradient-to-r from-accent/20 to-accent-2/20 px-2 py-1 text-[11px] font-extrabold tracking-[0.12em] text-accent uppercase ring-1 ring-accent/30">
              Studio
            </span>
          </Link>
          {admin && (
            <div className="flex min-w-0 items-center gap-2">
              <Link
                to="/"
                aria-label="Mở trang nghe nhạc"
                title="Mở trang nghe nhạc"
                className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 py-2 text-sm font-semibold text-white/85 ring-1 ring-white/10 transition hover:bg-white/10 hover:text-white md:bg-transparent md:text-subdued md:ring-0"
              >
                <Headphones size={15} />
                <span className="max-[359px]:hidden md:hidden">Nghe nhạc</span>
                <span className="hidden md:inline">Mở trang nghe nhạc</span>
              </Link>
              <div className="flex min-w-0 items-center gap-2.5 rounded-full bg-white/[0.06] py-1 pr-1 pl-1 ring-1 ring-white/10">
                <span className="bg-brand flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-black text-on-accent uppercase">
                  {user.email?.[0] ?? 'A'}
                </span>
                <span className="hidden max-w-[220px] min-w-0 truncate text-sm font-medium sm:block" title={user.email}>
                  {user.email}
                </span>
                <span className="hidden rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-bold text-accent md:block">
                  Quản trị viên
                </span>
                <button
                  onClick={() => void signOut()}
                  aria-label="Đăng xuất"
                  title="Đăng xuất"
                  className="flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-subdued transition hover:bg-white/10 hover:text-white"
                >
                  <LogOut size={15} /> <span className="hidden lg:inline">Đăng xuất</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </header>
      <div className="mx-auto max-w-[1400px] px-4 pt-8 pb-16 md:px-8">
        {!supabase ? (
          <Notice title="Chưa kết nối Supabase">
            Trang quản trị cần một dự án Supabase để lưu tài khoản, bài hát và file nhạc. Làm theo hướng dẫn trong{' '}
            <code className="rounded bg-white/10 px-1.5 py-0.5">supabase/setup.sql</code> rồi đặt{' '}
            <code className="rounded bg-white/10 px-1.5 py-0.5">VITE_SUPABASE_URL</code> và{' '}
            <code className="rounded bg-white/10 px-1.5 py-0.5">VITE_SUPABASE_ANON_KEY</code>.
          </Notice>
        ) : !ready ? (
          <Spinner />
        ) : !user ? (
          <LoginForm
            denied={denied}
            onAttempt={() => {
              setDenied(false)
              setViaStudio(true)
            }}
          />
        ) : !admin || !assurance ? (
          <Spinner />
        ) : needsCode ? (
          <MfaChallenge onDone={assurance.refresh} />
        ) : (
          <Dashboard assurance={assurance} />
        )}
      </div>
    </div>
  )
}

function LoginForm({ denied, onAttempt }: { denied: boolean; onAttempt: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    onAttempt()
    try {
      await signIn(email, password)
    } catch (err) {
      setError(viError(err))
    }
    setBusy(false)
  }

  const message = error || (denied ? 'Tài khoản này là tài khoản nghe nhạc, không có quyền quản trị.' : '')

  return (
    <form onSubmit={submit} className="mx-auto mt-6 max-w-[400px] rounded-[28px] bg-surface/80 p-7 ring-1 ring-white/10 md:mt-12 md:p-9">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
        <ShieldCheck size={24} />
      </span>
      <h1 className="mt-5 text-2xl font-black tracking-tight">Đăng nhập Studio</h1>
      <p className="mt-1 mb-7 text-sm leading-relaxed text-subdued">
        Khu vực quản lý nhạc, chỉ dành cho quản trị viên Spotifree. Tài khoản nghe nhạc thông thường không đăng nhập được ở đây.
      </p>
      <Field label="Email">
        <input
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputCls}
        />
      </Field>
      <div className="h-4" />
      <Field label="Mật khẩu">
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputCls}
        />
      </Field>
      {message && (
        <p role="alert" className="mt-4 rounded-xl bg-red-500/15 px-3.5 py-2.5 text-sm text-red-200">
          {message}
        </p>
      )}
      <button disabled={busy} className={primaryBtn + ' mt-6 w-full'}>
        {busy && <Loader2 size={18} className="animate-spin" />} Đăng nhập
      </button>
      <p className="mt-6 text-center text-sm text-subdued">
        Bạn muốn nghe nhạc?{' '}
        <Link to="/" className="font-bold text-white hover:text-accent hover:underline">
          Về Spotifree
        </Link>
      </p>
    </form>
  )
}

// ---------- dashboard ----------

interface Lists {
  artists: DbArtist[]
  albums: DbAlbum[]
  songs: (DbSong & { performers: string })[]
  links: DbSongArtist[]
}

function Dashboard({ assurance }: { assurance: Assurance }) {
  const [tab, setTab] = useState<'song' | 'album' | 'artist' | 'stats' | 'security'>('song')
  const [lists, setLists] = useState<Lists>({ artists: [], albums: [], songs: [], links: [] })
  const [loaded, setLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const titlesOf = useMemo(() => songTitles(lists), [lists])

  const refresh = useCallback(async () => {
    const db = supabase!
    const [a, al, s, sa] = await Promise.all([
      db.from('artists').select('*').order('name'),
      db.from('albums').select('*').order('created_at', { ascending: false }),
      db.from('songs').select('*').order('created_at', { ascending: false }).limit(2000),
      db.from('song_artists').select('*'),
    ])
    const artists = (a.data ?? []) as DbArtist[]
    const name = new Map(artists.map((x) => [x.id, x.name]))
    const links = (sa.data ?? []) as DbSongArtist[]
    const songs = ((s.data ?? []) as DbSong[]).map((song) => ({
      ...song,
      performers: links
        .filter((l) => l.song_id === song.id)
        .sort((x, y) => x.position - y.position)
        .map((l) => name.get(l.artist_id))
        .join(', '),
    }))
    setLists({ artists, albums: (al.data ?? []) as DbAlbum[], songs, links })
  }, [])

  useEffect(() => {
    void refresh().finally(() => setLoaded(true))
  }, [refresh])

  const reload = async () => {
    setRefreshing(true)
    await refresh()
    setRefreshing(false)
  }
  const plays = lists.songs.reduce((n, s) => n + (s.plays ?? 0), 0)
  const stats: { key: typeof tab | null; label: string; value: number; icon: ReactNode; tint: string }[] = [
    { key: 'song', label: 'Bài hát', value: lists.songs.length, icon: <Music2 size={20} />, tint: 'var(--color-accent)' },
    { key: 'album', label: 'Album', value: lists.albums.length, icon: <Disc3 size={20} />, tint: 'var(--color-accent-2)' },
    { key: 'artist', label: 'Nghệ sĩ', value: realArtists(lists).length, icon: <Mic2 size={20} />, tint: 'var(--color-violet)' },
    { key: 'stats', label: 'Lượt nghe', value: plays, icon: <Headphones size={20} />, tint: 'var(--color-jade)' },
  ]

  return (
    <>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.14em] text-accent uppercase">Spotifree Studio</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight md:text-4xl">Quản lý thư viện nhạc</h1>
          <p className="mt-1.5 text-sm text-subdued">
            Thêm, sửa và xóa bài hát, album, nghệ sĩ. Thay đổi hiện trên trang nghe nhạc sau khi tải lại (F5).
          </p>
        </div>
        <button
          onClick={reload}
          disabled={refreshing}
          className="flex items-center gap-2 rounded-full bg-white/[0.06] px-4 py-2.5 text-sm font-semibold ring-1 ring-white/10 transition hover:bg-white/10 disabled:opacity-60"
        >
          <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} /> Làm mới
        </button>
      </div>

      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {stats.map((s) => {
          const body = (
            <>
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                style={{ background: `color-mix(in srgb, ${s.tint} 16%, transparent)`, color: s.tint }}
              >
                {s.icon}
              </span>
              <span className="min-w-0 text-left">
                <span className="block text-[13px] font-medium text-subdued">{s.label}</span>
                <span className="block text-2xl font-black tracking-tight tabular-nums">
                  {loaded ? (
                    s.value.toLocaleString('vi-VN')
                  ) : (
                    <span className="inline-block h-6 w-12 animate-pulse rounded-md bg-white/10 align-middle" />
                  )}
                </span>
              </span>
            </>
          )
          const cls = 'relative flex items-center gap-3.5 overflow-hidden rounded-2xl bg-surface/80 p-4 ring-1 ring-white/[0.08] transition'
          return s.key ? (
            <button
              key={s.label}
              onClick={() => setTab(s.key!)}
              className={`${cls} hover:bg-elevated hover:ring-white/15 ${tab === s.key ? 'ring-white/25' : ''}`}
              aria-label={`${s.label}: ${s.value}. Mở mục ${s.label}`}
            >
              {tab === s.key && <span className="absolute inset-x-0 top-0 h-0.5" style={{ background: s.tint }} />}
              {body}
            </button>
          ) : (
            <div key={s.label} className={cls}>
              {body}
            </div>
          )
        })}
      </div>

      {assurance.next !== 'aal2' && tab !== 'security' && <MfaReminder onOpen={() => setTab('security')} />}
      {loaded && <AnalysisPanel songs={lists.songs} onDone={refresh} />}
      {loaded && <LyricsLibraryPanel songs={lists.songs} onDone={refresh} />}
      {loaded && <GenreAutoPanel songs={lists.songs} onDone={refresh} />}

      <div role="tablist" className="mb-6 grid grid-cols-2 gap-1 rounded-2xl bg-surface/80 p-1 ring-1 ring-white/[0.08] sm:flex sm:w-fit">
        <TabButton active={tab === 'song'} onClick={() => setTab('song')} icon={<Music2 size={17} />} count={lists.songs.length}>
          Bài hát
        </TabButton>
        <TabButton active={tab === 'album'} onClick={() => setTab('album')} icon={<Disc3 size={17} />} count={lists.albums.length}>
          Album
        </TabButton>
        <TabButton active={tab === 'artist'} onClick={() => setTab('artist')} icon={<Mic2 size={17} />} count={realArtists(lists).length}>
          Nghệ sĩ
        </TabButton>
        <TabButton active={tab === 'stats'} onClick={() => setTab('stats')} icon={<BarChart3 size={17} />}>
          Thống kê
        </TabButton>
        <TabButton active={tab === 'security'} onClick={() => setTab('security')} icon={<ShieldCheck size={17} />}>
          Bảo mật
        </TabButton>
      </div>
      {tab === 'security' ? (
        <SecurityPanel assurance={assurance} />
      ) : tab === 'stats' ? (
        <StatsPanel songs={lists.songs} artists={lists.artists} />
      ) : tab === 'song' ? (
        <>
          <BulkImport artists={lists.artists} albums={lists.albums} songs={lists.songs} onSaved={refresh} />
          <SongForm lists={lists} onSaved={refresh} />
        </>
      ) : tab === 'album' ? (
        <AlbumForm lists={lists} onSaved={refresh} />
      ) : (
        <>
          <ArtistAutoFill artists={realArtists(lists)} titlesOf={titlesOf} onSaved={refresh} />
          <ArtistForm lists={lists} onSaved={refresh} />
        </>
      )}
    </>
  )
}

/** Form on the left, the list of what's been added on the right (stays in view while scrolling). */
const workspaceCls = 'grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'

// ---------- add a song ----------

type AlbumMode = 'none' | 'existing' | 'new'

function SongForm({ lists, onSaved }: { lists: Lists; onSaved: () => Promise<void> }) {
  const [title, setTitle] = useState('')
  const [audio, setAudio] = useState<File | null>(null)
  const [duration, setDuration] = useState<number | null>(null)
  const [cover, setCover] = useState<File | null>(null)
  const [year, setYear] = useState('')
  const [genres, setGenres] = useState<string[]>([])
  /** select('*') returns the column once setup.sql has added it. */
  const hasGenres = lists.songs.some((s) => 'genres' in s)
  const [names, setNames] = useState('')
  const [guests, setGuests] = useState('')
  const [albumMode, setAlbumMode] = useState<AlbumMode>('none')
  const [albumId, setAlbumId] = useState('')
  const [newAlbumTitle, setNewAlbumTitle] = useState('')
  const [newAlbumOwner, setNewAlbumOwner] = useState('')
  const [newAlbumCover, setNewAlbumCover] = useState<File | null>(null)
  const [newAlbumYear, setNewAlbumYear] = useState('')
  const [status, setStatus] = useState<{ busy: boolean; msg: string; ok?: boolean }>({ busy: false, msg: '' })
  const [formKey, setFormKey] = useState(0)

  // Main artists, then featured guests: everyone performing the song, in order.
  const main = useMemo(() => splitNames(names), [names])
  const featured = useMemo(() => guestsOf(names, guests), [names, guests])
  const performers = useMemo(() => [...main, ...featured], [main, featured])
  const owner = main.includes(newAlbumOwner) ? newAlbumOwner : (main[0] ?? '')
  const artistName = new Map(lists.artists.map((a) => [a.id, a.name]))

  const pickAudio = async (f: File | null) => {
    setAudio(f)
    setDuration(f ? await audioDuration(f) : null)
    if (f && !title)
      setTitle(
        f.name
          .replace(/\.[^.]+$/, '')
          .replace(/[_-]+/g, ' ')
          .trim(),
      )
  }

  const reset = () => {
    setTitle('')
    setAudio(null)
    setDuration(null)
    setCover(null)
    setYear('')
    setGenres([])
    setNames('')
    setGuests('')
    setAlbumMode('none')
    setAlbumId('')
    setNewAlbumTitle('')
    setNewAlbumOwner('')
    setNewAlbumCover(null)
    setNewAlbumYear('')
    setFormKey((k) => k + 1)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!audio) return setStatus({ busy: false, msg: 'Chọn file nhạc (MP3).', ok: false })
    if (!main.length) return setStatus({ busy: false, msg: 'Nhập ít nhất một nghệ sĩ chính.', ok: false })
    if (albumMode === 'existing' && !albumId) return setStatus({ busy: false, msg: 'Chọn album.', ok: false })
    if (albumMode === 'new' && !newAlbumTitle.trim()) return setStatus({ busy: false, msg: 'Nhập tên album mới.', ok: false })
    if (audio.size > 50 * 1024 * 1024) return setStatus({ busy: false, msg: 'File nhạc lớn hơn 50 MB.', ok: false })

    const db = supabase!
    // Files uploaded so far, removed again if saving fails.
    const uploaded: { bucket: 'audio' | 'images'; path: string }[] = []
    const upload = async (bucket: 'audio' | 'images', f: File) => {
      const res = await uploadFile(bucket, f)
      uploaded.push({ bucket, path: res.path })
      return res
    }
    let saved = false
    let newAlbumId: string | null = null
    const songTitle = featured.length ? withFeat(title, featured) : title.trim()
    try {
      // Artists first: a problem there shouldn't cost a 50 MB upload.
      setStatus({ busy: true, msg: 'Đang kiểm tra nghệ sĩ…' })
      const performerIds: string[] = []
      for (const name of performers) performerIds.push(await ensureArtist(name))

      setStatus({ busy: true, msg: 'Đang tải file nhạc lên…' })
      const audioFile = await upload('audio', audio)
      let coverFile: { path: string; url: string } | null = null
      if (cover) {
        setStatus({ busy: true, msg: 'Đang tải ảnh bài hát…' })
        coverFile = await upload('images', cover)
      }

      setStatus({ busy: true, msg: 'Đang lưu thông tin…' })
      let album: string | null = null
      if (albumMode === 'existing') album = albumId
      if (albumMode === 'new') {
        const ownerId = performerIds[performers.indexOf(owner)] ?? (await ensureArtist(owner))
        const albumCover = newAlbumCover ? await upload('images', newAlbumCover) : null
        const made = await db
          .from('albums')
          .insert({
            title: newAlbumTitle.trim(),
            artist_id: ownerId,
            cover_url: albumCover?.url ?? coverFile?.url ?? null,
            cover_path: albumCover?.path ?? null,
            year: Number(newAlbumYear) || Number(year) || null,
            genre: genres[0] ?? null,
          })
          .select('id')
          .single()
        if (made.error) throw new Error(made.error.message)
        album = newAlbumId = made.data.id
      }

      const song = await db
        .from('songs')
        .insert({
          title: songTitle,
          album_id: album,
          audio_url: audioFile.url,
          audio_path: audioFile.path,
          cover_url: coverFile?.url ?? null,
          cover_path: coverFile?.path ?? null,
          duration,
          year: Number(year) || null,
          genre: genres[0] ?? null,
          ...(hasGenres ? { genres: genres.length ? genres : null } : {}),
        })
        .select('id')
        .single()
      if (song.error) throw new Error(song.error.message)
      const links = await db
        .from('song_artists')
        .insert(performerIds.map((artist_id, position) => ({ song_id: song.data.id, artist_id, position })))
      if (links.error) {
        await db.from('songs').delete().eq('id', song.data.id)
        throw new Error(links.error.message)
      }
      saved = true
      // Tempo, key and energy for Hòa trộn thông minh, from the file already here (no download).
      void analyseAndStore(song.data.id, audio)
      // Its genres, by the AI (when it's set up), added to the ones chosen here.
      if (hasGenres) autoGenres([song.data.id])

      setStatus({ busy: false, msg: `Đã thêm "${songTitle}".`, ok: true })
      reset()
      await onSaved()
    } catch (err) {
      setStatus({ busy: false, msg: viError(err), ok: false })
      if (!saved) {
        // Don't leave half a song behind: the new album and the uploaded files.
        if (newAlbumId) await db.from('albums').delete().eq('id', newAlbumId)
        for (const bucket of ['audio', 'images'] as const) {
          const paths = uploaded.filter((u) => u.bucket === bucket).map((u) => u.path)
          if (paths.length) await db.storage.from(bucket).remove(paths)
        }
      }
    }
  }

  return (
    <div className={workspaceCls}>
      <form key={formKey} onSubmit={submit} className="space-y-6">
        <Section title="Bài hát">
          <Field label="Tên bài hát" required>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={inputCls}
              placeholder="Ví dụ: Em Của Ngày Hôm Qua"
            />
          </Field>
          <FilePick
            label="File nhạc"
            required
            accept="audio/*,.mp3"
            icon={<Upload size={20} />}
            file={audio}
            hint={audio ? `${fmtSize(audio.size)}${duration ? ` • ${fmtTime(duration)}` : ''}` : 'MP3, tối đa 50 MB'}
            onPick={pickAudio}
          />
          <FilePick
            label="Hình bài hát"
            accept="image/*"
            image
            icon={<ImagePlus size={20} />}
            file={cover}
            hint="JPG / PNG / WebP, hình vuông đẹp nhất"
            onPick={setCover}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Năm phát hành">
              <input
                type="number"
                min={1900}
                max={2100}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className={inputCls}
                placeholder="2024"
              />
            </Field>
            <Field label="Thể loại">
              <GenresInput value={genres} onChange={setGenres} />
            </Field>
          </div>
        </Section>

        <Section title="Nghệ sĩ thể hiện" hint="Ca sĩ, nhóm nhạc hay ban nhạc đều nhập ở đây. Nhiều nghệ sĩ thì cách nhau bằng dấu phẩy.">
          <CreditsFields
            title={title}
            main={names}
            guests={guests}
            onMain={setNames}
            onGuests={setGuests}
            artists={realArtists(lists)}
            song
          />
        </Section>

        <Section title="Album">
          <div role="radiogroup" className="grid gap-2 sm:grid-cols-3">
            {(
              [
                ['none', 'Không có (đĩa đơn)'],
                ['existing', 'Album đã có'],
                ['new', 'Tạo album mới'],
              ] as [AlbumMode, string][]
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={albumMode === mode}
                onClick={() => setAlbumMode(mode)}
                className={`rounded-xl px-3 py-2.5 text-sm font-semibold ring-1 transition ${
                  albumMode === mode ? 'bg-accent text-black ring-accent' : 'bg-elevated ring-white/10 hover:ring-white/25'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {albumMode === 'existing' && (
            <Field label="Chọn album" required>
              <select value={albumId} onChange={(e) => setAlbumId(e.target.value)} className={inputCls}>
                <option value="">— Chọn album —</option>
                {lists.albums.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} — {artistName.get(a.artist_id) ?? ''}
                    {a.year ? ` (${a.year})` : ''}
                  </option>
                ))}
              </select>
            </Field>
          )}

          {albumMode === 'new' && (
            <>
              <Field label="Tên album" required>
                <input value={newAlbumTitle} onChange={(e) => setNewAlbumTitle(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Album của" hint="Một trong các nghệ sĩ chính đã nhập ở trên">
                <select value={owner} onChange={(e) => setNewAlbumOwner(e.target.value)} className={inputCls} disabled={!main.length}>
                  {!main.length && <option value="">— Nhập nghệ sĩ trước —</option>}
                  {main.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              <FilePick
                label="Hình album"
                accept="image/*"
                image
                icon={<ImagePlus size={20} />}
                file={newAlbumCover}
                hint="Bỏ trống thì dùng hình bài hát"
                onPick={setNewAlbumCover}
              />
              <Field label="Năm phát hành album">
                <input
                  type="number"
                  min={1900}
                  max={2100}
                  value={newAlbumYear}
                  onChange={(e) => setNewAlbumYear(e.target.value)}
                  className={inputCls}
                  placeholder={year || '2024'}
                />
              </Field>
            </>
          )}
        </Section>

        <SubmitBar status={status} label="Thêm bài hát" />
      </form>

      <RecentSongs lists={lists} onDeleted={onSaved} />
    </div>
  )
}

// ---------- add an album ----------

function AlbumForm({ lists, onSaved }: { lists: Lists; onSaved: () => Promise<void> }) {
  const [title, setTitle] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [guests, setGuests] = useState('')
  const [cover, setCover] = useState<File | null>(null)
  const [year, setYear] = useState('')
  const [genre, setGenre] = useState('')
  const [type, setType] = useState<ReleaseType>('Album')
  const [status, setStatus] = useState<{ busy: boolean; msg: string; ok?: boolean }>({ busy: false, msg: '' })
  const [formKey, setFormKey] = useState(0)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!cover) return setStatus({ busy: false, msg: 'Chọn hình album.', ok: false })
    try {
      setStatus({ busy: true, msg: 'Đang tải hình album…' })
      const img = await uploadFile('images', cover)
      setStatus({ busy: true, msg: 'Đang lưu album…' })
      const artistId = await ensureReleaseOwner(ownerName)
      const featured = guestsOf(ownerName, guests)
      const albumTitle = featured.length ? withFeat(title, featured) : title.trim()
      const { error } = await supabase!.from('albums').insert({
        title: albumTitle,
        artist_id: artistId,
        cover_url: img.url,
        cover_path: img.path,
        year: Number(year) || null,
        genre: genre || null,
        // 'Album' is the database default: leave it out so older databases still work.
        ...(type !== 'Album' ? { type } : {}),
      })
      if (error) throw new Error(schemaError(error.message))
      setStatus({ busy: false, msg: `Đã thêm album "${albumTitle}". Giờ có thể chọn album này khi thêm bài hát.`, ok: true })
      setTitle('')
      setOwnerName('')
      setGuests('')
      setCover(null)
      setYear('')
      setGenre('')
      setType('Album')
      setFormKey((k) => k + 1)
      await onSaved()
    } catch (err) {
      setStatus({ busy: false, msg: viError(err), ok: false })
    }
  }

  return (
    <div className={workspaceCls}>
      <form key={formKey} onSubmit={submit} className="space-y-6">
        <Section title="Album">
          <Field label="Tên album" required>
            <input required value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="Ví dụ: m-tp M-TP" />
          </Field>
          <CreditsFields
            title={title}
            main={ownerName}
            guests={guests}
            onMain={setOwnerName}
            onGuests={setGuests}
            artists={realArtists(lists)}
            mainHint="Nhiều nghệ sĩ cùng phát hành: cách nhau bằng dấu phẩy, ví dụ Wala, Thắng"
          />
          <Field label="Loại bản phát hành" hint="Hiện trong mục Danh sách đĩa nhạc của nghệ sĩ.">
            <ReleaseTypeSelect value={type} onChange={setType} />
          </Field>
          <FilePick
            label="Hình album"
            required
            accept="image/*"
            image
            icon={<ImagePlus size={20} />}
            file={cover}
            hint="JPG / PNG / WebP, hình vuông đẹp nhất"
            onPick={setCover}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Năm phát hành">
              <input
                type="number"
                min={1900}
                max={2100}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className={inputCls}
                placeholder="2024"
              />
            </Field>
            <Field label="Thể loại">
              <GenreSelect value={genre} onChange={setGenre} />
            </Field>
          </div>
        </Section>
        <SubmitBar status={status} label="Thêm album" />
      </form>

      <RecentAlbums lists={lists} onDeleted={onSaved} />
    </div>
  )
}

// ---------- add an artist ----------

function ArtistForm({ lists, onSaved }: { lists: Lists; onSaved: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [image, setImage] = useState<File | null>(null)
  const [banner, setBanner] = useState<File | null>(null)
  const [bio, setBio] = useState('')
  const [verified, setVerified] = useState(false)
  const [status, setStatus] = useState<{ busy: boolean; msg: string; ok?: boolean }>({ busy: false, msg: '' })
  const [formKey, setFormKey] = useState(0)
  const existing = lists.artists.find((a) => a.name.toLowerCase() === name.trim().toLowerCase())

  // "Có phải nghệ sĩ này?": fills what's still empty (for an artist already added, what they don't have yet).
  const fillIn = (x: Looked) => {
    const got: string[] = []
    // A new artist takes their name as written on Spotify ("mck" → "RPT MCK").
    if (!existing && x.name && x.name !== name.trim()) {
      setName(x.name)
      got.push('tên')
    }
    if (x.image && !image && !existing?.image_url) {
      setImage(x.image)
      got.push('ảnh đại diện')
    }
    if (x.banner && !banner && !existing?.banner_url) {
      setBanner(x.banner)
      got.push('ảnh bìa')
    }
    if (x.bio && !bio.trim() && !existing?.bio?.trim()) {
      setBio(x.bio)
      got.push('giới thiệu')
    }
    if (got.length && !existing?.verified) setVerified(true)
    return got
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!image && !existing) return setStatus({ busy: false, msg: 'Chọn hình nghệ sĩ.', ok: false })
    if ([image, banner].some((x) => x && x.size > 10 * 1024 * 1024))
      return setStatus({ busy: false, msg: 'Hình lớn hơn 10 MB.', ok: false })
    const db = supabase!
    const up = uploads()
    try {
      setStatus({ busy: true, msg: 'Đang tải hình lên…' })
      const img = image ? await up.put('images', image) : null
      const ban = banner ? await up.put('images', banner) : null
      setStatus({ busy: true, msg: 'Đang lưu nghệ sĩ…' })
      // Only send what was filled in, so a database without the newer columns still works.
      const fields = {
        ...(img ? { image_url: img.url, image_path: img.path } : {}),
        ...(ban ? { banner_url: ban.url, banner_path: ban.path } : {}),
        ...(bio.trim() ? { bio: bio.trim() } : {}),
        ...(verified ? { verified: true } : {}),
      }
      const found = await findArtist(n)
      if (found) {
        // Already added (e.g. with a song): update what was filled in.
        if (!Object.keys(fields).length) throw new Error(`"${found.name}" đã có. Chọn hình, ảnh bìa hoặc nhập giới thiệu để cập nhật.`)
        const { error } = await db.from('artists').update(fields).eq('id', found.id)
        if (error) throw new Error(schemaError(error.message))
        await removeFiles([
          { bucket: 'images', path: img ? found.image_path : null },
          { bucket: 'images', path: ban ? found.banner_path : null },
        ])
        setStatus({ busy: false, msg: `Đã cập nhật "${found.name}".`, ok: true })
      } else {
        const { error } = await db.from('artists').insert({ name: n, ...fields })
        if (error) throw new Error(schemaError(error.message))
        setStatus({ busy: false, msg: `Đã thêm nghệ sĩ "${n}". Giờ có thể chọn nghệ sĩ này khi thêm bài hát, album.`, ok: true })
      }
      setName('')
      setImage(null)
      setBanner(null)
      setBio('')
      setVerified(false)
      setFormKey((k) => k + 1)
      await onSaved()
    } catch (err) {
      await up.undo()
      setStatus({ busy: false, msg: viError(err), ok: false })
    }
  }

  return (
    <div className={workspaceCls}>
      <form key={formKey} onSubmit={submit} className="space-y-6">
        <Section title="Nghệ sĩ" hint="Ca sĩ, nhóm nhạc hay ban nhạc đều thêm ở đây.">
          <ArtistInput
            label="Tên nghệ sĩ"
            hint={existing ? `"${existing.name}" đã có: những gì bạn chọn hoặc nhập sẽ thay cái cũ.` : undefined}
            value={name}
            onChange={setName}
            artists={realArtists(lists)}
            required
            placeholder="Ví dụ: Sơn Tùng M-TP, Da LAB, Bức Tường"
          />
          <ArtistLookup name={name} live onUse={fillIn} />
          <FilePick
            label="Hình nghệ sĩ"
            required={!existing}
            round
            accept="image/*"
            image
            icon={<ImagePlus size={20} />}
            file={image}
            hint="Ảnh nghệ sĩ hoặc ảnh album. Hình vuông đẹp nhất, hiện thành hình tròn."
            onPick={setImage}
          />
        </Section>
        <Section title="Trang nghệ sĩ" hint="Không bắt buộc. Giúp trang nghệ sĩ trông giống Spotify.">
          <FilePick
            label="Ảnh bìa (ảnh ngang ở đầu trang)"
            wide
            accept="image/*"
            image
            icon={<ImagePlus size={20} />}
            file={banner}
            hint="Ảnh ngang, rộng ít nhất 1500px. Tên nghệ sĩ hiện đè lên phía dưới bên trái."
            onPick={setBanner}
          />
          <BioInput value={bio} onChange={setBio} />
          <VerifiedToggle checked={verified} onChange={setVerified} />
        </Section>
        <SubmitBar status={status} label={existing ? 'Cập nhật nghệ sĩ' : 'Thêm nghệ sĩ'} />
      </form>

      <ArtistList lists={lists} onDeleted={onSaved} />
    </div>
  )
}

function ArtistList({ lists, onDeleted }: { lists: Lists; onDeleted: () => Promise<void> }) {
  const [editing, setEditing] = useState<DbArtist | null>(null)
  const songCount = new Map<string, number>()
  for (const l of lists.links) songCount.set(l.artist_id, (songCount.get(l.artist_id) ?? 0) + 1)
  const albumCount = new Map<string, number>()
  const albumCover = new Map<string, string>()
  const shared = lists.albums.map((a) => ({ a, ids: releaseArtistIds(lists, a) }))
  for (const { a, ids } of [...shared].sort((x, y) => x.ids.length - y.ids.length)) {
    for (const id of ids) {
      albumCount.set(id, (albumCount.get(id) ?? 0) + 1)
      if (a.cover_url && !albumCover.has(id)) albumCover.set(id, a.cover_url)
    }
  }
  const artists = realArtists(lists)

  const remove = async (a: DbArtist) => {
    const ok = await confirmDialog({
      title: 'Xóa nghệ sĩ?',
      message: (
        <>
          <b className="text-white">{a.name}</b> sẽ bị xóa cùng hình ảnh. Không hoàn tác được.
        </>
      ),
      cover: a.image_url ? <img src={a.image_url} alt="" className="h-full w-full object-cover" /> : undefined,
      confirmLabel: 'Xóa nghệ sĩ',
    })
    if (!ok) return
    const db = supabase!
    const { error } = await db.from('artists').delete().eq('id', a.id)
    if (error) return alert(viError(error.message))
    await removeFiles([
      { bucket: 'images', path: a.image_path },
      { bucket: 'images', path: a.banner_path },
    ])
    await onDeleted()
  }

  const [query, setQuery] = useState('')
  const shown = artists.filter((a) => matches(query, a.name))

  return (
    <ListPanel
      title="Nghệ sĩ"
      icon={<Mic2 size={18} />}
      total={artists.length}
      shown={shown.length}
      query={query}
      onQuery={setQuery}
      placeholder="Tìm nghệ sĩ…"
      empty="Chưa có nghệ sĩ nào."
      modal={editing && <EditArtist artist={editing} lists={lists} onClose={() => setEditing(null)} onSaved={onDeleted} />}
    >
      {shown.map((a) => {
        const songs = songCount.get(a.id) ?? 0
        const albums = albumCount.get(a.id) ?? 0
        const pic = a.image_url ?? albumCover.get(a.id)
        const used = songs + albums > 0
        return (
          <ItemRow
            key={a.id}
            cover={pic}
            round
            fallback={<Mic2 size={20} />}
            title={
              <>
                {a.name}
                {a.verified && (
                  <BadgeCheck
                    size={16}
                    className="ml-1 inline-block shrink-0 align-[-2px] text-on-accent"
                    fill="var(--color-accent)"
                    aria-label="Đã xác minh"
                  />
                )}
              </>
            }
            chips={[
              <Chip key="s" icon={<Music2 size={12} />}>
                {songs} bài hát
              </Chip>,
              <Chip key="a" icon={<Disc3 size={12} />}>
                {albums} album
              </Chip>,
              !a.image_url && (
                <Chip key="p" tone="warn">
                  {pic ? 'Dùng hình album' : 'Chưa có hình'}
                </Chip>
              ),
              a.banner_url && <Chip key="b">Có ảnh bìa</Chip>,
            ]}
            actions={
              <>
                <EditButton label={`Sửa ${a.name}`} onClick={() => setEditing(a)} />
                <DeleteButton
                  label={used ? `Xóa bài hát và album của ${a.name} trước` : `Xóa ${a.name}`}
                  disabled={used}
                  onClick={() => remove(a)}
                />
              </>
            }
          />
        )
      })}
    </ListPanel>
  )
}

// ---------- edit ----------

type Bucket = 'audio' | 'images'

async function removeFiles(files: { bucket: Bucket; path: string | null | undefined }[]) {
  for (const bucket of ['audio', 'images'] as const) {
    const paths = files.filter((f) => f.bucket === bucket && f.path).map((f) => f.path!)
    if (paths.length) await supabase!.storage.from(bucket).remove(paths)
  }
}

/** Uploads that can be taken back if saving fails. */
function uploads() {
  const done: { bucket: Bucket; path: string }[] = []
  return {
    async put(bucket: Bucket, f: File) {
      const res = await uploadFile(bucket, f)
      done.push({ bucket, path: res.path })
      return res
    },
    undo: () => removeFiles(done),
  }
}

/** Another artist already has this name (capital letters don't matter)? */
const nameTaken = (lists: Lists, name: string, exceptId?: string) =>
  lists.artists.some((a) => a.id !== exceptId && a.name.toLowerCase() === name.toLowerCase())

type Status = { busy: boolean; msg: string; ok?: boolean }

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="scroll-area max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-surface p-5 shadow-[0_30px_80px_-10px_rgba(0,0,0,0.9)] ring-1 ring-white/10 sm:rounded-3xl sm:p-7"
      >
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="truncate text-xl font-black tracking-tight">{title}</h2>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-subdued hover:bg-white/10 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

function ModalActions({ status, onClose }: { status: Status; onClose: () => void }) {
  return (
    <div className="mt-6 space-y-3">
      {status.msg && (
        <p role="status" className={`text-sm ${status.busy ? 'text-subdued' : status.ok ? 'text-accent' : 'text-red-300'}`}>
          {status.msg}
        </p>
      )}
      <div className="flex justify-end gap-3">
        <button type="button" onClick={onClose} className="rounded-full px-5 py-3 font-bold text-subdued hover:text-white">
          Hủy
        </button>
        <button disabled={status.busy} className={primaryBtn}>
          {status.busy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Lưu thay đổi
        </button>
      </div>
    </div>
  )
}

function EditSong({ song, lists, onClose, onSaved }: { song: DbSong; lists: Lists; onClose: () => void; onSaved: () => Promise<void> }) {
  const nameOf = new Map(lists.artists.map((a) => [a.id, a.name]))
  // The title without its "(feat. …)" part; the guests named there get their own field.
  const [initial] = useState(() => {
    const credited = lists.links
      .filter((l) => l.song_id === song.id)
      .sort((x, y) => x.position - y.position)
      .map((l) => nameOf.get(l.artist_id))
      .filter((n): n is string => !!n)
    const { base, feat } = splitFeat(song.title)
    const guests = featNames(feat).map((n) => credited.find((c) => c.toLowerCase() === n.toLowerCase()) ?? n)
    return {
      title: feat ? base : song.title,
      names: credited.filter((n) => !isFeatured(song.title, n)).join(', '),
      guests: guests.join(', '),
    }
  })
  const [title, setTitle] = useState(initial.title)
  const [names, setNames] = useState(initial.names)
  const [guests, setGuests] = useState(initial.guests)
  const [albumId, setAlbumId] = useState(song.album_id ?? '')
  const [trackNo, setTrackNo] = useState(song.track_number?.toString() ?? '')
  const [year, setYear] = useState(song.year?.toString() ?? '')
  const [genres, setGenres] = useState<string[]>(() => songGenres(song))
  /** select('*') returns the column once setup.sql has added it. */
  const hasGenres = 'genres' in song
  const [audio, setAudio] = useState<File | null>(null)
  const [cover, setCover] = useState<File | null>(null)
  const [dropCover, setDropCover] = useState(false)
  const [status, setStatus] = useState<Status>({ busy: false, msg: '' })
  const [explicit, setExplicit] = useState(!!song.explicit)
  /** select('*') returns the column once features.sql has added it. */
  const hasExplicit = 'explicit' in song
  /** The lyrics as saved (null while loading, '' when none) and as being edited. */
  const [savedLyrics, setSavedLyrics] = useState<string | null>(null)
  const [lyrics, setLyrics] = useState('')
  const [lyricsError, setLyricsError] = useState('')

  useEffect(() => {
    let live = true
    supabase!
      .from('song_lyrics')
      .select('lyrics')
      .eq('song_id', song.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!live) return
        if (error) return setLyricsError(lyricsProblem(error.message))
        const text = (data?.lyrics as string | undefined) ?? ''
        setSavedLyrics(text)
        setLyrics(text)
      })
    return () => {
      live = false
    }
  }, [song.id])

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const featured = guestsOf(names, guests)
    const performers = [...splitNames(names), ...featured]
    // Untouched title and guests keep the title exactly as it was written.
    const songTitle =
      title === initial.title && guests === initial.guests ? song.title : featured.length ? withFeat(title, featured) : title.trim()
    if (!title.trim()) return setStatus({ busy: false, msg: 'Nhập tên bài hát.', ok: false })
    if (!splitNames(names).length) return setStatus({ busy: false, msg: 'Nhập ít nhất một nghệ sĩ chính.', ok: false })
    if (audio && audio.size > 50 * 1024 * 1024) return setStatus({ busy: false, msg: 'File nhạc lớn hơn 50 MB.', ok: false })
    const db = supabase!
    const up = uploads()
    try {
      setStatus({ busy: true, msg: 'Đang kiểm tra nghệ sĩ…' })
      const ids: string[] = []
      for (const name of performers) ids.push(await ensureArtist(name))

      let audioPatch = {}
      if (audio) {
        setStatus({ busy: true, msg: 'Đang tải file nhạc mới…' })
        const f = await up.put('audio', audio)
        audioPatch = { audio_url: f.url, audio_path: f.path, duration: (await audioDuration(audio)) ?? song.duration }
      }
      let coverPatch = {}
      if (cover) {
        setStatus({ busy: true, msg: 'Đang tải hình mới…' })
        const f = await up.put('images', cover)
        coverPatch = { cover_url: f.url, cover_path: f.path }
      } else if (dropCover) coverPatch = { cover_url: null, cover_path: null }

      setStatus({ busy: true, msg: 'Đang lưu…' })
      // Lyrics first: if they can't be saved, nothing else has changed yet.
      if (savedLyrics !== null && lyrics.trim() !== savedLyrics.trim()) {
        const res = lyrics.trim()
          ? await db.from('song_lyrics').upsert({ song_id: song.id, lyrics: lyrics.trim(), updated_at: new Date().toISOString() })
          : await db.from('song_lyrics').delete().eq('song_id', song.id)
        if (res.error) throw new Error(lyricsProblem(res.error.message))
      }
      const { error } = await db
        .from('songs')
        .update({
          title: songTitle,
          album_id: albumId || null,
          track_number: Number(trackNo) || null,
          year: Number(year) || null,
          genre: genres[0] ?? null,
          ...(hasGenres ? { genres: genres.length ? genres : null } : {}),
          ...(hasExplicit ? { explicit } : {}),
          ...audioPatch,
          ...coverPatch,
        })
        .eq('id', song.id)
      if (error) throw new Error(error.message)

      const old = lists.links.filter((l) => l.song_id === song.id)
      const same = old.length === ids.length && old.every((l) => ids[l.position] === l.artist_id)
      if (!same) {
        const del = await db.from('song_artists').delete().eq('song_id', song.id)
        if (del.error) throw new Error(del.error.message)
        const ins = await db.from('song_artists').insert(ids.map((artist_id, position) => ({ song_id: song.id, artist_id, position })))
        if (ins.error) {
          await db.from('song_artists').insert(old.map(({ song_id, artist_id, position }) => ({ song_id, artist_id, position })))
          throw new Error(ins.error.message)
        }
      }

      // Saved: the replaced files aren't needed any more.
      await removeFiles([
        { bucket: 'audio', path: audio ? song.audio_path : null },
        { bucket: 'images', path: cover || dropCover ? song.cover_path : null },
      ])
      await onSaved()
      onClose()
    } catch (err) {
      await up.undo()
      setStatus({ busy: false, msg: viError(err), ok: false })
    }
  }

  return (
    <Modal title={`Sửa bài hát`} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Tên bài hát" required>
          <input required autoFocus value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} />
        </Field>
        <CreditsFields
          title={title}
          main={names}
          guests={guests}
          onMain={setNames}
          onGuests={setGuests}
          artists={realArtists(lists)}
          song
        />
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_120px]">
          <Field label="Album">
            <select value={albumId} onChange={(e) => setAlbumId(e.target.value)} className={inputCls}>
              <option value="">Không có (đĩa đơn)</option>
              {lists.albums.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} — {nameOf.get(a.artist_id) ?? ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Thứ tự">
            <input
              type="number"
              min={1}
              max={999}
              value={trackNo}
              onChange={(e) => setTrackNo(e.target.value)}
              className={inputCls}
              placeholder="1"
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Năm phát hành">
            <input
              type="number"
              min={1900}
              max={2100}
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className={inputCls}
              placeholder="2024"
            />
          </Field>
          <Field label="Thể loại">
            <GenresInput value={genres} onChange={setGenres} {...(hasGenres ? { songId: song.id } : {})} />
          </Field>
        </div>
        <FilePick
          label="Hình bài hát"
          accept="image/*"
          image
          icon={<ImagePlus size={20} />}
          file={cover}
          current={dropCover ? null : song.cover_url}
          hint={cover ? 'Hình mới' : !dropCover && song.cover_url ? 'Bấm để đổi hình' : 'Không có hình: dùng hình album'}
          onPick={(f) => {
            setCover(f)
            if (f) setDropCover(false)
          }}
          onClear={
            cover || (!dropCover && song.cover_url)
              ? () => {
                  setCover(null)
                  setDropCover(true)
                }
              : undefined
          }
        />
        <FilePick
          label="File nhạc"
          accept="audio/*,.mp3"
          icon={<Upload size={20} />}
          file={audio}
          hint={
            audio
              ? `${fmtSize(audio.size)} • thay file hiện tại`
              : `Giữ file hiện tại${song.duration ? ` (${fmtTime(song.duration)})` : ''}. Bấm để thay.`
          }
          onPick={setAudio}
        />
        <ExplicitToggle checked={explicit} onChange={setExplicit} available={hasExplicit} />
        <LyricsInput
          value={lyrics}
          onChange={setLyrics}
          loading={savedLyrics === null && !lyricsError}
          error={lyricsError}
          audioUrl={song.audio_url}
          song={{ title, artists: splitNames(names), duration: song.duration }}
        />
        <ModalActions status={status} onClose={onClose} />
      </form>
    </Modal>
  )
}

/** The lyrics table is missing until features.sql has been run. */
const lyricsProblem = (msg: string) =>
  /song_lyrics|schema cache|does not exist/i.test(msg)
    ? 'Chưa lưu được lời bài hát: hãy chạy supabase/features.sql trong Supabase → SQL Editor.'
    : viError(msg)

function LyricsInput({
  value,
  onChange,
  loading,
  error,
  audioUrl,
  song,
}: {
  value: string
  onChange: (v: string) => void
  loading: boolean
  error: string
  audioUrl: string
  /** What the lyrics are looked up by. */
  song: { title: string; artists: string[]; duration: number | null }
}) {
  const parsed = value.trim() ? parseLyrics(value) : null
  const byWord = !!parsed?.lines.some((l) => l.words?.length)
  const [syncing, setSyncing] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [lookup, setLookup] = useState<{ busy: boolean; msg?: string; found: FoundLyrics[]; pick: number } | null>(null)
  const off = loading || !!error

  const find = async () => {
    if (!song.title.trim()) return setLookup({ busy: false, msg: 'Nhập tên bài hát trước.', found: [], pick: 0 })
    setLookup({ busy: true, found: [], pick: 0 })
    try {
      const found = await findLyrics(song)
      setLookup({
        busy: false,
        found,
        pick: 0,
        msg: found.length ? undefined : 'Không tìm thấy lời bài này trên LRCLIB. Dán lời rồi bấm "Canh nhịp".',
      })
    } catch {
      setLookup({ busy: false, found: [], pick: 0, msg: 'Không kết nối được LRCLIB. Kiểm tra mạng rồi thử lại.' })
    }
  }
  const chosen = lookup?.found[lookup.pick]

  return (
    <div>
      <Field
        label="Lời bài hát"
        hint={
          error ||
          (loading
            ? 'Đang tải lời bài hát…'
            : `${byWord ? 'Đã canh theo từng chữ: lời sáng lên từng chữ theo ca sĩ.' : parsed?.synced ? 'Đã canh theo câu: lời chạy theo bài hát, sáng cả câu.' : 'Lời thường. Bấm "Tìm lời tự động", hoặc dán lời rồi bấm "Canh nhịp".'} ${value.length}/20000`)
        }
      >
        <textarea
          value={value}
          maxLength={20000}
          rows={6}
          disabled={off}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputCls} h-auto resize-y py-3 font-mono text-[13px] leading-relaxed disabled:opacity-50`}
          placeholder={'Bấm "Tìm lời tự động", hoặc dán lời bài hát, mỗi câu một dòng, rồi bấm "Canh nhịp".'}
        />
      </Field>
      <div className="mt-2 flex flex-wrap gap-2">
        <SmallButton disabled={off || !!lookup?.busy} onClick={() => void find()}>
          {lookup?.busy ? <Loader2 size={16} className="animate-spin" /> : <FileSearch size={16} />} Tìm lời tự động
        </SmallButton>
        <SmallButton disabled={off} onClick={() => setSyncing(true)}>
          <Timer size={16} /> Canh nhịp {parsed?.synced ? 'lại' : ''}
        </SmallButton>
        {parsed?.synced && (
          <SmallButton disabled={off} onClick={() => setPreviewing((p) => !p)} pressed={previewing}>
            <Headphones size={16} /> Nghe thử & chỉnh lệch
          </SmallButton>
        )}
      </div>

      {lookup && !lookup.busy && (
        <div className="mt-3 space-y-3 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm">
              {lookup.msg ?? (
                <>
                  Tìm thấy {lookup.found.length} bản trên <b>LRCLIB</b>. Lời do người dùng LRCLIB đóng góp: nghe thử để kiểm tra trước khi
                  lưu.
                </>
              )}
            </p>
            <button type="button" onClick={() => setLookup(null)} aria-label="Đóng" className="text-subdued hover:text-white">
              <X size={16} />
            </button>
          </div>
          {lookup.found.length > 0 && (
            <div className="space-y-1.5" role="radiogroup" aria-label="Bản lời tìm thấy">
              {lookup.found.map((f, i) => (
                <button
                  key={i}
                  type="button"
                  role="radio"
                  aria-checked={i === lookup.pick}
                  onClick={() => setLookup({ ...lookup, pick: i })}
                  className={`flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl px-3 py-2 text-left text-sm ring-1 transition ${
                    i === lookup.pick ? 'bg-accent/15 ring-accent/60' : 'ring-white/10 hover:bg-white/[0.06]'
                  }`}
                >
                  <b className="font-bold">{f.track}</b>
                  <span className="text-subdued">
                    {f.artist}
                    {f.album && ` · ${f.album}`} · {formatTime(f.duration)}
                  </span>
                  <span className={`ml-auto text-xs font-bold ${f.synced ? 'text-accent' : 'text-subdued'}`}>
                    {f.synced ? 'Đã canh giờ theo câu' : 'Lời thường'}
                  </span>
                  {f.synced && f.off !== null && Math.abs(f.off) > SAME_LENGTH && (
                    <span className="w-full text-xs text-amber-300">
                      Bản này {f.off > 0 ? 'dài' : 'ngắn'} hơn bài đã tải lên {Math.abs(f.off).toLocaleString('vi-VN')} giây: giờ có thể
                      lệch, nhớ nghe thử và chỉnh.
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {chosen && (
            <>
              <pre className="max-h-40 overflow-y-auto rounded-xl bg-black/30 p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-white/80">
                {chosen.lyrics}
              </pre>
              <button
                type="button"
                onClick={() => {
                  onChange(chosen.lyrics)
                  setLookup(null)
                  if (chosen.synced) setPreviewing(true)
                }}
                className="rounded-full bg-accent px-4 py-2 text-sm font-bold text-black transition hover:brightness-110"
              >
                {value.trim() ? 'Thay lời trong ô bằng bản này' : 'Dùng bản này'}
              </button>
              <p className="text-xs text-subdued">Chỉ thay lời trong ô ở trên; lời chỉ được lưu khi bạn bấm Lưu thay đổi.</p>
            </>
          )}
        </div>
      )}

      {previewing && parsed?.synced && (
        <LyricsPreview audioUrl={audioUrl} value={value} onChange={onChange} onClose={() => setPreviewing(false)} />
      )}

      {syncing && (
        <LyricsSync
          audioUrl={audioUrl}
          initial={value}
          onClose={() => setSyncing(false)}
          onDone={(lrc) => {
            onChange(lrc)
            setSyncing(false)
          }}
        />
      )}
    </div>
  )
}

function EditAlbum({
  album,
  lists,
  onClose,
  onSaved,
}: {
  album: DbAlbum
  lists: Lists
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  // Like songs: the title without "(feat. …)", the guests in their own field.
  const [initial] = useState(() => {
    const { base, feat } = splitFeat(album.title)
    const ownerNames = splitNames(lists.artists.find((a) => a.id === album.artist_id)?.name ?? '')
    const main = ownerNames.filter((n) => !isFeatured(album.title, n))
    return { title: feat ? base : album.title, owner: (main.length ? main : ownerNames).join(', '), guests: featNames(feat).join(', ') }
  })
  const [title, setTitle] = useState(initial.title)
  const [owner, setOwner] = useState(initial.owner)
  const [guests, setGuests] = useState(initial.guests)
  const [year, setYear] = useState(album.year?.toString() ?? '')
  const [genre, setGenre] = useState(album.genre ?? '')
  const [type, setType] = useState<ReleaseType>(asReleaseType(album.type))
  const [cover, setCover] = useState<File | null>(null)
  const [status, setStatus] = useState<Status>({ busy: false, msg: '' })

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !owner.trim()) return setStatus({ busy: false, msg: 'Nhập tên album và nghệ sĩ.', ok: false })
    const up = uploads()
    try {
      setStatus({ busy: true, msg: 'Đang lưu…' })
      const artistId = await ensureReleaseOwner(owner)
      const featured = guestsOf(owner, guests)
      const albumTitle =
        title === initial.title && guests === initial.guests ? album.title : featured.length ? withFeat(title, featured) : title.trim()
      const img = cover ? await up.put('images', cover) : null
      const { error } = await supabase!
        .from('albums')
        .update({
          title: albumTitle,
          artist_id: artistId,
          year: Number(year) || null,
          genre: genre || null,
          ...(type !== asReleaseType(album.type) ? { type } : {}),
          ...(img ? { cover_url: img.url, cover_path: img.path } : {}),
        })
        .eq('id', album.id)
      if (error) throw new Error(schemaError(error.message))
      if (img) await removeFiles([{ bucket: 'images', path: album.cover_path }])
      if (artistId !== album.artist_id) await dropUnusedStandIn(lists, album.artist_id, album.id)
      await onSaved()
      onClose()
    } catch (err) {
      await up.undo()
      setStatus({ busy: false, msg: viError(err), ok: false })
    }
  }

  return (
    <Modal title="Sửa album" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Tên album" required>
          <input required autoFocus value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} />
        </Field>
        <CreditsFields
          title={title}
          main={owner}
          guests={guests}
          onMain={setOwner}
          onGuests={setGuests}
          artists={realArtists(lists)}
          mainHint="Nhiều nghệ sĩ cùng phát hành: cách nhau bằng dấu phẩy"
        />
        <Field label="Loại bản phát hành">
          <ReleaseTypeSelect value={type} onChange={setType} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Năm phát hành">
            <input
              type="number"
              min={1900}
              max={2100}
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className={inputCls}
              placeholder="2024"
            />
          </Field>
          <Field label="Thể loại">
            <GenreSelect value={genre} onChange={setGenre} />
          </Field>
        </div>
        <FilePick
          label="Hình album"
          accept="image/*"
          image
          icon={<ImagePlus size={20} />}
          file={cover}
          current={album.cover_url}
          hint={cover ? 'Hình mới' : 'Bấm để đổi hình'}
          onPick={setCover}
        />
        <ModalActions status={status} onClose={onClose} />
      </form>
    </Modal>
  )
}

function EditArtist({
  artist,
  lists,
  onClose,
  onSaved,
}: {
  artist: DbArtist
  lists: Lists
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [name, setName] = useState(artist.name)
  const [image, setImage] = useState<File | null>(null)
  const [dropImage, setDropImage] = useState(false)
  const [banner, setBanner] = useState<File | null>(null)
  const [dropBanner, setDropBanner] = useState(false)
  const [bio, setBio] = useState(artist.bio ?? '')
  const [verified, setVerified] = useState(!!artist.verified)
  const [status, setStatus] = useState<Status>({ busy: false, msg: '' })
  const albumCover = lists.albums.find((a) => a.artist_id === artist.id && a.cover_url)?.cover_url
  const titles = useMemo(() => songTitles(lists)(artist.id), [lists, artist.id])

  // "Tự tìm ảnh và giới thiệu": fills only what's empty, to be checked before "Lưu".
  const fillIn = (x: Looked) => {
    const got: string[] = []
    if (x.image && !image && (dropImage || !artist.image_url)) {
      setImage(x.image)
      setDropImage(false)
      got.push('ảnh đại diện')
    }
    if (x.banner && !banner && (dropBanner || !artist.banner_url)) {
      setBanner(x.banner)
      setDropBanner(false)
      got.push('ảnh bìa')
    }
    if (x.bio && !bio.trim()) {
      setBio(x.bio)
      got.push('giới thiệu')
    }
    if (got.length) setVerified(true)
    return got
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) return setStatus({ busy: false, msg: 'Nhập tên nghệ sĩ.', ok: false })
    if (nameTaken(lists, n, artist.id)) return setStatus({ busy: false, msg: `Đã có nghệ sĩ tên "${n}".`, ok: false })
    const up = uploads()
    try {
      setStatus({ busy: true, msg: 'Đang lưu…' })
      const img = image ? await up.put('images', image) : null
      const ban = banner ? await up.put('images', banner) : null
      const { error } = await supabase!
        .from('artists')
        .update({
          name: n,
          ...(img ? { image_url: img.url, image_path: img.path } : dropImage ? { image_url: null, image_path: null } : {}),
          ...(ban ? { banner_url: ban.url, banner_path: ban.path } : dropBanner ? { banner_url: null, banner_path: null } : {}),
          // Unchanged fields are left out, so a database without these columns still saves the rest.
          ...(bio.trim() !== (artist.bio ?? '') ? { bio: bio.trim() || null } : {}),
          ...(verified !== !!artist.verified ? { verified } : {}),
        })
        .eq('id', artist.id)
      if (error) throw new Error(/duplicate|unique/i.test(error.message) ? `Đã có nghệ sĩ tên "${n}".` : schemaError(error.message))
      await removeFiles([
        { bucket: 'images', path: img || dropImage ? artist.image_path : null },
        { bucket: 'images', path: ban || dropBanner ? artist.banner_path : null },
      ])
      await onSaved()
      onClose()
    } catch (err) {
      await up.undo()
      setStatus({ busy: false, msg: viError(err), ok: false })
    }
  }

  const current = dropImage ? null : artist.image_url
  return (
    <Modal title="Sửa nghệ sĩ" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Tên nghệ sĩ" required>
          <input required autoFocus value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </Field>
        <ArtistLookup name={name} titles={titles} onUse={fillIn} />
        <FilePick
          label="Hình nghệ sĩ"
          accept="image/*"
          image
          round
          icon={<ImagePlus size={20} />}
          file={image}
          current={current ?? albumCover}
          hint={
            image
              ? 'Hình mới'
              : current
                ? 'Bấm để đổi hình'
                : albumCover
                  ? 'Đang dùng hình album. Bấm để chọn hình riêng.'
                  : 'Chưa có hình. Bấm để chọn.'
          }
          onPick={(f) => {
            setImage(f)
            if (f) setDropImage(false)
          }}
          onClear={
            image || current
              ? () => {
                  setImage(null)
                  setDropImage(true)
                }
              : undefined
          }
        />
        <FilePick
          label="Ảnh bìa (ảnh ngang ở đầu trang)"
          accept="image/*"
          image
          wide
          icon={<ImagePlus size={20} />}
          file={banner}
          current={dropBanner ? null : artist.banner_url}
          hint={banner ? 'Ảnh mới' : !dropBanner && artist.banner_url ? 'Bấm để đổi ảnh' : 'Chưa có. Bấm để chọn ảnh ngang.'}
          onPick={(f) => {
            setBanner(f)
            if (f) setDropBanner(false)
          }}
          onClear={
            banner || (!dropBanner && artist.banner_url)
              ? () => {
                  setBanner(null)
                  setDropBanner(true)
                }
              : undefined
          }
        />
        <BioInput value={bio} onChange={setBio} />
        <VerifiedToggle checked={verified} onChange={setVerified} />
        <ModalActions status={status} onClose={onClose} />
      </form>
    </Modal>
  )
}

// ---------- lists ----------

function RecentSongs({ lists, onDeleted }: { lists: Lists; onDeleted: () => Promise<void> }) {
  const { songs, albums } = lists
  const [editing, setEditing] = useState<DbSong | null>(null)
  const albumTitle = new Map(albums.map((a) => [a.id, a.title]))
  const albumCover = new Map(albums.map((a) => [a.id, a.cover_url]))
  const remove = async (s: DbSong) => {
    const ok = await confirmDialog({
      title: 'Xóa bài hát?',
      message: (
        <>
          <b className="text-white">{s.title}</b> và file nhạc của bài sẽ bị xóa vĩnh viễn. Không hoàn tác được.
        </>
      ),
      cover: s.cover_url ? <img src={s.cover_url} alt="" className="h-full w-full object-cover" /> : undefined,
      details: [`${(s.plays ?? 0).toLocaleString('vi-VN')} lượt nghe`],
      confirmLabel: 'Xóa bài hát',
    })
    if (!ok) return
    const db = supabase!
    await db.storage.from('audio').remove([s.audio_path])
    if (s.cover_path) await db.storage.from('images').remove([s.cover_path])
    await db.from('songs').delete().eq('id', s.id)
    await onDeleted()
  }
  const [query, setQuery] = useState('')
  // Groups the admin has opened. While searching, every group with a match is open.
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const groups = groupSongs(lists)
  const searching = !!query.trim()
  const shownGroups = groups
    .map((g) => ({
      ...g,
      songs: matches(query, g.name)
        ? g.songs
        : g.songs.filter((s) => matches(query, s.title, s.performers, s.album_id && albumTitle.get(s.album_id))),
    }))
    .filter((g) => g.songs.length)
  const shownCount = shownGroups.reduce((n, g) => n + g.songs.length, 0)
  const allOpen = shownGroups.every((g) => open.has(g.key))
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (!next.delete(key)) next.add(key)
      return next
    })

  return (
    <ListPanel
      title="Bài hát đã thêm"
      icon={<Music2 size={18} />}
      total={songs.length}
      shown={shownCount}
      query={query}
      onQuery={setQuery}
      placeholder="Tìm theo tên bài, nghệ sĩ, album…"
      empty="Chưa có bài hát nào."
      modal={editing && <EditSong song={editing} lists={lists} onClose={() => setEditing(null)} onSaved={onDeleted} />}
    >
      {!searching && groups.length > 1 && (
        <li className="flex items-center justify-between px-2.5 pb-1 text-xs text-subdued">
          <span>
            {groups.length} nghệ sĩ • {songs.length} bài hát
          </span>
          <button
            type="button"
            onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map((g) => g.key)))}
            className="rounded-full px-2.5 py-1 font-semibold text-white/80 transition hover:bg-white/[0.08] hover:text-white"
          >
            {allOpen ? 'Thu gọn tất cả' : 'Mở tất cả'}
          </button>
        </li>
      )}
      {shownGroups.map((g) => {
        const expanded = searching || open.has(g.key) || shownGroups.length === 1
        const plays = g.songs.reduce((n, s) => n + (s.plays ?? 0), 0)
        const albumCount = new Set(g.songs.map((s) => s.album_id).filter(Boolean)).size
        return (
          <li key={g.key} className="rounded-2xl bg-white/[0.02] ring-1 ring-white/[0.05]">
            <GroupHeader
              group={g}
              meta={`${g.songs.length} bài hát${albumCount ? ` • ${albumCount} album` : ''} • ${plays.toLocaleString('vi-VN')} lượt nghe`}
              expanded={expanded}
              collapsible={!searching && shownGroups.length > 1}
              onToggle={() => toggle(g.key)}
            />
            {expanded && (
              <ul className="space-y-1 px-1.5 pb-1.5">
                {byAlbum(g.songs, albums).map(([albumId, list]) => (
                  <li key={albumId ?? 'single'}>
                    <GroupLabel>{albumId ? albumTitle.get(albumId) : 'Đĩa đơn'}</GroupLabel>
                    <ul className="space-y-1">
                      {list.map((s) => (
                        <ItemRow
                          key={s.id}
                          cover={s.cover_url || (s.album_id && albumCover.get(s.album_id)) || null}
                          fallback={<Music2 size={20} />}
                          title={s.title}
                          subtitle={s.performers || 'Chưa có nghệ sĩ'}
                          chips={[
                            s.year && (
                              <Chip key="y" icon={<CalendarDays size={12} />}>
                                {s.year}
                              </Chip>
                            ),
                            s.duration ? (
                              <Chip key="d" icon={<Clock3 size={12} />}>
                                {fmtTime(Math.round(s.duration))}
                              </Chip>
                            ) : null,
                            s.genre && genreName.get(s.genre) && (
                              <Chip key="g" icon={<Tag size={12} />}>
                                {genreName.get(s.genre)}
                                {songGenres(s).length > 1 && <span className="text-subdued"> +{songGenres(s).length - 1}</span>}
                              </Chip>
                            ),
                            <Chip key="p" icon={<Headphones size={12} />} tone="accent">
                              {(s.plays ?? 0).toLocaleString('vi-VN')} lượt nghe
                            </Chip>,
                          ]}
                          actions={
                            <>
                              <EditButton label={`Sửa ${s.title}`} onClick={() => setEditing(s)} />
                              <DeleteButton label={`Xóa ${s.title}`} onClick={() => remove(s)} />
                            </>
                          }
                        />
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </li>
        )
      })}
    </ListPanel>
  )
}

/** An artist's row heading a group: picture, name, a summary line; click to open or close. */
function GroupHeader({
  group,
  meta,
  expanded,
  collapsible,
  onToggle,
}: {
  group: { name: string; image: string | null; verified: boolean }
  meta: string
  expanded: boolean
  collapsible: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      disabled={!collapsible}
      className="sticky top-0 z-[1] flex w-full items-center gap-3 rounded-2xl bg-surface/95 p-2.5 text-left backdrop-blur transition enabled:hover:bg-elevated"
    >
      {group.image ? (
        <img src={group.image} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-full object-cover ring-1 ring-white/10" />
      ) : (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-elevated text-subdued ring-1 ring-white/10">
          <Mic2 size={18} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-extrabold break-words">
          {group.name}
          {group.verified && <BadgeCheck size={16} className="shrink-0 text-on-accent" fill="var(--color-accent)" />}
        </span>
        <span className="block text-xs text-subdued">{meta}</span>
      </span>
      {collapsible && <ChevronDown size={18} className={`shrink-0 text-subdued transition-transform ${expanded ? 'rotate-180' : ''}`} />}
    </button>
  )
}

/** A small heading inside a group ("Album", "Đĩa đơn và EP", an album's name). */
function GroupLabel({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-1.5 px-2.5 pt-2 pb-1 text-[11px] font-bold tracking-wider text-white/45 uppercase">
      <Disc3 size={12} />
      {children}
    </p>
  )
}

type SongWithPerformers = Lists['songs'][number]

/**
 * Songs grouped under their main artist (the first one credited), artists A→Z,
 * songs without an artist last. A song with guests is listed once, under its main artist.
 */
function groupSongs({ artists, albums, songs, links }: Lists) {
  const main = new Map<string, DbSongArtist>()
  for (const l of links) {
    const cur = main.get(l.song_id)
    if (!cur || l.position < cur.position) main.set(l.song_id, l)
  }
  const byId = new Map(artists.map((a) => [a.id, a]))
  const groups = new Map<string, { key: string; name: string; image: string | null; verified: boolean; songs: SongWithPerformers[] }>()
  for (const s of songs) {
    const artist = byId.get(main.get(s.id)?.artist_id ?? '')
    const key = artist?.id ?? '__none'
    let g = groups.get(key)
    if (!g) {
      g = {
        key,
        name: artist?.name ?? 'Chưa có nghệ sĩ',
        image: artist ? artist.image_url || albums.find((al) => al.artist_id === artist.id && al.cover_url)?.cover_url || null : null,
        verified: !!artist?.verified,
        songs: [],
      }
      groups.set(key, g)
    }
    g.songs.push(s)
  }
  return [...groups.values()].sort((a, b) =>
    a.key === '__none' ? 1 : b.key === '__none' ? -1 : a.name.localeCompare(b.name, 'vi', { sensitivity: 'base' }),
  )
}

/** One artist's songs split by album (newest album first, singles last), in track order. */
function byAlbum(songs: SongWithPerformers[], albums: DbAlbum[]) {
  const album = new Map(albums.map((a) => [a.id, a]))
  const parts = new Map<string | null, SongWithPerformers[]>()
  for (const s of songs) {
    const id = s.album_id && album.has(s.album_id) ? s.album_id : null
    parts.set(id, [...(parts.get(id) ?? []), s])
  }
  for (const list of parts.values())
    list.sort((a, b) => (a.track_number ?? 999) - (b.track_number ?? 999) || a.created_at.localeCompare(b.created_at))
  return [...parts.entries()].sort(([a], [b]) => {
    if (!a) return 1
    if (!b) return -1
    const x = album.get(a)!
    const y = album.get(b)!
    return (y.year ?? 0) - (x.year ?? 0) || x.title.localeCompare(y.title, 'vi')
  })
}

function RecentAlbums({ lists, onDeleted }: { lists: Lists; onDeleted: () => Promise<void> }) {
  const { albums, artists } = lists
  const [editing, setEditing] = useState<DbAlbum | null>(null)
  const owner = new Map(artists.map((a) => [a.id, a]))
  const remove = async (a: DbAlbum) => {
    const ok = await confirmDialog({
      title: 'Xóa album?',
      message: (
        <>
          Album <b className="text-white">{a.title}</b> sẽ bị xóa. Các bài hát bên trong vẫn còn, thành đĩa đơn.
        </>
      ),
      cover: a.cover_url ? <img src={a.cover_url} alt="" className="h-full w-full object-cover" /> : undefined,
      confirmLabel: 'Xóa album',
    })
    if (!ok) return
    if (a.cover_path) await supabase!.storage.from('images').remove([a.cover_path])
    await supabase!.from('albums').delete().eq('id', a.id)
    await dropUnusedStandIn(lists, a.artist_id, a.id)
    await onDeleted()
  }
  const trackCount = new Map<string, number>()
  for (const s of lists.songs) if (s.album_id) trackCount.set(s.album_id, (trackCount.get(s.album_id) ?? 0) + 1)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const searching = !!query.trim()

  // Each release under each of its main artists (a shared single shows for all of them), artists A→Z.
  const mainIds = new Map(albums.map((a) => [a.id, releaseArtistIds(lists, a)]))
  const groups = realArtists(lists)
    .map((artist) => ({
      key: artist.id,
      name: artist.name,
      verified: !!artist.verified,
      // No picture of their own: a solo release's cover before a shared one.
      image:
        artist.image_url ||
        [...albums]
          .filter((al) => mainIds.get(al.id)?.includes(artist.id) && al.cover_url)
          .sort((x, y) => (mainIds.get(x.id)?.length ?? 0) - (mainIds.get(y.id)?.length ?? 0))[0]?.cover_url ||
        null,
      releases: albums.filter((a) => mainIds.get(a.id)?.includes(artist.id)),
    }))
    .filter((g) => g.releases.length)
    .sort((a, b) => a.name.localeCompare(b.name, 'vi', { sensitivity: 'base' }))
  const shownGroups = groups
    .map((g) => ({ ...g, releases: matches(query, g.name) ? g.releases : g.releases.filter((a) => matches(query, a.title)) }))
    .filter((g) => g.releases.length)
  const shownCount = new Set(shownGroups.flatMap((g) => g.releases.map((a) => a.id))).size
  const allOpen = shownGroups.every((g) => open.has(g.key))
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const isAlbum = (a: DbAlbum) => asReleaseType(a.type) === 'Album'
  const newestFirst = (list: DbAlbum[]) =>
    [...list].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.created_at.localeCompare(a.created_at))
  const counts = (list: DbAlbum[]) => {
    const n = list.filter(isAlbum).length
    const m = list.length - n
    return [n && `${n} album`, m && `${m} đĩa đơn & EP`].filter(Boolean).join(' • ')
  }

  const row = (a: DbAlbum, artistId: string) => {
    const others = (mainIds.get(a.id) ?? []).filter((id) => id !== artistId).map((id) => owner.get(id)?.name)
    return (
      <ItemRow
        key={a.id}
        cover={a.cover_url}
        fallback={<Disc3 size={20} />}
        title={a.title}
        subtitle={others.length ? `Phát hành chung với ${others.join(', ')}` : undefined}
        chips={[
          asReleaseType(a.type) === 'EP' && (
            <Chip key="t" tone="accent">
              EP
            </Chip>
          ),
          a.year && (
            <Chip key="y" icon={<CalendarDays size={12} />}>
              {a.year}
            </Chip>
          ),
          <Chip key="n" icon={<Music2 size={12} />}>
            {trackCount.get(a.id) ?? 0} bài hát
          </Chip>,
          a.genre && genreName.get(a.genre) && (
            <Chip key="g" icon={<Tag size={12} />}>
              {genreName.get(a.genre)}
            </Chip>
          ),
        ]}
        actions={
          <>
            <EditButton label={`Sửa album ${a.title}`} onClick={() => setEditing(a)} />
            <DeleteButton label={`Xóa album ${a.title}`} onClick={() => remove(a)} />
          </>
        }
      />
    )
  }

  return (
    <ListPanel
      title="Album đã thêm"
      icon={<Disc3 size={18} />}
      total={albums.length}
      shown={shownCount}
      query={query}
      onQuery={setQuery}
      placeholder="Tìm theo tên album, nghệ sĩ…"
      empty="Chưa có album nào."
      modal={editing && <EditAlbum album={editing} lists={lists} onClose={() => setEditing(null)} onSaved={onDeleted} />}
    >
      {!searching && groups.length > 1 && (
        <li className="flex items-center justify-between px-2.5 pb-1 text-xs text-subdued">
          <span>
            {groups.length} nghệ sĩ • {counts(albums)}
          </span>
          <button
            type="button"
            onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map((g) => g.key)))}
            className="rounded-full px-2.5 py-1 font-semibold text-white/80 transition hover:bg-white/[0.08] hover:text-white"
          >
            {allOpen ? 'Thu gọn tất cả' : 'Mở tất cả'}
          </button>
        </li>
      )}
      {shownGroups.map((g) => {
        const expanded = searching || open.has(g.key) || shownGroups.length === 1
        const full = newestFirst(g.releases.filter(isAlbum))
        const small = newestFirst(g.releases.filter((a) => !isAlbum(a)))
        return (
          <li key={g.key} className="rounded-2xl bg-white/[0.02] ring-1 ring-white/[0.05]">
            <GroupHeader
              group={g}
              meta={counts(g.releases)}
              expanded={expanded}
              collapsible={!searching && shownGroups.length > 1}
              onToggle={() => toggle(g.key)}
            />
            {expanded && (
              <ul className="space-y-1 px-1.5 pb-1.5">
                {full.length > 0 && (
                  <li>
                    <GroupLabel>Album</GroupLabel>
                    <ul className="space-y-1">{full.map((a) => row(a, g.key))}</ul>
                  </li>
                )}
                {small.length > 0 && (
                  <li>
                    <GroupLabel>Đĩa đơn và EP</GroupLabel>
                    <ul className="space-y-1">{small.map((a) => row(a, g.key))}</ul>
                  </li>
                )}
              </ul>
            )}
          </li>
        )
      })}
    </ListPanel>
  )
}

// ---------- small pieces ----------

const inputCls =
  'h-11 w-full rounded-xl bg-white/[0.04] px-4 text-[15px] text-white ring-1 ring-white/10 outline-none transition placeholder:text-white/30 hover:bg-white/[0.06] hover:ring-white/20 focus:bg-white/[0.06] focus:ring-2 focus:ring-accent/80 disabled:opacity-50'
const primaryBtn =
  'bg-brand flex items-center justify-center gap-2 rounded-full px-6 py-3 font-bold text-on-accent shadow-[0_8px_24px_-8px_color-mix(in_srgb,var(--color-accent)_55%,transparent)] transition enabled:hover:brightness-110 enabled:active:scale-[0.98] disabled:opacity-60'

/** Genre id → name, for the lists. */
const genreName = new Map(VN_GENRES.map((g) => [g.id, g.name]))

/** Search ignoring capitals and Vietnamese accents ("son tung" finds "Sơn Tùng"). */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
function matches(query: string, ...fields: (string | null | undefined | false | 0)[]) {
  const q = fold(query.trim())
  return !q || fields.some((f) => f && fold(f).includes(q))
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6">
      <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
      {hint && <p className="mt-0.5 text-sm leading-relaxed text-subdued">{hint}</p>}
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  )
}

/** The list of everything added, with search; stays in view beside the form on wide screens. */
function ListPanel({
  title,
  icon,
  total,
  shown,
  query,
  onQuery,
  placeholder,
  empty,
  modal,
  children,
}: {
  title: string
  icon: ReactNode
  total: number
  shown: number
  query: string
  onQuery: (q: string) => void
  placeholder: string
  empty: string
  modal?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="flex flex-col overflow-hidden rounded-3xl bg-surface/80 ring-1 ring-white/[0.08] xl:sticky xl:top-24 xl:max-h-[calc(100vh-7.5rem)]">
      <div className="border-b border-white/[0.07] p-5 pb-4 md:px-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/15 text-accent">{icon}</span>
          <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
          <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 text-xs font-bold tabular-nums text-subdued">
            {query ? `${shown}/${total}` : total}
          </span>
        </div>
        {total > 0 && (
          <label className="relative mt-4 block">
            <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-subdued" />
            <input
              type="search"
              value={query}
              onChange={(e) => onQuery(e.target.value)}
              placeholder={placeholder}
              aria-label={placeholder}
              className={`${inputCls} h-10 rounded-full pl-10 text-sm`}
            />
          </label>
        )}
      </div>
      <ul className="scroll-area min-h-0 flex-1 space-y-1 overflow-y-auto p-2.5 md:p-3">
        {children}
        {!total ? (
          <li className="px-3 py-10 text-center text-sm text-subdued">{empty}</li>
        ) : (
          !shown && <li className="px-3 py-10 text-center text-sm text-subdued">Không tìm thấy “{query}”.</li>
        )}
      </ul>
      {modal}
    </section>
  )
}

/** One row of a list. The whole title and every detail are shown (wrapped, never cut off). */
function ItemRow({
  cover,
  round,
  fallback,
  title,
  subtitle,
  chips,
  actions,
}: {
  cover?: string | null
  round?: boolean
  fallback: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  chips: ReactNode[]
  actions: ReactNode
}) {
  const shape = round ? 'rounded-full' : 'rounded-xl'
  return (
    <li className="group flex items-start gap-3.5 rounded-2xl p-2.5 transition hover:bg-white/[0.045]">
      {cover ? (
        <img src={cover} alt="" loading="lazy" className={`h-14 w-14 shrink-0 object-cover shadow-md ring-1 ring-white/10 ${shape}`} />
      ) : (
        <span className={`flex h-14 w-14 shrink-0 items-center justify-center bg-elevated text-subdued ring-1 ring-white/10 ${shape}`}>
          {fallback}
        </span>
      )}
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-[15px] leading-snug font-bold break-words">{title}</p>
        {subtitle && <p className="mt-0.5 text-sm leading-snug break-words text-subdued">{subtitle}</p>}
        <div className="mt-2 flex flex-wrap gap-1.5">{chips}</div>
      </div>
      <div className="flex shrink-0 gap-0.5 opacity-70 transition group-hover:opacity-100 focus-within:opacity-100">{actions}</div>
    </li>
  )
}

function Chip({ icon, tone, children }: { icon?: ReactNode; tone?: 'accent' | 'warn'; children: ReactNode }) {
  const color =
    tone === 'accent' ? 'bg-accent/12 text-accent' : tone === 'warn' ? 'bg-amber-400/12 text-amber-200' : 'bg-white/[0.07] text-white/75'
  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${color}`}>
      {icon && <span className="shrink-0 opacity-80">{icon}</span>}
      <span className="break-words">{children}</span>
    </span>
  )
}

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: ReactNode }) {
  return (
    <label className="block">
      {label && (
        <span className="mb-1.5 block text-sm font-semibold">
          {label}
          {required && <span className="text-accent"> *</span>}
        </span>
      )}
      {children}
      {hint && <span className="mt-1 block text-xs text-subdued">{hint}</span>}
    </label>
  )
}

/** Artist name box that suggests the artists already added. */
/**
 * Main artists and featured guests ("feat."), like on Spotify, with a preview of
 * how the release will read. Guests go into the title as "(feat. …)" and the
 * release shows under "Có sự góp mặt" on their page, not in their discography.
 */
function CreditsFields({
  title,
  main,
  guests,
  onMain,
  onGuests,
  artists,
  mainHint = 'Nhiều nghệ sĩ thì cách nhau bằng dấu phẩy.',
  song,
}: {
  title: string
  main: string
  guests: string
  onMain: (v: string) => void
  onGuests: (v: string) => void
  artists: DbArtist[]
  mainHint?: string
  /** A song credits everyone (main artists and guests); a release only its main artists. */
  song?: boolean
}) {
  const mains = splitNames(main)
  const featured = guestsOf(main, guests)
  const shownTitle = featured.length ? withFeat(title, featured) : title.trim()
  return (
    <>
      <ArtistInput
        label="Nghệ sĩ chính"
        hint={mainHint}
        value={main}
        onChange={onMain}
        artists={artists}
        required
        placeholder="Ví dụ: Wala, Thắng"
      />
      <ArtistInput
        label="Khách mời (feat.)"
        hint="Không bắt buộc. Tên sẽ có thêm “(feat. …)” và bài nằm ở mục “Có sự góp mặt” của khách mời."
        value={guests}
        onChange={onGuests}
        artists={artists}
        placeholder="Ví dụ: Kế Phúc"
      />
      {shownTitle && mains.length > 0 && (
        <div className="rounded-xl bg-white/[0.04] px-3.5 py-2.5 text-sm ring-1 ring-white/[0.06]">
          <div className="text-[11px] font-semibold tracking-wide text-subdued uppercase">Sẽ hiện là</div>
          <div className="mt-0.5 font-bold break-words">{shownTitle}</div>
          <div className="text-subdued">{song ? [...mains, ...featured].join(', ') : joinNames(mains)}</div>
        </div>
      )}
    </>
  )
}

function ArtistInput({
  label,
  hint,
  value,
  onChange,
  artists,
  placeholder,
  required,
}: {
  label: string
  hint?: string
  value: string
  onChange: (v: string) => void
  artists: DbArtist[]
  placeholder?: string
  required?: boolean
}) {
  const listId = useId()
  return (
    <Field label={label} hint={hint} required={required}>
      <input
        list={listId}
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputCls}
        placeholder={placeholder}
      />
      <datalist id={listId}>
        {artists.map((a) => (
          <option key={a.id} value={a.name} />
        ))}
      </datalist>
    </Field>
  )
}

/** Genres grouped under their headings, in list order. */
const GENRE_SECTIONS = VN_GENRES.reduce<[string, typeof VN_GENRES][]>((acc, g) => {
  const name = g.section ?? 'Khác'
  const last = acc[acc.length - 1]
  if (last?.[0] === name) last[1].push(g)
  else acc.push([name, [g]])
  return acc
}, [])

function GenreSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      <option value="">— Không chọn —</option>
      {GENRE_SECTIONS.map(([section, list]) => (
        <optgroup key={section} label={section}>
          {list.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}

function ReleaseTypeSelect({ value, onChange }: { value: ReleaseType; onChange: (v: ReleaseType) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as ReleaseType)} className={inputCls}>
      <option value="Album">Album</option>
      <option value="EP">EP (đĩa mở rộng)</option>
      <option value="Đĩa đơn">Đĩa đơn</option>
    </select>
  )
}

function BioInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Giới thiệu" hint={`Hiện ở mục Giới thiệu trên trang nghệ sĩ. Xuống dòng để tách đoạn. ${value.length}/3000`}>
      <textarea
        value={value}
        maxLength={3000}
        rows={5}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputCls} h-auto resize-y py-3 leading-relaxed`}
        placeholder="Vài dòng về nghệ sĩ: quê quán, năm ra mắt, những bài hát nổi bật…"
      />
    </Field>
  )
}

function ExplicitToggle({ checked, onChange, available }: { checked: boolean; onChange: (v: boolean) => void; available: boolean }) {
  return (
    <label
      className={`flex items-center gap-3 rounded-2xl bg-elevated p-3 ring-1 ring-white/10 transition ${available ? 'cursor-pointer hover:ring-white/20' : 'opacity-60'}`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={!available}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 accent-[var(--color-accent)]"
      />
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] bg-white/70 text-xs font-bold text-black">E</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">Nội dung nhạy cảm</span>
        <span className="block text-xs text-subdued">
          {available
            ? 'Lời lẽ thô tục hoặc nội dung người lớn. Hiện nhãn E; người nghe có thể tắt để bỏ qua.'
            : 'Chưa dùng được: hãy chạy supabase/features.sql trong Supabase → SQL Editor.'}
        </span>
      </span>
    </label>
  )
}

function VerifiedToggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-elevated p-3 ring-1 ring-white/10 transition hover:ring-white/20">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 accent-[var(--color-accent)]"
      />
      <BadgeCheck size={22} className="shrink-0 text-on-accent" fill="var(--color-accent)" />
      <span className="min-w-0">
        <span className="block text-sm font-semibold">Nghệ sĩ đã xác minh</span>
        <span className="block text-xs text-subdued">Hiện dấu tích xanh cạnh tên, như trên Spotify.</span>
      </span>
    </label>
  )
}

function FilePick({
  label,
  hint,
  accept,
  file,
  onPick,
  icon,
  image,
  round,
  wide,
  required,
  current,
  onClear,
}: {
  label: string
  hint: string
  accept: string
  file: File | null
  onPick: (f: File | null) => void
  icon: ReactNode
  image?: boolean
  /** Preview as a circle (artist pictures). */
  round?: boolean
  /** Preview as a wide picture (artist cover photos). */
  wide?: boolean
  required?: boolean
  /** The file already saved (an image URL), shown until a new one is picked. */
  current?: string | null
  /** Shows a button to take the picture off. */
  onClear?: () => void
}) {
  const picked = useMemo(() => (file && image ? URL.createObjectURL(file) : null), [file, image])
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked)), [picked])
  const preview = picked ?? (image ? current : null)
  return (
    <div>
      <span className="mb-1.5 block text-sm font-semibold">
        {label}
        {required && <span className="text-accent"> *</span>}
      </span>
      <label className="group/pick relative flex cursor-pointer items-center gap-4 rounded-2xl border border-dashed border-white/15 bg-white/[0.025] p-3 transition hover:border-accent/60 hover:bg-accent/[0.04] focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/40">
        {preview ? (
          <img
            src={preview}
            alt=""
            className={`h-16 shrink-0 object-cover ${wide ? 'w-32' : 'w-16'} ${round ? 'rounded-full' : 'rounded-xl'}`}
          />
        ) : (
          <span
            className={`flex h-16 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent transition group-hover/pick:bg-accent/20 ${wide ? 'w-32' : 'w-16'}`}
          >
            {icon}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{file ? file.name : current ? 'Đang dùng' : 'Bấm để chọn file'}</span>
          <span className="block text-xs text-subdued">{hint}</span>
        </span>
        {onClear && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault()
              onClear()
            }}
            className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold hover:bg-red-500/20 hover:text-red-200"
          >
            Bỏ hình
          </button>
        )}
        <input
          type="file"
          accept={accept}
          className="sr-only"
          onChange={(e) => {
            onPick(e.target.files?.[0] ?? null)
            e.target.value = ''
          }}
        />
      </label>
    </div>
  )
}

function SubmitBar({ status, label }: { status: { busy: boolean; msg: string; ok?: boolean }; label: string }) {
  return (
    <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-4 rounded-2xl bg-elevated/85 p-3 pr-5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.8)] ring-1 ring-white/10 backdrop-blur-xl">
      <button disabled={status.busy} className={primaryBtn}>
        {status.busy ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />} {label}
      </button>
      {status.msg && (
        <p role="status" className={`text-sm ${status.busy ? 'text-subdued' : status.ok ? 'text-accent' : 'text-red-300'}`}>
          {status.msg}
        </p>
      )}
    </div>
  )
}

function TabButton({
  active,
  onClick,
  icon,
  count,
  children,
}: {
  active: boolean
  onClick: () => void
  icon: ReactNode
  count?: number
  children: ReactNode
}) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 whitespace-nowrap sm:px-3 text-[13px] font-bold transition sm:flex-none sm:gap-2 sm:px-5 sm:text-sm ${
        active ? 'bg-white text-black shadow-lg' : 'text-white/75 hover:bg-white/[0.07] hover:text-white'
      }`}
    >
      {icon}
      {children}
      {count !== undefined && (
        <span
          className={`rounded-full px-1.5 text-[11px] leading-[18px] tabular-nums ${active ? 'bg-black/10 text-black/70' : 'bg-white/10 text-white/60'}`}
        >
          {count}
        </span>
      )}
    </button>
  )
}

function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-subdued transition hover:bg-white/10 hover:text-white"
    >
      <Pencil size={16} />
    </button>
  )
}

function DeleteButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-subdued transition enabled:hover:bg-red-500/15 enabled:hover:text-red-300 disabled:opacity-30"
    >
      <Trash2 size={16} />
    </button>
  )
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto mt-10 max-w-lg rounded-3xl bg-surface p-7 ring-1 ring-white/10">
      <h1 className="text-xl font-black tracking-tight">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-subdued">{children}</p>
    </div>
  )
}

function Spinner() {
  return (
    <div className="flex justify-center py-20 text-subdued">
      <Loader2 size={28} className="animate-spin" />
    </div>
  )
}
