import { Check, Copy, Loader2, MoreHorizontal, RefreshCw, Share2, UserPlus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { BlendCover } from '../components/BlendCover'
import { PlayButton } from '../components/Buttons'
import { pageLink, useLibraryMenu } from '../components/LibraryMenu'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { useAuth } from '../store/auth'
import { blendInvite, blendName, joinBlend, loadBlends, mixBlend, sqlHint, tasteMatch, useBlends, type Blend } from '../store/blends'
import { useContextState, usePlayer } from '../store/player'
import { getTrack } from '../store/tracks'
import { toast } from '../store/ui'
import { copyText } from '../lib/clipboard'
import { supabase } from '../lib/supabase'
import { viError } from '../lib/errors'
import { t } from '../lib/i18n'

const COLOR = '#7a3bd6'

/** A Giai điệu chung: the mix for its members, or an invite page for everyone else. */
export default function BlendPage() {
  const { id = '' } = useParams()
  const user = useAuth((s) => s.user)
  const authReady = useAuth((s) => s.ready)
  const { list, loaded, missing } = useBlends()
  const blend = list.find((b) => b.id === id)

  // Fresh taste from the other members every time the page opens.
  useEffect(() => {
    if (user) void loadBlends()
  }, [id, user])

  if (!supabase) return <Message title={t('Giai điệu chung chưa dùng được')} text={t('Ứng dụng chưa kết nối máy chủ.')} />
  if (missing) return <Message title={t('Giai điệu chung chưa sẵn sàng')} text={sqlHint()} />
  if (!authReady || (user && !loaded)) return <Loading />
  if (!blend) return <Invite id={id} signedIn={!!user} />
  return <BlendView blend={blend} />
}

function BlendView({ blend }: { blend: Blend }) {
  const { state } = useLocation()
  const user = useAuth((s) => s.user)
  const menu = useLibraryMenu()
  const name = blendName(blend)
  const mix = useMemo(() => mixBlend(blend), [blend])
  const rows = useMemo(() => mix.flatMap((m) => (getTrack(m.id) ? [{ track: getTrack(m.id)! }] : [])), [mix])
  const ids = rows.map((r) => r.track.id)
  const context = { type: 'playlist' as const, id: `blend-${blend.id}`, name }
  const { playing } = useContextState('playlist', context.id)
  const match = tasteMatch(blend)
  const alone = blend.members.length < 2
  const [refreshing, setRefreshing] = useState(false)
  const me = blend.members.find((m) => m.userId === user?.id)

  return (
    <div className="pb-10">
      <PageHeader
        color={COLOR}
        cover={<BlendCover big names={blend.members.map((m) => m.name)} className="h-full w-full" />}
        kind={t('Giai điệu chung')}
        title={name}
        meta={
          <>
            <span className="flex -space-x-2">
              {blend.members.slice(0, 5).map((m, i) => (
                <Avatar key={m.userId} name={m.name} index={i} />
              ))}
            </span>
            <span className="ml-1 font-semibold">{t('{0} thành viên', blend.members.length)}</span>
            {match !== null && (
              <>
                <Dot />
                <span>{t('Độ hợp gu {0}%', match)}</span>
              </>
            )}
            <Dot />
            <span>{t('{0} bài hát', rows.length)}</span>
          </>
        }
      />

      <ActionBar color={COLOR}>
        <PlayButton
          size="lg"
          playing={playing}
          onClick={() => (ids.length ? usePlayer.getState().playContextOrToggle(ids, context) : toast(t('Chưa có bài nào để phát')))}
        />
        <button
          onClick={() => share(blend.id)}
          className="flex items-center gap-2 rounded-full bg-white/[0.08] px-4 py-2 text-sm font-bold transition hover:bg-white/15"
        >
          <UserPlus size={17} /> {t('Mời bạn bè')}
        </button>
        <button
          aria-label={t('Cập nhật')}
          title={t('Cập nhật theo gu mới nhất của mọi người')}
          onClick={async () => {
            setRefreshing(true)
            await loadBlends()
            setRefreshing(false)
            toast(t('Đã cập nhật Giai điệu chung'))
          }}
          className="rounded-full p-2 text-subdued transition hover:text-white"
        >
          <RefreshCw size={22} className={refreshing ? 'animate-spin' : ''} />
        </button>
        <button
          aria-label={t('Tùy chọn khác cho {0}', name)}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            menu.open(r.left, r.bottom + 6, `blend:${blend.id}`)
          }}
          className="rounded-full p-1.5 text-subdued transition hover:text-white"
        >
          <MoreHorizontal size={28} />
        </button>
      </ActionBar>
      {menu.element}

      {alone && <InvitePanel id={blend.id} highlight={!!(state as { invite?: boolean } | null)?.invite} />}

      {rows.length > 0 ? (
        <TrackList rows={rows} context={context} showAlbum />
      ) : (
        <div className="mx-4 rounded-2xl border border-dashed border-white/15 px-6 py-10 text-center md:mx-7">
          <div className="text-lg font-bold">{t('Chưa có bài nào')}</div>
          <p className="mx-auto mt-1 max-w-md text-sm text-subdued">
            {t(
              'Giai điệu chung lấy nhạc từ Bài hát đã thích, danh sách phát, nghệ sĩ và album bạn lưu. Thích vài bài hát rồi bấm nút cập nhật.',
            )}
          </p>
        </div>
      )}

      <section className="mt-10 px-4 md:px-7">
        <h2 className="mb-4 text-[22px] font-extrabold tracking-[-0.01em]">{t('Thành viên')}</h2>
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {blend.members.map((m, i) => {
            const count = mix.filter((tk) => tk.from.includes(m.userId)).length
            return (
              <li key={m.userId} className="glass-soft flex items-center gap-3 rounded-2xl p-3">
                <Avatar name={m.name} index={i} big />
                <div className="min-w-0">
                  <div className="truncate font-bold">
                    {m.name}
                    {m.userId === me?.userId && <span className="font-normal text-subdued"> {t('(bạn)')}</span>}
                  </div>
                  <div className="text-sm text-subdued">
                    {t('{0}{1} bài trong giai điệu', m.userId === blend.owner ? t('Người tạo • ') : '', count)}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
        <p className="mt-4 text-sm text-subdued">
          {t(
            'Bài hát được chọn từ gu của từng người, bài cả nhóm đều thích được xếp lên đầu. Danh sách tự cập nhật khi mọi người thích bài mới.',
          )}
        </p>
      </section>
    </div>
  )
}

/** Copy (or share, on phones) the invite link. */
function share(id: string) {
  const url = pageLink(`/blend/${id}`)
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    navigator.share({ title: t('Giai điệu chung trên Spotifree'), text: t('Tham gia Giai điệu chung với mình nhé!'), url }).catch(() => {})
    return
  }
  void copyText(url).then((ok) => toast(ok ? t('Đã sao chép link mời. Gửi cho bạn bè để họ tham gia.') : t('Không sao chép được')))
}

function InvitePanel({ id, highlight }: { id: string; highlight: boolean }) {
  const url = pageLink(`/blend/${id}`)
  const [copied, setCopied] = useState(false)
  return (
    <div
      className={`mx-4 mb-6 rounded-3xl p-5 ring-1 md:mx-7 md:p-6 ${
        highlight
          ? 'bg-[linear-gradient(135deg,rgba(91,43,224,0.35),rgba(255,122,138,0.2))] ring-white/20'
          : 'bg-white/[0.04] ring-white/10'
      }`}
    >
      <div className="flex items-center gap-2 text-lg font-extrabold">
        <Share2 size={20} /> {t('Mời bạn bè tham gia')}
      </div>
      <p className="mt-1 max-w-xl text-sm text-white/75">
        {t(
          'Gửi link này cho bạn bè (họ cần tài khoản Spotifree). Khi có người tham gia, danh sách sẽ trộn gu nhạc của cả hai. Tối đa 10 người.',
        )}
      </p>
      <div className="mt-4 flex max-w-xl gap-2">
        <input
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          aria-label={t('Link mời')}
          className="h-11 min-w-0 flex-1 rounded-full bg-black/30 px-4 text-sm text-white/85 ring-1 ring-white/10 outline-none"
        />
        <button
          onClick={() =>
            void copyText(url).then((ok) => {
              if (!ok) return toast(t('Không sao chép được'))
              setCopied(true)
              setTimeout(() => setCopied(false), 2000)
            })
          }
          className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-black transition hover:scale-[1.03]"
        >
          {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? t('Đã chép') : t('Sao chép')}
        </button>
      </div>
    </div>
  )
}

/** For people who aren't in the blend yet: who invited them, and a join button. */
function Invite({ id, signedIn }: { id: string; signedIn: boolean }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [names, setNames] = useState<string[] | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    void blendInvite(id).then((n) => live && setNames(n))
    return () => {
      live = false
    }
  }, [id])

  if (names === undefined) return <Loading />
  if (names === null || names.length === 0)
    return (
      <Message
        title={t('Không tìm thấy Giai điệu chung')}
        text={t('Link mời có thể đã hết hạn, hoặc người tạo đã xóa Giai điệu chung này.')}
      />
    )

  const who = names.length > 2 ? t('{0} và {1} người khác', names.slice(0, 2).join(', '), names.length - 2) : names.join(t(' và '))
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4 pt-20 pb-10">
      <div className="w-full max-w-md text-center">
        <BlendCover big names={names} className="mx-auto h-52 w-52 rounded-3xl shadow-[0_30px_80px_-20px_rgba(122,59,214,0.7)]" />
        <div className="mt-6 text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">{t('Giai điệu chung')}</div>
        <h1 className="mt-2 text-3xl font-black tracking-[-0.01em]">{t('{0} mời bạn', who)}</h1>
        <p className="mt-2 text-subdued">
          {t('Tham gia để có một danh sách phát trộn gu nhạc của mọi người, tự cập nhật khi ai đó thích bài mới.')}
        </p>
        {signedIn ? (
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await joinBlend(id)
                toast(t('Đã tham gia Giai điệu chung'))
              } catch (e) {
                toast(viError(e))
              }
              setBusy(false)
            }}
            className="bg-brand mt-6 inline-flex items-center gap-2 rounded-full px-8 py-3.5 font-bold text-on-accent transition hover:scale-[1.03] disabled:opacity-60"
          >
            {busy && <Loader2 size={18} className="animate-spin" />} Tham gia
          </button>
        ) : (
          <div className="mt-6 flex flex-col items-center gap-3">
            <button
              onClick={() => navigate('/signup', { state: { from: pathname } })}
              className="bg-brand rounded-full px-8 py-3.5 font-bold text-on-accent transition hover:scale-[1.03]"
            >
              {t('Đăng ký miễn phí để tham gia')}
            </button>
            <Link to="/login" state={{ from: pathname }} className="text-sm font-semibold text-subdued hover:text-white hover:underline">
              {t('Đã có tài khoản? Đăng nhập')}
            </Link>
          </div>
        )}
      </div>
    </div>
  )
}

const AVATAR_COLORS = ['#ffb547', '#5fd4c4', '#ff6a3d', '#f0709b', '#b49bff', '#ffd166']

function Avatar({ name, index, big = false }: { name: string; index: number; big?: boolean }) {
  return (
    <span
      title={name}
      className={`flex shrink-0 items-center justify-center rounded-full font-bold text-on-accent ring-2 ring-canvas ${
        big ? 'h-11 w-11 text-base' : 'h-7 w-7 text-xs'
      }`}
      style={{ background: AVATAR_COLORS[index % AVATAR_COLORS.length] }}
    >
      {(name.trim()[0] ?? '?').toUpperCase()}
    </span>
  )
}

function Loading() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center pt-16 text-subdued">
      <Loader2 className="animate-spin" />
    </div>
  )
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 pt-20">
      <div className="max-w-md text-center">
        <BlendCover big className="mx-auto h-40 w-40 rounded-3xl" />
        <h1 className="mt-6 text-2xl font-black">{title}</h1>
        <p className="mt-2 text-subdued">{text}</p>
        <Link to="/" className="mt-6 inline-block rounded-full bg-white px-6 py-3 font-bold text-black">
          {t('Về trang chủ')}
        </Link>
      </div>
    </div>
  )
}
