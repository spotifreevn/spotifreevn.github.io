import { Copy, LogOut, UserCheck, UserPlus, Users } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { Avatar } from '../components/Account'
import { OutlineButton, PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import type { ResolvedContext } from '../components/contexts'
import { PlaylistCover } from '../components/Cover'
import { pageLink, shareLink } from '../components/LibraryMenu'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { useCoverColor } from '../lib/color'
import { formatTotal } from '../lib/format'
import { supabase } from '../lib/supabase'
import { useAuth } from '../store/auth'
import { useLibrary } from '../store/library'
import { askToSignUp, useContextState, usePlayer } from '../store/player'
import { asPlaylist, editCollab, follow, loadSocial, setPublicProfile, sharedPath, socialError, unfollow, useSocial } from '../store/social'
import { Toggle } from '../components/DisplaySettings'
import { getTrack, useTrackStore } from '../store/tracks'
import { toast, useHeaderColor } from '../store/ui'
import NotFound from './NotFound'
import { viError } from '../lib/errors'
import { t } from '../lib/i18n'

/** A shared playlist as a card (profile pages). */
export const sharedCard = (p: { id: string; name: string; tracks: string[]; collaborative?: boolean }): ResolvedContext => ({
  ctx: { type: 'shared', id: p.id, name: p.name },
  to: sharedPath(p.id),
  title: p.name,
  subtitle: t('{0} • {1} bài hát', p.collaborative ? t('Danh sách cộng tác') : t('Danh sách phát'), p.tracks.length),
  cover: (c) => <PlaylistCover playlist={asPlaylist(p.id, p.name, p.tracks)} className={c} />,
  ids: p.tracks,
})

interface SharedView {
  id: string
  owner: string
  owner_name: string
  owner_public: boolean
  name: string
  description: string
  tracks: string[]
  public: boolean
  collaborative: boolean
  is_owner: boolean
  is_member: boolean
  members: number
  invite: string | null
}

// ---------- /shared/:id ----------

/** A playlist someone shared: anyone with the link can see and play it; collaborators can change it. */
export function SharedPlaylistPage() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const invite = params.get('invite')
  const user = useAuth((s) => s.user)
  const ready = useAuth((s) => s.ready)
  const [view, setView] = useState<SharedView | null | 'missing' | 'error'>(null)
  const [busy, setBusy] = useState(false)
  const local = useTrackStore((s) => s.local)
  const durations = useTrackStore((s) => s.durations)
  const { playing } = useContextState('shared', id)
  /** Your library's id for it, when it's your playlist. */
  const ownLocalId = useSocial((s) => Object.values(s.shared).find((r) => r.id === id)?.local_id)

  const reload = useCallback(async () => {
    if (!supabase) return setView('error')
    const { data, error } = await supabase.rpc('get_shared_playlist', { pid: id })
    if (error) return setView(/invalid input syntax/.test(error.message) ? 'missing' : 'error')
    setView(((data as SharedView[])[0] as SharedView | undefined) ?? 'missing')
  }, [id])

  useEffect(() => {
    if (ready) void reload()
  }, [reload, ready, user?.id])

  const loaded = typeof view === 'object' && view ? view : null
  const rows = useMemo(
    () =>
      (loaded?.tracks ?? []).flatMap((tk, playlistIndex) => {
        const track = getTrack(tk)
        return track ? [{ track, playlistIndex }] : []
      }),
    // `local` so rows refresh when the catalog grows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loaded?.tracks, local],
  )
  const color = useCoverColor(rows[0]?.track.cover)
  useHeaderColor(color)

  if (view === 'missing') return <NotFound />
  if (view === 'error') return <Message title={t('Không mở được danh sách phát')} text={t('Kiểm tra kết nối mạng rồi thử lại.')} />
  if (!loaded) return <div className="px-7 pt-24 text-subdued">{t('Đang tải…')}</div>
  const v = loaded
  const canEdit = v.collaborative && (v.is_owner || v.is_member)
  const total = rows.reduce((s, r) => s + (durations[r.track.id] ?? r.track.duration ?? 0), 0)
  const context = { type: 'shared' as const, id, name: v.name }
  const invited = !!invite && v.collaborative && !v.is_owner && !v.is_member

  const join = async () => {
    if (!user) return askToSignUp()
    setBusy(true)
    const { error } = await supabase!.rpc('join_playlist', { pid: id, code: invite })
    setBusy(false)
    if (error) return toast(socialError(error.message))
    toast(t('Bạn đã tham gia "{0}"', v.name))
    setParams({}, { replace: true })
    await Promise.all([reload(), loadSocial()])
  }
  const leave = async () => {
    const { error } = await supabase!.rpc('leave_playlist', { pid: id })
    if (error) return toast(socialError(error.message))
    toast(t('Đã rời "{0}"', v.name))
    await Promise.all([reload(), loadSocial()])
  }
  const copyToLibrary = () => {
    const lib = useLibrary.getState()
    const pid = lib.createPlaylist(v.name)
    lib.updatePlaylist(pid, { description: v.description })
    lib.addManyToPlaylist(
      pid,
      rows.map((r) => r.track.id),
    )
    toast(t('Đã lưu bản sao "{0}" vào Thư viện', v.name))
  }
  const remove = async (index: number | undefined) => {
    const tk = index === undefined ? undefined : v.tracks[index]
    if (!tk) return
    try {
      const tracks = await editCollab(id, [], [tk])
      setView({ ...v, tracks })
      toast(t('Đã xóa khỏi danh sách phát'))
    } catch (e) {
      toast(viError(e))
    }
  }
  const ownerLink = v.owner_public ? (
    <Link to={`/user/${v.owner}`} className="font-bold text-white hover:underline">
      {v.owner_name}
    </Link>
  ) : (
    <span className="font-bold text-white">{v.owner_name}</span>
  )

  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        kind={v.collaborative ? t('Danh sách cộng tác') : t('Danh sách phát')}
        title={v.name}
        cover={<PlaylistCover playlist={asPlaylist(id, v.name, v.tracks)} className="h-full w-full" />}
        meta={
          <>
            {v.description && <div className="mb-1 w-full text-subdued">{v.description}</div>}
            {ownerLink}
            {v.collaborative && v.members > 0 && (
              <>
                <Dot />
                <span>{t('{0} người cùng thêm bài', v.members + 1)}</span>
              </>
            )}
            {rows.length > 0 && (
              <>
                <Dot />
                <span>{t('{0} bài hát{1}', rows.length, total > 0 ? `, ${formatTotal(total)}` : '')}</span>
              </>
            )}
          </>
        }
      />
      <ActionBar color={color}>
        {rows.length > 0 && (
          <PlayButton
            size="lg"
            playing={playing}
            onClick={() =>
              usePlayer.getState().playContextOrToggle(
                rows.map((r) => r.track.id),
                context,
              )
            }
          />
        )}
        {invited && (
          <button
            onClick={() => void join()}
            disabled={busy}
            className="bg-brand flex h-11 items-center gap-2 rounded-full px-5 font-bold text-on-accent disabled:opacity-60"
          >
            <Users size={18} /> {t('Tham gia cộng tác')}
          </button>
        )}
        {v.is_owner
          ? ownLocalId && (
              <Link to={`/playlist/${ownLocalId}`} className="text-sm font-bold text-subdued hover:text-white">
                {t('Mở trong Thư viện của bạn')}
              </Link>
            )
          : rows.length > 0 && <OutlineButton onClick={copyToLibrary}>{t('Lưu bản sao vào Thư viện')}</OutlineButton>}
        <button
          aria-label={t('Chia sẻ liên kết')}
          title={t('Chia sẻ liên kết')}
          onClick={() => void shareLink(pageLink(sharedPath(id)), v.name)}
          className="rounded-full p-2 text-subdued transition hover:text-white"
        >
          <Copy size={22} />
        </button>
        {v.is_member && (
          <button
            aria-label={t('Rời danh sách cộng tác')}
            title={t('Rời danh sách cộng tác')}
            onClick={() => void leave()}
            className="rounded-full p-2 text-subdued transition hover:text-white"
          >
            <LogOut size={22} />
          </button>
        )}
      </ActionBar>
      {invited && (
        <p className="mx-4 mb-4 rounded-2xl bg-white/[0.06] p-4 text-sm text-white/85 ring-1 ring-white/10 md:mx-7">
          <b>{v.owner_name}</b>{' '}
          {t(
            'mời bạn cùng thêm bài vào danh sách phát này. Sau khi tham gia, bạn thêm bài bằng menu của bài hát → Thêm vào danh sách phát.',
          )}
        </p>
      )}
      {rows.length > 0 ? (
        <TrackList
          rows={rows}
          context={context}
          onRemove={canEdit ? (row) => void remove(row.playlistIndex) : undefined}
          defaultOrder={t('Thứ tự tùy chỉnh')}
        />
      ) : (
        <p className="px-4 text-subdued md:px-7">{t('Danh sách phát này chưa có bài hát nào.')}</p>
      )}
    </div>
  )
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="px-6 pt-28 text-center">
      <h1 className="text-2xl leading-[1.25] font-bold">{title}</h1>
      <p className="mt-2 text-subdued">{text}</p>
    </div>
  )
}

// ---------- /user/:id ----------

interface ProfileView {
  user_id: string
  name: string
  followers: number
  following: number
  i_follow: boolean
  playlists: { id: string; name: string; tracks: string[]; collaborative: boolean }[]
}

/** A listener's public profile: name, followers, their public playlists, and who they follow. */
export function UserPage() {
  const { id = '' } = useParams()
  const user = useAuth((s) => s.user)
  const ready = useAuth((s) => s.ready)
  const [view, setView] = useState<ProfileView | null | 'missing' | 'error'>(null)
  const [people, setPeople] = useState<{ followers: Person[]; following: Person[] }>({ followers: [], following: [] })
  const [busy, setBusy] = useState(false)
  useHeaderColor('#3b2a6b')

  const reload = useCallback(async () => {
    if (!supabase) return setView('error')
    const [p, a, b] = await Promise.all([
      supabase.rpc('profile_view', { u: id }),
      supabase.rpc('profile_people', { u: id, which: 'followers' }),
      supabase.rpc('profile_people', { u: id, which: 'following' }),
    ])
    if (p.error) return setView(/invalid input syntax/.test(p.error.message) ? 'missing' : 'error')
    setView(((p.data as ProfileView[])[0] as ProfileView | undefined) ?? 'missing')
    setPeople({ followers: (a.data ?? []) as Person[], following: (b.data ?? []) as Person[] })
  }, [id])

  useEffect(() => {
    if (ready) void reload()
  }, [reload, ready, user?.id])

  if (view === 'missing')
    return <Message title={t('Không tìm thấy hồ sơ')} text={t('Hồ sơ này không tồn tại hoặc người nghe đã để ở chế độ riêng tư.')} />
  if (view === 'error') return <Message title={t('Không mở được hồ sơ')} text={t('Kiểm tra kết nối mạng rồi thử lại.')} />
  if (!view) return <div className="px-7 pt-24 text-subdued">{t('Đang tải…')}</div>
  const v = view
  const self = user?.id === v.user_id

  const toggleFollow = async () => {
    if (!user) return askToSignUp()
    setBusy(true)
    try {
      if (v.i_follow) await unfollow(v.user_id)
      else await follow(v.user_id)
      toast(v.i_follow ? t('Đã bỏ theo dõi {0}', v.name) : t('Đã theo dõi {0}', v.name))
      await reload()
    } catch (e) {
      toast(e instanceof Error && /row-level/.test(e.message) ? t('Bật hồ sơ công khai của bạn để theo dõi người khác') : viError(e))
    }
    setBusy(false)
  }

  return (
    <div className="pb-10">
      <header
        className="relative isolate overflow-hidden md:rounded-t-[var(--radius-panel)]"
        style={{ background: 'linear-gradient(180deg, #3b2a6b, transparent)' }}
      >
        <div className="flex flex-col items-center gap-5 px-4 pt-20 pb-8 md:flex-row md:items-end md:gap-8 md:px-7 md:pt-24">
          <div className="h-36 w-36 shrink-0 rounded-full text-6xl shadow-[0_24px_60px_-12px_rgba(0,0,0,0.7)] md:h-48 md:w-48 [&>span]:text-6xl">
            <Avatar name={v.name} large />
          </div>
          <div className="min-w-0 text-center md:text-left">
            <span className="text-[13px] font-bold">{t('Hồ sơ')}</span>
            <h1 className="my-3 line-clamp-2 text-5xl leading-[1.25] font-black tracking-[-0.01em] md:text-7xl">{v.name}</h1>
            <div className="flex flex-wrap items-center justify-center gap-x-2 text-sm text-white/85 md:justify-start">
              <span>{t('{0} danh sách phát công khai', v.playlists.length)}</span>
              <Dot />
              <span>{t('{0} người theo dõi', v.followers)}</span>
              <Dot />
              <span>{t('Đang theo dõi {0}', v.following)}</span>
            </div>
          </div>
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-3 px-4 py-6 md:px-7">
        {self ? (
          <Link to="/user/me" className="text-sm font-bold text-subdued hover:text-white">
            {t('Đây là hồ sơ công khai của bạn')}
          </Link>
        ) : (
          <button
            onClick={() => void toggleFollow()}
            disabled={busy}
            className={`flex h-10 items-center gap-2 rounded-full px-5 text-sm font-bold transition disabled:opacity-60 ${
              v.i_follow ? 'bg-white/[0.08] ring-1 ring-white/25 hover:bg-white/[0.14]' : 'bg-white text-black hover:scale-[1.03]'
            }`}
          >
            {v.i_follow ? <UserCheck size={17} /> : <UserPlus size={17} />} {v.i_follow ? t('Đang theo dõi') : t('Theo dõi')}
          </button>
        )}
        <button
          aria-label={t('Chia sẻ hồ sơ')}
          title={t('Chia sẻ hồ sơ')}
          onClick={() => void shareLink(pageLink(`/user/${v.user_id}`), v.name)}
          className="rounded-full p-2 text-subdued transition hover:text-white"
        >
          <Copy size={20} />
        </button>
      </div>
      {v.playlists.length > 0 ? (
        <Shelf title={t('Danh sách phát công khai')}>
          {v.playlists.map((p) => (
            <ContextCard key={p.id} item={sharedCard(p)} />
          ))}
        </Shelf>
      ) : (
        <p className="px-4 pb-6 text-subdued md:px-7">{t('{0} chưa đăng danh sách phát nào lên hồ sơ.', v.name)}</p>
      )}
      <PeopleShelf title={t('Người theo dõi')} people={people.followers} />
      <PeopleShelf title={t('Đang theo dõi')} people={people.following} />
    </div>
  )
}

export interface Person {
  user_id: string
  name: string
}

/** Listeners as round cards linking to their profiles. */
export function PeopleShelf({ title, people }: { title: string; people: Person[] }) {
  if (!people.length) return null
  return (
    <Shelf title={title}>
      {people.map((p) => (
        <Link
          key={p.user_id}
          to={`/user/${p.user_id}`}
          className="lift w-[36vw] max-w-[160px] shrink-0 snap-start rounded-2xl p-2.5 text-center hover:bg-white/[0.06] md:w-[150px] md:p-3"
        >
          <div className="mx-auto mb-3 aspect-square w-full text-4xl [&>span]:text-4xl">
            <Avatar name={p.name} large />
          </div>
          <div className="truncate font-bold">{p.name}</div>
          <div className="text-sm text-subdued">{t('Hồ sơ')}</div>
        </Link>
      ))}
    </Shelf>
  )
}

// ---------- your own profile page (/user/me) ----------

/** "Hồ sơ công khai" switch, your shared playlists, and the listeners you follow / who follow you. */
export function MySocial() {
  const user = useAuth((s) => s.user)
  const { loaded, missing, profile, shared } = useSocial()
  const following = useSocial((s) => s.following)
  const [busy, setBusy] = useState(false)
  const [people, setPeople] = useState<{ followers: Person[]; following: Person[] }>({ followers: [], following: [] })

  useEffect(() => {
    if (!supabase || !user || !loaded || missing) return
    let live = true
    void Promise.all([
      supabase.rpc('profile_people', { u: user.id, which: 'followers' }),
      supabase.rpc('profile_people', { u: user.id, which: 'following' }),
    ]).then(([a, b]) => live && setPeople({ followers: (a.data ?? []) as Person[], following: (b.data ?? []) as Person[] }))
    return () => {
      live = false
    }
  }, [user, loaded, missing, profile?.public, following])

  if (!user || !loaded) return null
  if (missing)
    return (
      <p className="mx-4 mb-6 rounded-2xl bg-white/[0.06] p-4 text-sm text-subdued ring-1 ring-white/10 md:mx-7">
        {t('Hồ sơ công khai và theo dõi người nghe chưa dùng được: quản trị viên cần chạy supabase/features.sql.')}
      </p>
    )
  const on = !!profile?.public
  const mine = Object.values(shared).filter((r) => r.public)
  const toggle = async () => {
    setBusy(true)
    try {
      await setPublicProfile(!on)
      toast(on ? t('Hồ sơ của bạn đã chuyển sang riêng tư') : t('Hồ sơ của bạn đã công khai'))
    } catch (e) {
      toast(viError(e))
    }
    setBusy(false)
  }

  return (
    <>
      <section className="mx-4 mb-6 rounded-2xl bg-white/[0.05] p-4 ring-1 ring-white/10 md:mx-7">
        <Toggle
          label={t('Hồ sơ công khai')}
          hint={t(
            'Người khác tìm thấy và theo dõi được bạn, thấy tên bạn, danh sách phát bạn đăng lên hồ sơ và người bạn theo dõi. Email không bao giờ hiện.',
          )}
          checked={on}
          onChange={() => void (busy ? undefined : toggle())}
        />
        {on && (
          <div className="mt-2 flex flex-wrap items-center gap-3 px-1 text-sm">
            <Link to={`/user/${user.id}`} className="font-bold text-white hover:underline">
              {t('Xem hồ sơ công khai')}
            </Link>
            <button
              onClick={() => void shareLink(pageLink(`/user/${user.id}`), profile?.name ?? '')}
              className="font-bold text-subdued hover:text-white"
            >
              {t('Sao chép liên kết hồ sơ')}
            </button>
          </div>
        )}
      </section>
      {mine.length > 0 && (
        <Shelf title={t('Danh sách phát công khai')} subtitle={on ? undefined : t('Hiện khi hồ sơ của bạn công khai')}>
          {mine.map((r) => (
            <ContextCard key={r.id} item={sharedCard(r)} />
          ))}
        </Shelf>
      )}
      <PeopleShelf title={t('Người nghe bạn theo dõi')} people={people.following} />
      <PeopleShelf title={t('Người theo dõi bạn')} people={people.followers} />
    </>
  )
}
