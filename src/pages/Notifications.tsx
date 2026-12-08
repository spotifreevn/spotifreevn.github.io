import { Bell, BellOff, Check, Megaphone, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { Cover } from '../components/Cover'
import { AlbumArtistLinks } from '../components/ArtistLinks'
import { timeAgo } from '../lib/format'
import { markNotificationsSeen, useNotifications, type Notification } from '../lib/notifications'
import { markGiftsSeen } from '../lib/gifts'
import { GiftInbox } from '../components/Gift'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { toast, useHeaderColor } from '../store/ui'
import { t } from '../lib/i18n'

type Filter = 'all' | 'music' | 'app'

/** /notifications ("Có gì mới"): opened from the bell in the top bar. */
export default function NotificationsPage() {
  const { items, seenAt } = useNotifications()
  // What was unread when the page opened stays marked "Mới" while it's open.
  const [since] = useState(seenAt)
  const [filter, setFilter] = useState<Filter>('all')
  const followed = useLibrary((s) => s.followedArtists.length)
  useHeaderColor('#1b3a5c')
  useEffect(() => {
    markNotificationsSeen()
    // Leave the "Mới" badges on screen a moment before marking gifts read.
    const timer = setTimeout(() => void markGiftsSeen(), 4000)
    return () => {
      clearTimeout(timer)
      void markGiftsSeen()
    }
  }, [])

  const shown = items.filter((n) => (filter === 'all' ? true : filter === 'app' ? n.kind === 'app' : n.kind !== 'app'))
  const fromFollowed = shown.filter((n) => n.kind === 'release')
  const others = shown.filter((n) => n.kind !== 'release')

  return (
    <div className="px-4 pt-20 pb-10 md:px-7">
      <h1 className="text-4xl font-black tracking-[-0.01em] md:text-5xl">{t('Có gì mới')}</h1>
      <p className="mt-2 text-subdued">
        {t('Bản phát hành mới từ nghệ sĩ bạn theo dõi, nhạc mới trên Spotifree và tin cập nhật của ứng dụng.')}
      </p>

      <GiftInbox />

      <div role="tablist" className="mt-6 flex gap-2">
        {(
          [
            ['all', t('Tất cả')],
            ['music', t('Âm nhạc')],
            ['app', 'Spotifree'],
          ] as [Filter, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={filter === id}
            onClick={() => setFilter(id)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${
              filter === id ? 'bg-white text-black' : 'bg-white/[0.08] hover:bg-white/[0.14]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {filter !== 'app' && followed === 0 && (
        <div className="mt-6 flex items-center gap-4 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/[0.07]">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
            <Bell size={20} />
          </span>
          <p className="min-w-0 flex-1 text-sm text-subdued">
            <b className="text-white">{t('Theo dõi nghệ sĩ')}</b> {t('bạn thích để được báo ngay khi họ ra bài mới.')}
          </p>
          <Link to="/search" className="shrink-0 rounded-full bg-white px-4 py-2 text-sm font-bold text-black hover:scale-[1.03]">
            {t('Tìm nghệ sĩ')}
          </Link>
        </div>
      )}

      {!shown.length && (
        <div className="mt-16 flex flex-col items-center text-center text-subdued">
          <BellOff size={40} />
          <p className="mt-3 font-semibold text-white">{t('Chưa có gì mới')}</p>
          <p className="mt-1 text-sm">{t('Quay lại sau nhé.')}</p>
        </div>
      )}

      {fromFollowed.length > 0 && <Section title={t('Từ nghệ sĩ bạn theo dõi')} items={fromFollowed} since={since} />}
      {others.length > 0 && (
        <Section
          title={fromFollowed.length ? t('Khác') : filter === 'app' ? t('Tin cập nhật') : t('Mới trên Spotifree')}
          items={others}
          since={since}
        />
      )}
    </div>
  )
}

function Section({ title, items, since }: { title: string; items: Notification[]; since: number }) {
  return (
    <section className="mt-8">
      <h2 className="mb-2 text-xl font-extrabold tracking-tight">{title}</h2>
      <ul className="divide-y divide-white/[0.06]">
        {items.map((n) => (
          <li key={n.id}>{n.album ? <ReleaseRow n={n} unread={n.time > since} /> : <AppRow n={n} unread={n.time > since} />}</li>
        ))}
      </ul>
    </section>
  )
}

function ReleaseRow({ n, unread }: { n: Notification; unread: boolean }) {
  const a = n.album!
  const { playing } = useContextState('album', a.id)
  const saved = useLibrary((s) => s.savedAlbums.includes(a.id))
  const play = () => usePlayer.getState().playContextOrToggle(a.trackIds, { type: 'album', id: a.id, name: a.title })
  return (
    <div className="group flex items-center gap-4 py-4">
      <Link to={`/album/${a.id}`} className="relative shrink-0">
        <Cover spec={a.cover} className="h-20 w-20 rounded-xl shadow-lg md:h-24 md:w-24" />
        {unread && (
          <span className="absolute -top-1 -left-1 h-3.5 w-3.5 rounded-full bg-accent ring-[3px] ring-canvas" aria-label={t('Mới')} />
        )}
      </Link>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-subdued">
          {timeAgo(n.time)} • {n.text}
        </div>
        <Link to={`/album/${a.id}`} className="mt-0.5 line-clamp-2 text-lg leading-snug font-bold hover:underline">
          {a.title}
        </Link>
        <div className="text-sm text-subdued">
          <AlbumArtistLinks album={a} />
        </div>
      </div>
      <button
        aria-label={saved ? t('Bỏ khỏi thư viện') : t('Lưu vào thư viện')}
        title={saved ? t('Bỏ khỏi thư viện') : t('Lưu vào thư viện')}
        onClick={() => {
          const now = useLibrary.getState().toggleSaveAlbum(a.id)
          toast(now ? t('Đã lưu vào thư viện') : t('Đã bỏ khỏi thư viện'))
        }}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-1 transition hover:scale-105 ${
          saved ? 'bg-accent text-on-accent ring-accent' : 'text-subdued ring-white/30 hover:text-white hover:ring-white'
        }`}
      >
        {saved ? <Check size={18} strokeWidth={3} /> : <Plus size={18} />}
      </button>
      <PlayButton playing={playing} onClick={play} />
    </div>
  )
}

function AppRow({ n, unread }: { n: Notification; unread: boolean }) {
  return (
    <Link to="/updates" className="flex items-center gap-4 rounded-xl py-4 transition hover:bg-white/[0.03]">
      <span className="bg-brand relative flex h-20 w-20 shrink-0 items-center justify-center rounded-xl text-on-accent shadow-lg md:h-24 md:w-24">
        <Megaphone size={32} />
        {unread && (
          <span className="absolute -top-1 -left-1 h-3.5 w-3.5 rounded-full bg-accent ring-[3px] ring-canvas" aria-label={t('Mới')} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-subdued">{t('{0} • Tin cập nhật Spotifree', timeAgo(n.time))}</div>
        <div className="mt-0.5 text-lg leading-snug font-bold">{n.title}</div>
        <p className="line-clamp-2 text-sm text-subdued">{n.text}</p>
      </div>
    </Link>
  )
}
