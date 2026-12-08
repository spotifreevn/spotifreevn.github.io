import { Gift as GiftIcon, Link2, Play, Search, Send, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { createPortal } from 'react-dom'
import { Link, useParams } from 'react-router'
import { GIFT_MAX, giftLink, readGiftLink, sendGift, useGifts } from '../lib/gifts'
import { useCoverColor } from '../lib/color'
import { timeAgo } from '../lib/format'
import { t } from '../lib/i18n'
import { supabase } from '../lib/supabase'
import { displayName, useAuth } from '../store/auth'
import { toast } from '../store/ui'
import { useTrack } from '../store/tracks'
import type { Track } from '../types'
import { playTrack } from '../pages/Track'
import { artistNames } from './ArtistLinks'
import { Cover } from './Cover'
import { shareLink } from './LibraryMenu'

/** The gift dialog lives outside menus (they close as soon as you pick an item). */
const useGiftFor = create<{ track: Track | null }>(() => ({ track: null }))
export const openGift = (track: Track) => useGiftFor.setState({ track })

/** Mounted once in App. */
export function GiftHost() {
  const track = useGiftFor((s) => s.track)
  if (!track) return null
  return <GiftDialog key={track.id} track={track} onClose={() => useGiftFor.setState({ track: null })} />
}

interface Person {
  user_id: string
  name: string
}

/** "Gửi tặng bài hát": a few words, then a link to send anywhere, or straight to someone on Spotifree. */
export function GiftDialog({ track, onClose }: { track: Track; onClose: () => void }) {
  const user = useAuth((s) => s.user)
  const [message, setMessage] = useState('')
  const [from, setFrom] = useState(() => displayName(user))
  const [people, setPeople] = useState<Person[]>([])
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Person[]>([])
  const [sending, setSending] = useState<string | null>(null)
  const missing = useGifts((s) => s.missing)
  const color = useCoverColor(track.cover)

  // People you follow, to send to in one click.
  useEffect(() => {
    if (!supabase || !user) return
    let live = true
    void supabase.rpc('profile_people', { u: user.id, which: 'following' }).then(({ data }) => live && setPeople((data ?? []) as Person[]))
    return () => {
      live = false
    }
  }, [user])
  useEffect(() => {
    if (!supabase || q.trim().length < 2) return setFound([])
    let live = true
    const timer = setTimeout(
      () =>
        void supabase!
          .rpc('search_profiles', { q: q.trim() })
          .then(({ data }) => live && setFound(((data ?? []) as Person[]).filter((p) => p.user_id !== user?.id))),
      300,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [q, user])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const link = () => giftLink({ s: track.id, f: from || t('Một người bạn'), m: message })
  const send = async (p: Person) => {
    setSending(p.user_id)
    try {
      await sendGift(p.user_id, track.id, message)
      toast(t('Đã gửi tặng {0} bài "{1}"', p.name, track.title))
      onClose()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setSending(null)
    }
  }
  const list = q.trim().length >= 2 ? found : people

  return createPortal(
    <div
      className="backdrop-in fixed inset-0 z-[70] flex items-end justify-center bg-black/70 p-3 backdrop-blur-md sm:items-center"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal
        aria-label={t('Gửi tặng bài hát')}
        onMouseDown={(e) => e.stopPropagation()}
        className="dialog-in relative flex max-h-[calc(100dvh/var(--zoom)-1.5rem)] w-full max-w-[480px] flex-col overflow-y-auto rounded-[28px] bg-[linear-gradient(180deg,#23222e,#17161f)] p-6 shadow-[0_40px_120px_-20px_rgba(0,0,0,0.9)] ring-1 ring-white/10"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 left-1/2 h-48 w-72 -translate-x-1/2 rounded-full blur-3xl"
          style={{ background: `color-mix(in srgb, ${color} 45%, transparent)` }}
        />
        <button
          aria-label={t('Đóng')}
          onClick={onClose}
          className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full text-subdued hover:bg-white/10 hover:text-white"
        >
          <X size={18} />
        </button>
        <div className="relative flex items-center gap-4">
          <Cover spec={track.cover} className="h-16 w-16 rounded-xl shadow-lg" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] text-accent uppercase">
              <GiftIcon size={13} /> {t('Gửi tặng bài hát')}
            </div>
            <div className="truncate text-lg font-extrabold">{track.title}</div>
            <div className="truncate text-sm text-subdued">{artistNames(track)}</div>
          </div>
        </div>

        <label className="relative mt-5 block text-sm font-bold">
          {t('Lời nhắn')}
          <textarea
            value={message}
            maxLength={GIFT_MAX}
            onChange={(e) => setMessage(e.target.value)}
            rows={3}
            placeholder={t('Bài này làm mình nhớ bạn…')}
            className="mt-1.5 block w-full resize-none rounded-2xl bg-black/30 px-4 py-3 text-[15px] font-normal text-white ring-1 ring-white/10 outline-none placeholder:text-white/30 focus:ring-2 focus:ring-accent"
          />
          <span className="absolute right-3 bottom-2 text-xs font-normal text-subdued tabular-nums">
            {message.length}/{GIFT_MAX}
          </span>
        </label>

        {/* ---- a link, for anyone ---- */}
        <div className="relative mt-5 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/[0.07]">
          <div className="text-sm font-bold">{t('Gửi qua link')}</div>
          <p className="text-xs text-subdued">{t('Dán vào Zalo, Messenger… ai mở cũng thấy thiệp và nghe được bài.')}</p>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <span className="shrink-0 text-subdued">{t('Ký tên')}</span>
            <input
              value={from}
              maxLength={40}
              onChange={(e) => setFrom(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-xl bg-black/30 px-3 text-white ring-1 ring-white/10 outline-none focus:ring-2 focus:ring-accent"
            />
          </label>
          <button
            onClick={() => void shareLink(link(), t('{0} tặng bạn bài "{1}"', from || t('Một người bạn'), track.title))}
            className="bg-brand mt-3 inline-flex h-10 items-center gap-2 rounded-full px-5 text-sm font-bold text-on-accent transition hover:brightness-110"
          >
            <Link2 size={16} /> {t('Sao chép link tặng')}
          </button>
        </div>

        {/* ---- straight to someone on Spotifree ---- */}
        {supabase && user && !missing && (
          <div className="relative mt-4 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/[0.07]">
            <div className="text-sm font-bold">{t('Gửi cho bạn bè trên Spotifree')}</div>
            <p className="text-xs text-subdued">{t('Bài hát hiện trong mục Có gì mới của họ.')}</p>
            <label className="mt-3 flex h-10 items-center gap-2 rounded-xl bg-black/30 px-3 ring-1 ring-white/10 focus-within:ring-2 focus-within:ring-accent">
              <Search size={15} className="text-subdued" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t('Tìm người nghe theo tên')}
                className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/30"
              />
            </label>
            <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto">
              {list.map((p) => (
                <li key={p.user_id} className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-white/[0.05]">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#ffc35a,#ff5f3a)] text-xs font-extrabold text-on-accent">
                    {p.name.trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span>
                  <button
                    disabled={!!sending}
                    onClick={() => void send(p)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-bold transition hover:bg-white/20 disabled:opacity-50"
                  >
                    <Send size={13} /> {sending === p.user_id ? t('Đang gửi…') : t('Tặng')}
                  </button>
                </li>
              ))}
              {!list.length && (
                <li className="px-2 py-2 text-xs text-subdued">
                  {q.trim().length >= 2 ? t('Không tìm thấy ai.') : t('Bạn chưa theo dõi ai. Tìm theo tên ở trên.')}
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

/** /gift/<code>: the card someone sent you, with the song ready to play. */
export function GiftPage() {
  const { code = '' } = useParams()
  const gift = readGiftLink(code)
  const track = useTrack(gift?.s)
  const color = useCoverColor(track?.cover)
  return (
    <div className="px-4 pt-20 pb-24 md:px-7">
      <GiftCard track={track} from={gift?.f || t('Một người bạn')} message={gift?.m ?? ''} color={color} broken={!gift} />
    </div>
  )
}

function GiftCard({
  track,
  from,
  message,
  color,
  broken,
}: {
  track?: Track
  from: string
  message: string
  color: string
  broken?: boolean
}) {
  return (
    <section
      className="lg-wash-card grain quiz-card relative isolate mx-auto max-w-xl overflow-hidden rounded-[28px] p-7 text-center ring-1 ring-white/[0.07] md:p-10"
      style={{ ['--quiz' as string]: color, ['--wash' as string]: color }}
    >
      <div className="quiz-glow" aria-hidden />
      <div className="mx-auto flex w-fit items-center gap-2 rounded-full bg-black/30 px-3 py-1 text-[11px] font-bold tracking-[0.16em] text-white/85 uppercase backdrop-blur">
        <GiftIcon size={13} className="text-accent" /> {t('Quà tặng âm nhạc')}
      </div>
      {broken || !track ? (
        <>
          <h1 className="mt-5 text-3xl leading-[1.25] font-black tracking-[-0.01em]">{t('Không mở được món quà này')}</h1>
          <p className="mt-2 text-white/75">{broken ? t('Link tặng bị thiếu hoặc sai.') : t('Bài hát này không còn trên Spotifree.')}</p>
          <Link to="/" className="bg-brand mt-6 inline-flex rounded-full px-6 py-3 text-sm font-bold text-on-accent">
            {t('Về Trang chủ')}
          </Link>
        </>
      ) : (
        <>
          <h1 className="mt-5 text-[28px] leading-[1.25] font-black tracking-[-0.01em] text-balance md:text-4xl">
            {t('{0} tặng bạn một bài hát', from)}
          </h1>
          <div className="quiz-pop mx-auto mt-7 h-48 w-48 overflow-hidden rounded-3xl shadow-[0_30px_70px_-15px_rgba(0,0,0,0.85)] ring-1 ring-white/15 md:h-56 md:w-56">
            <Cover spec={track.cover} eager className="h-full w-full" />
          </div>
          <div className="mt-5 text-2xl leading-[1.25] font-extrabold tracking-[-0.01em]">{track.title}</div>
          <div className="text-white/70">{artistNames(track)}</div>
          {message && (
            <blockquote className="relative mx-auto mt-6 max-w-md rounded-2xl bg-black/30 px-5 py-4 text-left text-[15px] leading-relaxed text-white/90 ring-1 ring-white/10">
              <span className="text-xs font-bold tracking-[0.12em] text-accent uppercase">{t('Lời nhắn từ {0}', from)}</span>
              <p className="mt-1 whitespace-pre-line">{message}</p>
            </blockquote>
          )}
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <button
              onClick={() => playTrack(track)}
              className="bg-brand flex items-center gap-2 rounded-full py-3.5 pr-7 pl-6 text-base font-bold text-on-accent shadow-glow transition hover:scale-[1.04] hover:brightness-110 active:scale-95"
            >
              <Play size={20} fill="currentColor" /> {t('Nghe ngay')}
            </button>
            <Link
              to={`/track/${encodeURIComponent(track.id)}`}
              className="flex items-center rounded-full bg-white/[0.08] px-5 py-3 text-sm font-bold ring-1 ring-white/10 transition hover:bg-white/[0.14]"
            >
              {t('Xem bài hát')}
            </Link>
          </div>
        </>
      )}
    </section>
  )
}

/** "Quà tặng cho bạn" at the top of Có gì mới. */
export function GiftInbox() {
  const items = useGifts((s) => s.items)
  if (!items.length) return null
  return (
    <section className="mt-6">
      <h2 className="mb-3 flex items-center gap-2 text-xl font-extrabold tracking-[-0.01em]">
        <GiftIcon size={19} className="text-accent" /> {t('Quà tặng cho bạn')}
      </h2>
      <ul className="space-y-2">
        {items.map((g) => (
          <GiftRow key={g.id} g={g} />
        ))}
      </ul>
    </section>
  )
}

function GiftRow({ g }: { g: { id: string; sender_name: string; song_id: string; message: string; created_at: string; seen: boolean } }) {
  const track = useTrack(g.song_id)
  if (!track) return null
  return (
    <li className="flex items-center gap-4 rounded-2xl bg-white/[0.04] p-3 ring-1 ring-white/[0.07]">
      <button
        onClick={() => playTrack(track)}
        aria-label={t('Phát')}
        className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-xl"
      >
        <Cover spec={track.cover} className="h-full w-full" />
        <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
          <Play size={18} fill="currentColor" />
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <div className="text-sm">
          <b>{g.sender_name}</b> {t('tặng bạn')}{' '}
          <Link to={`/track/${encodeURIComponent(track.id)}`} className="font-bold hover:underline">
            {track.title}
          </Link>
          {!g.seen && (
            <span className="ml-2 rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-on-accent uppercase">{t('Mới')}</span>
          )}
        </div>
        {g.message && <p className="mt-0.5 line-clamp-2 text-sm text-white/75">“{g.message}”</p>}
        <div className="mt-0.5 text-xs text-subdued">{timeAgo(g.created_at)}</div>
      </div>
    </li>
  )
}
