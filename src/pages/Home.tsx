import { useMemo } from 'react'
import { Chip, ContextCard, GenreTile, HeroBanner, QuickTile, Shelf } from '../components/Card'
import { LIKED_CONTEXT, useResolveContext, type ResolvedContext } from '../components/contexts'
import {
  albumsByGenre,
  artistsByGenre,
  ccGenres,
  featuredAlbums,
  featuredArtists,
  genreById,
  latestAlbums,
  tracksByArtist,
  tracksByGenre,
  vnGenres,
  albumArtistName,
} from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { greeting } from '../lib/format'
import { useLibrary } from '../store/library'
import { useHeaderColor } from '../store/ui'
import type { PlayContext } from '../types'

/** Changes once a day, so the home page feels fresh without reshuffling on every visit. */
const dayIndex = Math.floor(Date.now() / 86_400_000)

/** The list rotated so a different item comes first each day. */
const rotate = <T,>(list: T[], by = dayIndex) => {
  if (!list.length) return list
  const start = by % list.length
  return [...list.slice(start), ...list.slice(0, start)]
}

const albumCtx = (id: string, name: string): PlayContext => ({ type: 'album', id, name })
const artistCtx = (id: string, name: string): PlayContext => ({ type: 'artist', id, name })
const genreCtx = (id: string, name: string): PlayContext => ({ type: 'genre', id, name: `Mix ${name}` })

export default function Home() {
  const resolve = useResolveContext()
  const recent = useLibrary((s) => s.recent)
  const playlists = useLibrary((s) => s.playlists)

  const artistsToday = useMemo(() => rotate(featuredArtists), [])
  // Spotlight: an uploaded artist, or a free album while nothing has been uploaded yet.
  const hero = artistsToday[0]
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
      ...artistsToday.slice(1, 9).map((a) => artistCtx(a.id, a.name)),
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

  const today = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="relative pb-8">
      {/* Color wash behind the top of the page, taken from the featured artist. */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[520px] transition-colors duration-700"
        style={{ background: `linear-gradient(to bottom, color-mix(in srgb, ${heroColor} 55%, transparent), transparent)` }}
      />

      <div className="relative px-4 pt-20 md:px-7">
        <header className="fade-up mb-5">
          <div className="text-[13px] font-semibold text-white/60 first-letter:uppercase">{today}</div>
          <h1 className="mt-1 text-[34px] leading-none font-black tracking-[-0.04em] md:text-[46px]">{greeting()}</h1>
        </header>

        <div className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
          <Chip to="/" active>
            Tất cả
          </Chip>
          {vnGenres.map((g) => (
            <Chip key={g.id} to={`/genre/${g.id}`}>
              {g.name}
            </Chip>
          ))}
        </div>

        {heroItem && (hero || heroAlbum) && (
          <div className="fade-up mb-9" style={{ animationDelay: '60ms' }}>
            {hero ? (
              <HeroBanner
                item={heroItem}
                cover={hero.cover}
                eyebrow="Nghệ sĩ nổi bật hôm nay"
                description={`${genreById[hero.genre]?.name} • ${tracksByArtist(hero.id).length} bài hát`}
                moreLabel="Xem nghệ sĩ"
              />
            ) : (
              <HeroBanner
                item={heroItem}
                cover={heroAlbum!.cover}
                eyebrow="Album nổi bật hôm nay"
                description={`${albumArtistName(heroAlbum!)} • ${heroAlbum!.trackIds.length} bài hát`}
              />
            )}
          </div>
        )}

        <div className="mb-3 text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">Nghe tiếp</div>
        <div className="mb-11 grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-3 2xl:grid-cols-4">
          {resolveAll(quick).map((item) => (
            <QuickTile key={`${item.ctx.type}:${item.ctx.id}`} item={item} />
          ))}
        </div>
      </div>

      <div className="relative">
        {recent.length > 0 && (
          <Shelf title="Nghe gần đây" subtitle="Lịch sử của bạn">
            {resolveAll(recent.slice(0, 12)).map((item) => (
              <ContextCard key={`${item.ctx.type}:${item.ctx.id}`} item={item} />
            ))}
          </Shelf>
        )}

        {latestAlbums.length > 0 && (
          <Shelf title="Mới phát hành" subtitle="Vừa cập nhật">
            {resolveAll(latestAlbums.slice(0, 16).map((a) => albumCtx(a.id, a.title))).map((item) => (
              <ContextCard key={item.ctx.id} item={item} />
            ))}
          </Shelf>
        )}

        {vnGenres.length > 1 && (
          <Shelf title="Mix nhạc Việt" subtitle="Dành cho bạn">
            {resolveAll(vnGenres.map((g) => genreCtx(g.id, g.name))).map((item) => (
              <ContextCard key={item.ctx.id} item={item} />
            ))}
          </Shelf>
        )}

        {artistsByGenre('genz').length > 0 && (
          <Shelf title="Gen Z đang nghe gì" subtitle="Nghệ sĩ Gen Z" to="/genre/genz">
            {resolveAll(rotate(artistsByGenre('genz')).map((a) => artistCtx(a.id, a.name))).map((item) => (
              <ContextCard key={item.ctx.id} item={item} />
            ))}
          </Shelf>
        )}

        {vnGenres.length > 0 && (
          <section className="mb-11 px-4 md:px-7">
            <div className="mb-1 text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">Theo tâm trạng</div>
            <h2 className="mb-4 text-[22px] font-extrabold tracking-[-0.02em] md:text-[26px]">Khám phá thể loại</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
              {vnGenres.map((g) => (
                <GenreTile
                  key={g.id}
                  to={`/genre/${g.id}`}
                  name={g.name}
                  color={g.color}
                  cover={albumsByGenre(g.id)[0]?.cover}
                  count={`${tracksByGenre(g.id).length} bài hát`}
                  className="aspect-[1.55]"
                />
              ))}
            </div>
          </section>
        )}

        {artistsToday.length > 0 && (
          <Shelf title="Nghệ sĩ Việt" subtitle="Hôm nay">
            {resolveAll(artistsToday.slice(0, 16).map((a) => artistCtx(a.id, a.name))).map((item) => (
              <ContextCard key={item.ctx.id} item={item} />
            ))}
          </Shelf>
        )}

        {vnGenres.map((g, i) => {
          const items = resolveAll(
            rotate(albumsByGenre(g.id), dayIndex + i)
              .slice(0, 14)
              .map((a) => albumCtx(a.id, a.title)),
          )
          if (items.length < 2) return null
          const names = artistsByGenre(g.id)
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
            <h2 className="text-2xl font-black tracking-[-0.03em] md:text-3xl">Nhạc quốc tế tự do</h2>
            <p className="mt-1 mb-6 max-w-xl text-sm text-subdued">
              Nghệ sĩ độc lập khắp thế giới — nghe trọn bài, không quảng cáo, cả khi khóa màn hình.
            </p>
          </div>
          <div className="-mx-0">
            <Shelf title="Mix quốc tế">
              {resolveAll(ccGenres.map((g) => genreCtx(g.id, g.name))).map((item) => (
                <ContextCard key={item.ctx.id} item={item} />
              ))}
            </Shelf>
            <Shelf title="Album nổi bật">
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
      <p>Nhạc Việt trên Spotifree do quản trị viên tải lên.</p>
      <p>
        Nhạc quốc tế tự do là nhạc của các nghệ sĩ độc lập trên{' '}
        <a href="https://www.jamendo.com" target="_blank" rel="noreferrer" className="underline hover:text-white">
          Jamendo
        </a>
        , phát hành theo giấy phép{' '}
        <a href="https://creativecommons.org/licenses/" target="_blank" rel="noreferrer" className="underline hover:text-white">
          Creative Commons
        </a>{' '}
        và được tìm qua{' '}
        <a href="https://openverse.org" target="_blank" rel="noreferrer" className="underline hover:text-white">
          Openverse
        </a>
        .
      </p>
    </footer>
  )
}
