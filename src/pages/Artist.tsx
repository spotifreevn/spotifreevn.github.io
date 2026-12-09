import { BadgeCheck, ExternalLink, MoreHorizontal, Shuffle, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { OutlineButton, PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { Cover } from '../components/Cover'
import { useLibraryMenu } from '../components/LibraryMenu'
import { ActionBar } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import {
  albumArtistIds,
  albums,
  albumsByArtist,
  artistById,
  artistsByGenre,
  catalogTrackById,
  genreById,
  tracksByArtist,
} from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { formatCompact, formatPlays, usePlaysAdded } from '../lib/plays'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { toast, useHeaderColor } from '../store/ui'
import type { Artist } from '../types'
import NotFound from './NotFound'
import { QuickListenButton } from '../components/QuickListen'
import { sortRows, useListSort } from '../lib/trackSort'
import { t } from '../lib/i18n'

type DiscoFilter = 'popular' | 'album' | 'single'

export default function ArtistPage() {
  const { id = '' } = useParams()
  const artist = artistById[id]
  const following = useLibrary((s) => s.followedArtists.includes(id))
  const { playing } = useContextState('artist', id)
  const shuffle = usePlayer((s) => s.shuffle)
  const resolve = useResolveContext()
  const menu = useLibraryMenu()
  const [expanded, setExpanded] = useState(false)
  const [filter, setFilter] = useState<DiscoFilter>('popular')
  const [showAll, setShowAll] = useState(false)
  const [about, setAbout] = useState(false)
  const playsAdded = usePlaysAdded()

  // Most played first, like Spotify's "Phổ biến".
  const all = useMemo(() => tracksByArtist(id).sort((a, b) => (b.plays ?? 0) - (a.plays ?? 0)), [id])
  const hasPlays = all.some((tk) => tk.plays !== undefined)
  // A chosen order ("Sắp xếp") applies to all the artist's songs, then the first ones show.
  const [sort] = useListSort(`artist:${id}`)
  const rows = useMemo(
    () =>
      sortRows(
        all.map((track) => ({ track })),
        sort,
      ).slice(0, expanded ? 50 : 5),
    [all, sort, expanded],
  )
  // The header's colour comes from the wide photo when there is one.
  const colorSpec = useMemo(() => (artist ? { ...artist.cover, image: artist.banner ?? artist.cover.image } : undefined), [artist])
  const color = useCoverColor(colorSpec)
  useHeaderColor(color)

  useEffect(() => {
    setFilter('popular')
    setShowAll(false)
    setExpanded(false)
    setAbout(false)
  }, [id])

  if (!artist) return <NotFound />
  const context = { type: 'artist' as const, id, name: artist.name }
  const totalPlays = all.reduce((n, tk) => n + (tk.plays ?? 0) + (playsAdded[tk.id] ?? 0), 0)
  const listeners = artist.monthlyListeners

  const releases = discography(id, artist.name)
  const latest = releases.newest[0]
  const shown =
    filter === 'album'
      ? releases.newest.filter((a) => a.type === 'Album')
      : filter === 'single'
        ? releases.newest.filter((a) => a.type !== 'Album')
        : releases.popular
  const hasAlbums = releases.newest.some((a) => a.type === 'Album')
  const hasSingles = releases.newest.some((a) => a.type !== 'Album')
  const cards = shown.flatMap((a) => {
    const item = resolve({ type: 'album', id: a.id, name: a.title })
    if (!item) return []
    const subtitle =
      filter === 'popular' && a === latest && releases.newest.length > 1
        ? t('Bản phát hành mới nhất • {0}', t(a.type))
        : [a.year, t(a.type)].filter(Boolean).join(' • ')
    return [{ item, subtitle }]
  })

  const appearsOn = albums
    .filter((a) => !albumArtistIds(a).includes(id) && a.trackIds.some((tk) => catalogTrackById[tk]?.artistIds?.includes(id)))
    .flatMap((a) => {
      const item = resolve({ type: 'album', id: a.id, name: a.title })
      return item ? [{ item, subtitle: [a.year, t(a.type)].filter(Boolean).join(' • ') }] : []
    })
  const related = artistsByGenre(artist.genre)
    .filter((a) => a.id !== id)
    .map((a) => resolve({ type: 'artist', id: a.id, name: a.name }))
    .filter((x): x is ResolvedContext => !!x)
  const genre = genreById[artist.genre]
  const statLine = listeners
    ? t('{0} người nghe hằng tháng', formatCompact(listeners))
    : totalPlays > 0
      ? t('{0} lượt nghe', formatPlays(totalPlays))
      : t('{0} bài hát • {1} bản phát hành', all.length, releases.newest.length)
  const aboutImage = artist.cover.image ?? artist.banner
  const showAbout = !!(artist.bio || listeners) && !!aboutImage

  const chip = (value: DiscoFilter, label: string) => (
    <button
      key={value}
      onClick={() => setFilter(value)}
      aria-pressed={filter === value}
      className={`shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition ${
        filter === value ? 'bg-white text-black' : 'bg-white/[0.08] text-white hover:bg-white/[0.14]'
      }`}
    >
      {label}
    </button>
  )

  return (
    <div className="pb-10">
      {artist.banner ? (
        <BannerHeader artist={artist} color={color} statLine={statLine} />
      ) : (
        <header className="grain @container relative isolate flex min-h-[340px] items-end overflow-hidden md:min-h-[420px] md:rounded-t-[var(--radius-panel)]">
          <div className="lg-wash absolute inset-0 -z-20" style={{ background: color, ['--wash' as string]: color }} />
          {artist.cover.image && (
            <img
              src={artist.cover.image}
              alt=""
              aria-hidden
              className="absolute inset-0 -z-10 h-full w-full object-cover object-[center_25%] opacity-60 [mask-image:linear-gradient(to_bottom,black_30%,transparent)]"
            />
          )}
          <div className="artist-shade lg-fade-b absolute inset-0 -z-10 bg-gradient-to-t from-canvas via-transparent to-black/30" />
          <div className="flex w-full flex-col items-center gap-5 px-4 pt-24 pb-7 md:flex-row md:items-end md:gap-7 md:px-7">
            <div className="bg-brand fade-up shrink-0 rounded-full p-[3px] shadow-[0_20px_60px_-10px_rgba(0,0,0,0.7)]">
              <Cover spec={artist.cover} round eager className="h-36 w-36 ring-4 ring-canvas md:h-48 md:w-48" />
            </div>
            <div className="fade-up min-w-0 text-center md:text-left" style={{ animationDelay: '60ms' }}>
              <span className="inline-block rounded-full bg-black/30 px-3 py-1 text-[11px] font-bold tracking-[0.16em] uppercase backdrop-blur">
                {t('Nghệ sĩ{0}', genre && ` • ${genre.name}`)}
              </span>
              <h1
                className={`mt-3 leading-[1.25] font-black tracking-[-0.01em] [overflow-wrap:anywhere] title-shadow ${nameSize(artist.name)}`}
              >
                {artist.name}
              </h1>
              {artist.verified && <Verified className="mt-4 justify-center md:justify-start" />}
              <div className={`text-[15px] font-medium text-white/85 ${artist.verified ? 'mt-2' : 'mt-3'}`}>{statLine}</div>
            </div>
          </div>
        </header>
      )}

      <ActionBar color={color}>
        <PlayButton
          size="lg"
          playing={playing}
          onClick={() =>
            usePlayer.getState().playContextOrToggle(
              all.map((tk) => tk.id),
              context,
            )
          }
        />
        {latest && (
          <Link
            to={`/album/${latest.id}`}
            title={t('Bản phát hành mới nhất: {0}', latest.title)}
            aria-label={t('Bản phát hành mới nhất: {0}', latest.title)}
            className="hidden shrink-0 rounded-[10px] p-[3px] ring-2 ring-white/25 transition hover:scale-105 hover:ring-white/60 sm:block"
          >
            <Cover spec={latest.cover} className="h-12 w-12 rounded-[7px]" />
          </Link>
        )}
        <button
          aria-label={shuffle ? t('Tắt trộn bài') : t('Bật trộn bài')}
          aria-pressed={shuffle}
          title={shuffle ? t('Tắt trộn bài') : t('Bật trộn bài')}
          onClick={() => {
            usePlayer.getState().toggleShuffle()
            toast(usePlayer.getState().shuffle ? t('Đã bật trộn bài') : t('Đã tắt trộn bài'))
          }}
          className={`relative rounded-full p-1.5 transition hover:scale-105 ${shuffle ? 'text-accent' : 'text-subdued hover:text-white'}`}
        >
          <Shuffle size={26} />
          {shuffle && <span className="absolute -bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-accent" />}
        </button>
        <OutlineButton
          onClick={() =>
            toast(useLibrary.getState().toggleFollow(id) ? t('Đã theo dõi {0}', artist.name) : t('Đã bỏ theo dõi {0}', artist.name))
          }
        >
          {following ? t('Đang theo dõi') : t('Theo dõi')}
        </OutlineButton>
        <QuickListenButton tracks={all.slice(0, 20)} context={context} title={t('Phổ biến của {0}', artist.name)} />
        <button
          aria-label={t('Tùy chọn khác cho {0}', artist.name)}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            menu.open(r.left, r.bottom + 6, `artist:${id}`)
          }}
          className="rounded-full p-1.5 text-subdued transition hover:text-white"
        >
          <MoreHorizontal size={28} />
        </button>
        {artist.sourceUrl && (
          <a
            href={artist.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 text-sm font-semibold text-subdued transition hover:text-white"
          >
            <ExternalLink size={16} /> {artist.sourceUrl.includes('youtube.com') ? 'YouTube' : 'Jamendo'}
          </a>
        )}
      </ActionBar>
      {menu.element}

      <h2 className="mt-3 mb-3 px-4 text-[22px] font-extrabold tracking-[-0.01em] md:mt-5 md:mb-4 md:px-7 md:text-[26px]">
        {t('Phổ biến')}
      </h2>
      <TrackList rows={rows} context={context} showPlays={hasPlays} presorted defaultOrder={t('Phổ biến nhất')} />
      {all.length > 5 && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="glass-soft mt-3 ml-4 rounded-full px-4 py-2 text-[13px] font-bold text-white/85 transition hover:bg-white/10 md:ml-7"
        >
          {expanded ? t('Ẩn bớt') : t('Xem tất cả {0} bài', all.length)}
        </button>
      )}

      <div className="mt-10">
        {releases.newest.length > 0 && (
          <Shelf
            title={t('Danh sách đĩa nhạc')}
            wrap={showAll}
            chips={
              hasAlbums && hasSingles
                ? [chip('popular', t('Bản phát hành nổi tiếng')), chip('album', 'Album'), chip('single', t('Đĩa đơn và Đĩa mở rộng (EP)'))]
                : undefined
            }
            action={
              cards.length > 5 ? (
                <button
                  onClick={() => setShowAll(!showAll)}
                  className="rounded-full px-3 py-1.5 text-[13px] font-semibold text-subdued transition hover:bg-white/[0.06] hover:text-white"
                >
                  {showAll ? t('Ẩn bớt') : t('Hiện tất cả')}
                </button>
              ) : undefined
            }
          >
            {cards.map(({ item, subtitle }) => (
              <ContextCard key={item.ctx.id} item={item} subtitle={subtitle} />
            ))}
          </Shelf>
        )}
        {appearsOn.length > 0 && (
          <Shelf title={t('Có sự góp mặt của {0}', artist.name)}>
            {appearsOn.map(({ item, subtitle }) => (
              <ContextCard key={item.ctx.id} item={item} subtitle={subtitle} />
            ))}
          </Shelf>
        )}

        {showAbout && (
          <section className="mb-11 px-4 md:px-7">
            <h2 className="mb-4 text-[22px] font-extrabold tracking-[-0.01em] md:text-[26px]">{t('Giới thiệu')}</h2>
            <button
              onClick={() => setAbout(true)}
              className="group relative block aspect-[4/3] w-full max-w-[960px] overflow-hidden rounded-2xl text-left ring-1 ring-white/10 sm:aspect-[16/9]"
            >
              <img
                src={aboutImage}
                alt={t('Ảnh {0}', artist.name)}
                loading="lazy"
                className="absolute inset-0 h-full w-full object-cover object-[center_25%] transition duration-700 group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-5 md:p-8">
                {!!listeners && (
                  <div className="text-[15px] font-bold md:text-lg">{t('{0} người nghe hằng tháng', formatPlays(listeners))}</div>
                )}
                {artist.bio && <p className="mt-2 line-clamp-3 max-w-[680px] text-sm text-white/85 md:text-[15px]">{artist.bio}</p>}
              </div>
            </button>
          </section>
        )}

        {related.length > 0 && (
          <Shelf title={t('Fan cũng thích')}>
            {related.map((i) => (
              <ContextCard key={i.ctx.id} item={i} />
            ))}
          </Shelf>
        )}
      </div>

      {about && <AboutDialog artist={artist} image={aboutImage} onClose={() => setAbout(false)} />}
    </div>
  )
}

/** Spotify-style top of the page: the wide photo fills it, the name sits on it. */
function BannerHeader({ artist, color, statLine }: { artist: Artist; color: string; statLine: string }) {
  return (
    <header className="grain @container relative isolate flex min-h-[360px] items-end overflow-hidden md:min-h-[min(48vh,480px)] md:rounded-t-[var(--radius-panel)]">
      <div className="lg-wash absolute inset-0 -z-20" style={{ background: color, ['--wash' as string]: color }} />
      <img
        src={artist.banner}
        alt=""
        aria-hidden
        className="lg-fade-b absolute inset-0 -z-10 h-full w-full object-cover object-[center_30%]"
      />
      <div className="lg-fade-b absolute inset-0 -z-10 bg-gradient-to-t from-black/70 via-black/5 to-black/35" />
      <div className="flex w-full flex-col items-start gap-5 px-4 pt-28 pb-7 md:flex-row md:items-end md:gap-7 md:px-7 md:pb-8">
        {/* The artist's own photo in front of the wide banner; without one, the banner photo itself
            (never an album cover standing in for the artist). */}
        <div className="bg-brand fade-up shrink-0 rounded-full p-[3px] shadow-[0_20px_60px_-10px_rgba(0,0,0,0.75)]">
          <img
            src={artist.photo ?? artist.banner}
            alt={artist.name}
            className={`h-28 w-28 rounded-full object-cover ring-4 ring-black/60 md:h-40 md:w-40 xl:h-48 xl:w-48 ${artist.photo ? '' : 'object-[center_30%]'}`}
          />
        </div>
        <div className="fade-up min-w-0" style={{ animationDelay: '60ms' }}>
          <h1
            className={`leading-[1.25] font-black tracking-[-0.01em] [overflow-wrap:anywhere] title-shadow ${nameSize(artist.name, true)}`}
          >
            {artist.name}
          </h1>
          {artist.verified && <Verified className="mt-3 md:mt-4" />}
          <div className={`title-shadow text-[15px] font-medium text-white/90 md:text-base ${artist.verified ? 'mt-2.5' : 'mt-4'}`}>
            {statLine}
          </div>
        </div>
      </div>
    </header>
  )
}

function Verified({ className = '' }: { className?: string }) {
  return (
    <div className={`title-shadow flex items-center gap-2 text-[15px] font-bold md:text-base ${className}`}>
      <BadgeCheck
        size={30}
        className="shrink-0 text-on-accent drop-shadow-[0_2px_6px_rgba(0,0,0,0.35)]"
        fill="var(--color-accent)"
        strokeWidth={2}
        aria-hidden
      />
      {t('Nghệ sĩ đã xác minh')}
    </div>
  )
}

/** Sized by the page panel's width (not the window's): with the side panels open it can be narrow. */
function nameSize(name: string, big = false) {
  if (name.length > 12) return 'text-4xl @3xl:text-5xl @5xl:text-6xl'
  if (name.length > 7) return big ? 'text-5xl @3xl:text-7xl @5xl:text-[84px]' : 'text-5xl @3xl:text-6xl @5xl:text-7xl'
  return big ? 'text-6xl @3xl:text-8xl @5xl:text-[112px]' : 'text-5xl @3xl:text-7xl @5xl:text-[96px]'
}

/**
 * "Bản phát hành nổi tiếng" chosen by hand, by the artist's name: release titles, in the order shown.
 * Spotifree's play counts are still too small to tell which releases are popular (most have a handful
 * of plays), so for these artists the admin's choice is used. Others: albums, then singles and EPs.
 */
const POPULAR_RELEASES: Record<string, string[]> = {
  Ngọt: ['Gieo', '3 (tuyển tập nhạc Ngọt mới trẻ sôi động 2019)', 'Cho Tôi Lang Thang', "Ng'bthg", 'Ngọt'],
}
const fold = (s: string) => s.normalize('NFC').toLowerCase().trim()

/**
 * An artist's releases, newest first: by year, then by title (Suýt 1 before Suýt 2), then by when they
 * were added. "Popular": the hand-picked list when there is one, otherwise the albums then the singles
 * and EPs, each newest first.
 */
function discography(artistId: string, artistName: string) {
  const own = albumsByArtist(artistId)
  // Uploads are listed newest first, so a bigger index means added earlier.
  const order = new Map(albums.map((a, i) => [a.id, i]))
  const byTitle = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' })
  const newest = [...own].sort(
    (a, b) => (b.year ?? 0) - (a.year ?? 0) || byTitle.compare(a.title, b.title) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
  )
  const picked = POPULAR_RELEASES[Object.keys(POPULAR_RELEASES).find((n) => fold(n) === fold(artistName)) ?? '']
  const chosen = picked?.flatMap((title) => newest.find((a) => fold(a.title) === fold(title)) ?? [])
  const popular = chosen?.length ? chosen : [...newest.filter((a) => a.type === 'Album'), ...newest.filter((a) => a.type !== 'Album')]
  return { newest, popular }
}

function AboutDialog({ artist, image, onClose }: { artist: Artist; image?: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal
        aria-label={t('Giới thiệu {0}', artist.name)}
        onClick={(e) => e.stopPropagation()}
        className="scroll-area relative max-h-[88vh] w-full max-w-[760px] overflow-y-auto rounded-3xl bg-popover shadow-2xl ring-1 ring-white/10"
      >
        <button
          aria-label={t('Đóng')}
          autoFocus
          onClick={onClose}
          className="absolute top-3 right-3 z-10 rounded-full bg-black/50 p-2 backdrop-blur transition hover:bg-black/70"
        >
          <X size={20} />
        </button>
        {image && <img src={image} alt={t('Ảnh {0}', artist.name)} className="aspect-[16/9] w-full object-cover object-[center_25%]" />}
        <div className="p-6 md:p-8">
          {artist.verified && <Verified className="mb-2" />}
          <h2 className="text-3xl font-black tracking-[-0.01em]">{artist.name}</h2>
          {!!artist.monthlyListeners && (
            <div className="mt-4">
              <div className="text-3xl font-extrabold">{formatPlays(artist.monthlyListeners)}</div>
              <div className="text-sm text-subdued">{t('người nghe hằng tháng')}</div>
            </div>
          )}
          {artist.bio ? (
            <p className="mt-5 leading-relaxed whitespace-pre-line text-white/85">{artist.bio}</p>
          ) : (
            <p className="mt-5 text-subdued">{t('Chưa có phần giới thiệu.')}</p>
          )}
        </div>
      </div>
    </div>
  )
}
