import { Headphones, Link2, LogOut, Radio, Users } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { jamPath, joinJam, leaveJam, startJam, useJam, type JamPerson } from '../lib/jam'
import { t } from '../lib/i18n'
import { supabase } from '../lib/supabase'
import { useAuth } from '../store/auth'
import { askToSignUp, usePlayer } from '../store/player'
import { useTrack } from '../store/tracks'
import { artistNames } from './ArtistLinks'
import { Cover } from './Cover'
import { pageLink, shareLink } from './LibraryMenu'

const signedOut = () => !!supabase && !useAuth.getState().user

function Face({ p, size = 'h-7 w-7' }: { p: JamPerson; size?: string }) {
  return p.avatar ? (
    <img
      src={p.avatar}
      alt=""
      title={p.name}
      referrerPolicy="no-referrer"
      className={`${size} rounded-full object-cover ring-2 ring-[#1b1a24]`}
    />
  ) : (
    <span
      title={p.name}
      className={`${size} flex items-center justify-center rounded-full bg-[linear-gradient(135deg,#ffc35a,#ff5f3a)] text-[11px] font-extrabold text-on-accent ring-2 ring-[#1b1a24]`}
    >
      {p.name.trim().charAt(0).toUpperCase()}
    </span>
  )
}

const invite = (id: string) => void shareLink(pageLink(jamPath(id)), t('Nghe cùng mình trên Spotifree'))

/** "Nghe cùng nhau": start a Jam with what's playing, then invite friends with the link. */
export function JamStartButton({ className = '' }: { className?: string }) {
  const id = useJam((s) => s.id)
  const navigate = useNavigate()
  if (!supabase) return null
  return (
    <button
      onClick={() => {
        if (signedOut()) return askToSignUp()
        const room = id ?? startJam()
        navigate(jamPath(room))
      }}
      className={`glass-soft inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-bold whitespace-nowrap transition hover:bg-white/10 ${className}`}
    >
      <Radio size={16} className="text-accent" /> {id ? t('Phòng Jam') : t('Nghe cùng nhau')}
    </button>
  )
}

/** While in a Jam: a small bar over the page with who's in, the invite link and the way out. */
export function JamBar() {
  const { id, role, people, status } = useJam()
  if (!id) return null
  const host = people.find((p) => p.host)
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-3">
      <div className="liquid-pop pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-[#1b1a24]/90 py-1.5 pr-1.5 pl-3 shadow-[0_16px_40px_-10px_rgba(0,0,0,0.8)] ring-1 ring-white/10 backdrop-blur-xl">
        <Link to={jamPath(id)} className="flex min-w-0 items-center gap-2" title={t('Mở phòng Jam')}>
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${status === 'live' ? 'bg-accent stage-live' : status === 'error' ? 'bg-red-400' : 'bg-white/40'}`}
          />
          <span className="truncate text-sm font-bold">
            {status === 'error'
              ? t('Mất kết nối Jam')
              : role === 'host'
                ? t('Jam của bạn')
                : host
                  ? t('Đang nghe cùng {0}', host.name)
                  : t('Đang vào Jam…')}
          </span>
          <span className="flex -space-x-2">
            {people.slice(0, 4).map((p) => (
              <Face key={p.key} p={p} />
            ))}
          </span>
          {people.length > 4 && <span className="text-xs font-bold text-subdued">+{people.length - 4}</span>}
        </Link>
        <button
          onClick={() => invite(id)}
          title={t('Sao chép link mời')}
          className="flex h-8 items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-bold whitespace-nowrap transition hover:bg-white/20"
        >
          <Link2 size={14} /> {t('Mời')}
        </button>
        <button
          onClick={leaveJam}
          title={role === 'host' ? t('Kết thúc Jam') : t('Rời Jam')}
          aria-label={role === 'host' ? t('Kết thúc Jam') : t('Rời Jam')}
          className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white"
        >
          <LogOut size={15} />
        </button>
      </div>
    </div>
  )
}

/** /jam/<code>: the invitation (join), or the room once you're in it. */
export function JamPage() {
  const { id = '' } = useParams()
  const jam = useJam()
  const inside = jam.id === id
  const currentId = usePlayer((s) => s.currentId)
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const userQueue = usePlayer((s) => s.userQueue)
  const track = useTrack(inside ? currentId : null)
  const navigate = useNavigate()

  // A wrong or empty code: nothing to join.
  useEffect(() => {
    if (!/^[a-z0-9]{4,16}$/.test(id)) navigate('/', { replace: true })
  }, [id, navigate])

  const upcoming = [...userQueue, ...queue.slice(index + 1)].slice(0, 8)
  const host = jam.people.find((p) => p.host)

  return (
    <div className="px-4 pt-20 pb-24 md:px-7">
      <section className="lg-wash-card grain quiz-card relative isolate mx-auto max-w-3xl overflow-hidden rounded-[28px] p-6 ring-1 ring-white/[0.07] md:p-10">
        <div className="quiz-glow" aria-hidden />
        <div className="flex w-fit items-center gap-2 rounded-full bg-black/30 px-3 py-1 text-[11px] font-bold tracking-[0.16em] text-white/85 uppercase backdrop-blur">
          <Radio size={13} className="text-accent" /> {t('Nghe cùng nhau')}
        </div>

        {!inside ? (
          <>
            <h1 className="mt-4 text-[34px] leading-[1.25] font-black tracking-[-0.01em] text-balance md:text-5xl">
              {t('Bạn được mời vào')} <span className="text-brand">{t('một Jam')}</span>
            </h1>
            <p className="mt-3 max-w-xl text-white/75">
              {t(
                'Mọi người trong phòng nghe cùng một bài, cùng lúc, dù ở đâu. Ai cũng có thể tạm dừng, chuyển bài hay thêm bài vào hàng chờ chung.',
              )}
            </p>
            <button
              onClick={() => {
                if (signedOut()) return askToSignUp()
                joinJam(id)
              }}
              className="bg-brand mt-8 flex items-center gap-2 rounded-full py-3.5 pr-7 pl-6 text-base font-bold text-on-accent shadow-glow transition hover:scale-[1.04] hover:brightness-110 active:scale-95"
            >
              <Headphones size={20} /> {t('Tham gia Jam')}
            </button>
            {jam.id && <p className="mt-4 text-sm text-subdued">{t('Tham gia phòng này sẽ rời phòng Jam bạn đang ở.')}</p>}
          </>
        ) : (
          <>
            <h1 className="mt-4 text-[34px] leading-[1.25] font-black tracking-[-0.01em] text-balance md:text-5xl">
              {jam.role === 'host' ? t('Jam của bạn') : t('Jam của {0}', host?.name ?? '…')}
            </h1>
            <p className="mt-2 text-white/75">
              {jam.status === 'live'
                ? jam.role === 'host'
                  ? t('Gửi link cho bạn bè: ai vào cũng nghe đúng bài bạn đang phát.')
                  : t('Bạn đang nghe cùng mọi người. Tạm dừng, chuyển bài hay thêm bài đều áp dụng cho cả phòng.')
                : jam.status === 'error'
                  ? t('Không kết nối được phòng Jam. Kiểm tra mạng rồi thử lại.')
                  : t('Đang kết nối…')}
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                onClick={() => invite(id)}
                className="bg-brand flex items-center gap-2 rounded-full py-3 pr-6 pl-5 text-sm font-bold text-on-accent shadow-glow transition hover:brightness-110"
              >
                <Link2 size={17} /> {t('Sao chép link mời')}
              </button>
              <button
                onClick={leaveJam}
                className="flex items-center gap-2 rounded-full bg-white/[0.08] px-5 py-3 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/[0.14]"
              >
                <LogOut size={17} /> {jam.role === 'host' ? t('Kết thúc Jam') : t('Rời Jam')}
              </button>
            </div>

            <h2 className="mt-8 mb-3 flex items-center gap-2 text-sm font-bold tracking-[0.14em] text-subdued uppercase">
              <Users size={15} /> {t('{0} người trong phòng', jam.people.length)}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {jam.people.map((p) => (
                <li key={p.key} className="flex items-center gap-2 rounded-full bg-black/25 py-1 pr-3.5 pl-1 ring-1 ring-white/[0.07]">
                  <Face p={p} size="h-8 w-8" />
                  <span className="text-sm font-semibold">{p.name}</span>
                  {p.host && (
                    <span className="rounded-full bg-accent/20 px-2 py-0.5 text-[10px] font-bold text-accent uppercase">
                      {t('Chủ phòng')}
                    </span>
                  )}
                </li>
              ))}
            </ul>

            {track && (
              <>
                <h2 className="mt-8 mb-3 text-sm font-bold tracking-[0.14em] text-subdued uppercase">{t('Đang phát')}</h2>
                <div className="flex items-center gap-4 rounded-2xl bg-black/25 p-3 ring-1 ring-white/[0.07]">
                  <Cover spec={track.cover} className="h-16 w-16 rounded-xl" />
                  <div className="min-w-0">
                    <div className="truncate text-lg font-bold">{track.title}</div>
                    <div className="truncate text-sm text-subdued">{artistNames(track)}</div>
                  </div>
                </div>
              </>
            )}
            {upcoming.length > 0 && <UpNext ids={upcoming} />}
          </>
        )}
      </section>
    </div>
  )
}

function UpNext({ ids }: { ids: string[] }) {
  return (
    <>
      <h2 className="mt-6 mb-2 text-sm font-bold tracking-[0.14em] text-subdued uppercase">{t('Tiếp theo')}</h2>
      <ol className="space-y-1">
        {ids.map((id, i) => (
          <UpNextRow key={`${i}-${id}`} id={id} />
        ))}
      </ol>
    </>
  )
}

function UpNextRow({ id }: { id: string }) {
  const tk = useTrack(id)
  if (!tk) return null
  return (
    <li className="flex items-center gap-3 rounded-xl px-2 py-1.5">
      <Cover spec={tk.cover} className="h-10 w-10 rounded-lg" />
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">{tk.title}</div>
        <div className="truncate text-xs text-subdued">{artistNames(tk)}</div>
      </div>
    </li>
  )
}
