import { Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { TrackList } from '../components/TrackList'
import { genreById } from '../data/catalog'
import { formatPlays } from '../lib/plays'
import { supabase } from '../lib/supabase'
import { useAuth } from '../store/auth'
import { useContextState, usePlayer } from '../store/player'
import { getTrack } from '../store/tracks'
import { useHeaderColor } from '../store/ui'
import { locale, t } from '../lib/i18n'

interface Review {
  year: number
  seconds: number
  plays: number
  songs: number
  artists: number
  since: string | null
  top_songs: { song_id: string; plays: number; seconds: number }[]
  top_artists: { artist_id: string; plays: number; seconds: number; songs: number }[]
  top_genre: string | null
  years: number[]
}

const thisYear = () => Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 4))
const minutes = (s: number) => Math.round(s / 60)

/** "Tổng kết năm": the member's own year in music, from what they listened to on Spotifree. */
export default function WrappedPage() {
  const { ready, user } = useAuth()
  const { pathname } = useLocation()
  const [year, setYear] = useState(thisYear)
  const [state, setState] = useState<{ year: number; review: Review | null; error?: string } | null>(null)
  const resolve = useResolveContext()
  useHeaderColor('#5b2a86')

  useEffect(() => {
    if (!supabase || !user) return
    let live = true
    void supabase.rpc('my_year_in_review', { y: year }).then(({ data, error }) => {
      if (!live) return
      if (error)
        return setState({
          year,
          review: null,
          error: /schema cache|does not exist|function/i.test(error.message)
            ? t('Tổng kết năm chưa dùng được: quản trị viên cần chạy supabase/features.sql.')
            : t('Không tải được tổng kết. Kiểm tra kết nối mạng rồi thử lại.'),
        })
      setState({ year, review: data as Review })
    })
    return () => {
      live = false
    }
  }, [user, year])

  const review = state?.year === year ? state.review : null
  const topTracks = useMemo(
    () => (review?.top_songs ?? []).flatMap((s) => (getTrack(`db-${s.song_id}`) ? [{ ...s, track: getTrack(`db-${s.song_id}`)! }] : [])),
    [review],
  )
  const context = { type: 'wrapped' as const, id: String(year), name: t('Top bài hát {0} của bạn', year) }
  const { playing } = useContextState('wrapped', String(year))

  if (ready && !user) return <Navigate to="/login" state={{ from: pathname }} replace />

  const artistItems = (review?.top_artists ?? []).flatMap((a): { item: ResolvedContext; minutes: number }[] => {
    const item = resolve({ type: 'artist', id: `db-ar-${a.artist_id}`, name: '' })
    return item ? [{ item, minutes: minutes(a.seconds) }] : []
  })
  const years = [...new Set([thisYear(), ...(review?.years ?? [])])].sort((a, b) => b - a)

  return (
    <div className="pb-12">
      <header
        className="relative isolate overflow-hidden px-4 pt-20 pb-10 md:rounded-t-[var(--radius-panel)] md:px-7 md:pt-24"
        style={{
          background:
            'radial-gradient(80% 120% at 0% 0%, color-mix(in srgb, var(--color-accent) 60%, transparent), transparent 70%), radial-gradient(60% 90% at 100% 0%, color-mix(in srgb, var(--color-violet) 55%, transparent), transparent 70%), linear-gradient(180deg, #3a1d5c, transparent)',
        }}
      >
        <span className="inline-flex items-center gap-1.5 rounded-full bg-black/25 px-3 py-1 text-[11px] font-bold tracking-[0.16em] uppercase">
          <Sparkles size={13} /> {t('Tổng kết năm')}
        </span>
        <h1 className="mt-3 text-5xl leading-[1.25] font-black tracking-[-0.01em] md:text-7xl">{t('Năm {0} của bạn', year)}</h1>
        <p className="mt-2 max-w-xl text-white/80">
          {t('Những gì bạn đã nghe trên Spotifree. Chỉ mình bạn xem được; không tính lúc bạn bật Nghe riêng tư.')}
        </p>
        {years.length > 1 && (
          <div className="mt-5 flex flex-wrap gap-2">
            {years.map((y) => (
              <button
                key={y}
                onClick={() => setYear(y)}
                aria-pressed={y === year}
                className={`rounded-full px-4 py-1.5 text-sm font-bold transition ${y === year ? 'bg-white text-black' : 'bg-black/25 hover:bg-black/40'}`}
              >
                {y}
              </button>
            ))}
          </div>
        )}
      </header>

      {!state || state.year !== year ? (
        <p className="px-4 text-subdued md:px-7">{t('Đang tải…')}</p>
      ) : state.error ? (
        <p className="px-4 text-subdued md:px-7">{state.error}</p>
      ) : !review || !review.seconds ? (
        <div className="px-4 md:px-7">
          <h2 className="text-xl leading-[1.25] font-bold">{t('Chưa có gì để tổng kết')}</h2>
          <p className="mt-2 max-w-xl text-subdued">
            {t('Hãy nghe nhạc trên Spotifree khi đã đăng nhập: thời gian nghe, bài hát và nghệ sĩ bạn nghe nhiều nhất sẽ hiện ở đây.')}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 px-4 md:grid-cols-4 md:px-7">
            <Stat value={formatPlays(minutes(review.seconds))} label={t('phút nghe nhạc')} />
            <Stat value={formatPlays(review.plays)} label={t('lượt nghe')} />
            <Stat value={formatPlays(review.songs)} label={t('bài hát khác nhau')} />
            <Stat value={formatPlays(review.artists)} label={t('nghệ sĩ')} />
          </div>
          {review.top_genre && genreById[review.top_genre] && (
            <p className="mt-6 px-4 text-lg md:px-7">
              {t('Thể loại bạn nghe nhiều nhất:')} <b className="text-accent">{genreById[review.top_genre].name}</b>
            </p>
          )}
          {topTracks.length > 0 && (
            <section className="mt-10">
              <div className="mb-3 flex items-center gap-4 px-4 md:px-7">
                <PlayButton
                  playing={playing}
                  onClick={() =>
                    usePlayer.getState().playContextOrToggle(
                      topTracks.map((tk) => tk.track.id),
                      context,
                    )
                  }
                />
                <h2 className="text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em]">{t('Bài hát bạn nghe nhiều nhất')}</h2>
              </div>
              <TrackList rows={topTracks.map((tk) => ({ track: tk.track }))} context={context} sortable={false} />
            </section>
          )}
          {artistItems.length > 0 && (
            <div className="mt-8">
              <Shelf title={t('Nghệ sĩ bạn nghe nhiều nhất')}>
                {artistItems.map(({ item, minutes: m }) => (
                  <ContextCard key={item.ctx.id} item={item} subtitle={t('{0} phút', formatPlays(m))} />
                ))}
              </Shelf>
            </div>
          )}
          {review.since && (
            <p className="mt-6 px-4 text-sm text-subdued md:px-7">
              {t(
                'Tính từ {0}, ngày Spotifree bắt đầu ghi lại việc nghe nhạc của bạn.',
                new Date(review.since).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }),
              )}
            </p>
          )}
        </>
      )}
    </div>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-2xl bg-white/[0.06] p-4 ring-1 ring-white/10">
      <div className="text-3xl leading-[1.25] font-black tracking-[-0.01em] text-white md:text-4xl">{value}</div>
      <div className="mt-1 text-sm text-subdued">{label}</div>
    </div>
  )
}
