import { locale, t } from '../lib/i18n'
import { useMemo, useState } from 'react'
import { ArtistStage } from '../components/ArtistStage'
import { SpotifyHome } from '../components/SpotifyHome'
import { Chip, ContextCard, GenreTile, HeroBanner, QuickTile, Shelf } from '../components/Card'
import { LIKED_CONTEXT, useResolveContext, type ResolvedContext } from '../components/contexts'
import {
  albumsByGenre,
  artistsByGenre,
  ccGenres,
  featuredAlbums,
  featuredArtists,
  latestAlbums,
  tracksByGenre,
  vnGenres,
  wellKnownOnly,
  albumArtistName,
} from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { greeting } from '../lib/format'
import { useLibrary } from '../store/library'
import { useHeaderColor } from '../store/ui'
import type { PlayContext } from '../types'

/** Changes once a day: which free album is the spotlight while nothing has been uploaded. */
const dayIndex = Math.floor(Date.now() / 86_400_000)

const albumCtx = (id: string, name: string): PlayContext => ({ type: 'album', id, name })
const artistCtx = (id: string, name: string): PlayContext => ({ type: 'artist', id, name })
const genreCtx = (id: string, name: string): PlayContext => ({ type: 'genre', id, name: `Mix ${name}` })

export default function Home() {
  const resolve = useResolveContext()
  const recent = useLibrary((s) => s.recent)
  const playlists = useLibrary((s) => s.playlists)

  // Every artist with songs, in today's order: newest releases first in line (see catalog).
  const artistsToday = featuredArtists
  // Spotlight: an uploaded artist, or a free album while nothing has been uploaded yet.
  // The stage takes turns between the first few; the page's colour follows whoever is on it.
  const stageArtists = artistsToday.slice(0, 5)
  const [pickedIndex, setStageIndex] = useState(0)
  const stageIndex = Math.min(pickedIndex, Math.max(0, stageArtists.length - 1))
  const hero = stageArtists[stageIndex]
  const heroAlbum = hero ? undefined : featuredAlbums[dayIndex % Math.max(1, featuredAlbums.length)]
  const heroColor = useCoverColor(hero?.cover ?? heroAlbum?.cover)
  useHeaderColor(heroColor)

  const resolveAll = (list: PlayContext[]) => list.map(resolve).filter((x): x is ResolvedContext => !!x)

  const quick = useMemo(() => {
    const seen = new Set<string>()
    const all: PlayContext[] = [
      LIKED_CONTEXT,
      ...recent,
      ...playlists.map((p) => ({ type: 'playlist' as const, id: p.id, name: p.name })),
      ...artistsToday.slice(5, 13).map((a) => artistCtx(a.id, a.name)),
      ...featuredAlbums.slice(0, 8).map((a) => albumCtx(a.id, a.title)),
    ]
    return all
      .filter((c) => {
        const key = `${c.type}:${c.id}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .slice(0, 8)
  }, [recent, playlists, artistsToday])

  const heroItem = hero ? resolve(artistCtx(hero.id, hero.name)) : heroAlbum ? resolve(albumCtx(heroAlbum.id, heroAlbum.title)) : null

  const today = new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="relative pb-8">
      {/* Color wash behind the top of the page, taken from the featured artist. */}
      <div
        className="lg-wash pointer-events-none absolute inset-x-0 top-0 h-[520px] transition-colors duration-700"
        style={{
          background: `linear-gradient(to bottom, color-mix(in srgb, ${heroColor} 55%, transparent), transparent)`,
          ['--wash' as string]: heroColor,
        }}
      />

      <div className="relative px-4 pt-20 md:px-7">
        <header className="fade-up mb-5">
          <div className="text-[13px] font-semibold text-white/60 first-letter:uppercase">{today}</div>
          <h1 className="mt-1 text-[34px] leading-none font-black tracking-[-0.01em] md:text-[46px]">{greeting()}</h1>
        </header>

        <div className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
          <Chip to="/" active>
            {t('Tất cả')}
          </Chip>
          <Chip to="/kho-nhac">{t('Kho nhạc')}</Chip>
          {vnGenres.map((g) => (
            <Chip key={g.id} to={`/genre/${g.id}`}>
              {g.name}
            </Chip>
          ))}
        </div>

        {heroItem && (hero || heroAlbum) && (
          <div className="fade-up mb-9" style={{ animationDelay: '60ms' }}>
            {hero ? (
              <ArtistStage artists={stageArtists} index={stageIndex} onIndex={setStageIndex} />
            ) : (
              <HeroBanner
                item={heroItem}
                cover={heroAlbum!.cover}
                eyebrow={t('Album nổi bật hôm nay')}
                description={t('{0} • {1} bài hát', albumArtistName(heroAlbum!), heroAlbum!.trackIds.length)}
              />
            )}
          </div>
        )}

        <div className="mb-3 text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">{t('Nghe tiếp')}</div>
        <div className="mb-11 grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-3 2xl:grid-cols-4">
          {resolveAll(quick).map((item) => (
            <QuickTile key={`${item.ctx.type}:${item.ctx.id}`} item={item} />
          ))}
        </div>
      </div>

      <div className="relative">
        <SpotifyHome />

        {recent.length > 0 && (
          <Shelf title={t('Nghe gần đây')} subtitle={t('Lịch sử của bạn')}>
            {resolveAll(recent.slice(0, 12)).map((item) => (
              <ContextCard key={`${item.ctx.type}:${item.ctx.id}`} item={item} />
            ))}
          </Shelf>
        )}

        {latestAlbums.length > 0 && (
          <Shelf title={t('Mới phát hành')} subtitle={t('Vừa cập nhật')}>
            {resolveAll(latestAlbums.slice(0, 16).map((a) => albumCtx(a.id, a.title))).map((item) => (
              <ContextCard key={item.ctx.id} item={item} />
            ))}
          </Shelf>
        )}

        {vnGenres.length > 1 && (
          <Shelf title={t('Mix nhạc Việt')} subtitle={t('Dành cho bạn')}>
            {resolveAll(vnGenres.map((g) => genreCtx(g.id, g.name))).map((item) => (
              <ContextCard key={item.ctx.id} item={item} />
            ))}
          </Shelf>
        )}

        {artistsByGenre('genz').length > 0 && (
          <Shelf title={t('Gen Z đang nghe gì')} subtitle={t('Nghệ sĩ Gen Z')} to="/genre/genz">
            {resolveAll(artistsByGenre('genz').map((a) => artistCtx(a.id, a.name))).map((item) => (
              <ContextCard key={item.ctx.id} item={item} />
            ))}
          </Shelf>
        )}

        {vnGenres.length > 0 && (
          <section className="mb-11 px-4 md:px-7">
            <div className="mb-1 text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">{t('Theo tâm trạng')}</div>
            <h2 className="mb-4 text-[22px] font-extrabold tracking-[-0.01em] md:text-[26px]">{t('Khám phá thể loại')}</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
              {vnGenres.map((g) => (
                <GenreTile
                  key={g.id}
                  to={`/genre/${g.id}`}
                  name={g.name}
                  color={g.color}
                  cover={albumsByGenre(g.id)[0]?.cover}
                  count={t('{0} bài hát', tracksByGenre(g.id).length)}
                  className="aspect-[1.55]"
                />
              ))}
            </div>
          </section>
        )}

        {artistsToday.length > 0 && (
          <Shelf title={t('Nghệ sĩ Việt')} subtitle={t('Nổi bật')}>
            {resolveAll(artistsToday.slice(0, 16).map((a) => artistCtx(a.id, a.name))).map((item) => (
              <ContextCard key={item.ctx.id} item={item} />
            ))}
          </Shelf>
        )}

        {vnGenres.map((g) => {
          const items = resolveAll(
            albumsByGenre(g.id)
              .slice(0, 14)
              .map((a) => albumCtx(a.id, a.title)),
          )
          if (items.length < 2) return null
          const names = wellKnownOnly(artistsByGenre(g.id))
            .slice(0, 3)
            .map((a) => a.name)
            .join(', ')
          return (
            <Shelf key={g.id} title={g.name} subtitle={names} to={`/genre/${g.id}`}>
              {items.map((item) => (
                <ContextCard key={item.ctx.id} item={item} />
              ))}
            </Shelf>
          )
        })}

        <div className="glass-soft mx-4 mt-4 mb-9 rounded-[26px] pt-7 md:mx-7">
          <div className="px-6 md:px-7">
            <div className="mb-1 text-[11px] font-bold tracking-[0.16em] text-accent uppercase">Creative Commons</div>
            <h2 className="text-2xl font-black tracking-[-0.01em] md:text-3xl">{t('Nhạc quốc tế tự do')}</h2>
            <p className="mt-1 mb-6 max-w-xl text-sm text-subdued">
              {t('Nghệ sĩ độc lập khắp thế giới — nghe trọn bài, không quảng cáo, cả khi khóa màn hình.')}
            </p>
          </div>
          <div className="-mx-0">
            <Shelf title={t('Mix quốc tế')}>
              {resolveAll(ccGenres.map((g) => genreCtx(g.id, g.name))).map((item) => (
                <ContextCard key={item.ctx.id} item={item} />
              ))}
            </Shelf>
            <Shelf title={t('Album nổi bật')}>
              {resolveAll(featuredAlbums.map((a) => albumCtx(a.id, a.title))).map((item) => (
                <ContextCard key={item.ctx.id} item={item} />
              ))}
            </Shelf>
          </div>
        </div>

        <Credits />
      </div>
    </div>
  )
}

export function Credits() {
  return (
    <footer className="mx-4 mt-2 space-y-2 border-t border-white/[0.07] pt-6 text-xs leading-relaxed text-subdued md:mx-7">
      <p>{t('Nhạc Việt trên Spotifree do quản trị viên tải lên.')}</p>
      <p>
        {t('Nhạc quốc tế tự do là nhạc của các nghệ sĩ độc lập trên{0}', ' ')}
        <a href="https://www.jamendo.com" target="_blank" rel="noreferrer" className="underline hover:text-white">
          Jamendo
        </a>
        {t(', phát hành theo giấy phép{0}', ' ')}
        <a href="https://creativecommons.org/licenses/" target="_blank" rel="noreferrer" className="underline hover:text-white">
          Creative Commons
        </a>
        {t('{0}và được tìm qua{1}', ' ', ' ')}
        <a href="https://openverse.org" target="_blank" rel="noreferrer" className="underline hover:text-white">
          Openverse
        </a>
        .
      </p>
    </footer>
  )
}
