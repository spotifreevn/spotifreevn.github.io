import { ChevronRight, Headphones } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { ContextCard, GenreTile, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { TrackList } from '../components/TrackList'
import { SpotifyResults } from '../components/SpotifySearch'
import { albums, albumsByGenre, artists, ccGenres, tracks as catalogTracks, vnGenres } from '../data/catalog'
import type { Genre } from '../types'
import { normalize } from '../lib/format'
import { supabase } from '../lib/supabase'
import { PeopleShelf, type Person } from './Social'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { useTrackStore } from '../store/tracks'
import type { PlayContext } from '../types'
import { t } from '../lib/i18n'

export default function Search() {
  const [params] = useSearchParams()
  const q = (params.get('q') ?? '').trim()
  return <div className="px-1 pt-20 pb-10 md:px-4">{q ? <Results q={q} /> : <Browse />}</div>
}

function Browse() {
  return (
    <div className="px-3">
      <header className="fade-up mb-7">
        <div className="text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">{t('Khám phá')}</div>
        <h1 className="mt-1 text-[34px] leading-none font-black tracking-[-0.01em] md:text-[46px]">
          {t('Hôm nay nghe')} <span className="text-brand">{t('gì')}</span>?
        </h1>
      </header>
      <Link
        to="/quiz"
        className="lg-wash-card grain quiz-card group relative isolate mb-9 flex items-center gap-4 overflow-hidden rounded-[24px] p-5 ring-1 ring-white/[0.07] transition hover:ring-white/20 md:p-6"
      >
        <span className="quiz-glow" aria-hidden />
        <span className="bg-brand flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-on-accent shadow-glow transition group-hover:scale-105">
          <Headphones size={26} />
        </span>
        <span className="min-w-0">
          <span className="block text-xl leading-[1.25] font-extrabold tracking-[-0.01em]">{t('Đoán tên bài hát')}</span>
          <span className="block text-sm text-white/70">{t('Nghe một đoạn, đoán đúng tên bài. Thử tai bạn với 10 câu!')}</span>
        </span>
        <ChevronRight size={22} className="ml-auto shrink-0 text-white/60 transition group-hover:translate-x-1 group-hover:text-white" />
      </Link>
      <h2 className="mb-4 text-[22px] font-extrabold tracking-[-0.01em]">{t('Nhạc Việt')}</h2>
      <GenreGrid list={vnGenres} />
      <h2 className="mt-11 mb-4 text-[22px] font-extrabold tracking-[-0.01em]">{t('Nhạc quốc tế tự do')}</h2>
      <GenreGrid list={ccGenres} local />
    </div>
  )
}

function GenreGrid({ list, local = false }: { list: Genre[]; local?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] md:gap-4">
      {list.map((g) => (
        <GenreTile
          key={g.id}
          to={`/genre/${g.id}`}
          name={g.name}
          color={g.color}
          cover={albumsByGenre(g.id)[0]?.cover}
          className="aspect-[1.5]"
        />
      ))}
      {local && <GenreTile to="/local" name={t('Tệp cục bộ')} color="#b3486f" count={t('Nhạc trên máy bạn')} className="aspect-[1.5]" />}
    </div>
  )
}

function Results({ q }: { q: string }) {
  const resolve = useResolveContext()
  const local = useTrackStore((s) => s.local)
  const playlists = useLibrary((s) => s.playlists)
  const needle = normalize(q)
  const match = (...fields: (string | undefined)[]) => fields.some((f) => f && normalize(f).includes(needle))

  const foundTracks = [...catalogTracks, ...local].filter((tk) => match(tk.title, tk.artistName, tk.albumTitle))
  const foundArtists = artists.filter((a) => match(a.name))
  const foundAlbums = albums.filter((a) => match(a.title))
  const foundPlaylists = playlists.filter((p) => match(p.name, p.description))

  const toItems = (list: PlayContext[]) => list.map(resolve).filter((x): x is ResolvedContext => !!x)
  const artistItems = toItems(foundArtists.map((a) => ({ type: 'artist', id: a.id, name: a.name })))
  const albumItems = toItems(foundAlbums.map((a) => ({ type: 'album', id: a.id, name: a.title })))
  const playlistItems = toItems(foundPlaylists.map((p) => ({ type: 'playlist', id: p.id, name: p.name })))

  const top = artistItems[0] ?? albumItems[0] ?? playlistItems[0]
  const searchContext: PlayContext = { type: 'search', id: q, name: t('Tìm kiếm "{0}"', q) }
  const people = useFoundPeople(q)

  if (!foundTracks.length && !top && !people.length) {
    return (
      <>
        <div className="mt-2 mb-6 px-3">
          <h2 className="text-xl font-bold">{t('Spotifree chưa có bài nào cho "{0}"', q)}</h2>
          <p className="mt-1 text-sm text-subdued">{t('Xem kết quả trong kho nhạc Spotify bên dưới.')}</p>
        </div>
        <SpotifyResults q={q} />
      </>
    )
  }

  return (
    <>
      <div className="@container mb-8 px-3">
        <div className="grid gap-6 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          {top && (
            <section>
              <h2 className="mb-3 text-[22px] font-extrabold tracking-[-0.01em]">{t('Kết quả hàng đầu')}</h2>
              <TopResult item={top} />
            </section>
          )}
          {foundTracks.length > 0 && (
            <section className={`min-w-0 ${top ? '' : '@3xl:col-span-2'}`}>
              <h2 className="mb-3 text-[22px] font-extrabold tracking-[-0.01em]">{t('Bài hát')}</h2>
              <div className="-mx-2 md:-mx-6">
                <TrackList
                  rows={foundTracks.slice(0, 4).map((track) => ({ track }))}
                  context={searchContext}
                  showAlbum={false}
                  showHeader={false}
                />
              </div>
            </section>
          )}
        </div>
      </div>
      {artistItems.length > 0 && (
        <Shelf title={t('Nghệ sĩ')}>
          {artistItems.map((i) => (
            <ContextCard key={i.ctx.id} item={i} />
          ))}
        </Shelf>
      )}
      {albumItems.length > 0 && (
        <Shelf title="Album">
          {albumItems.map((i) => (
            <ContextCard key={i.ctx.id} item={i} />
          ))}
        </Shelf>
      )}
      {playlistItems.length > 0 && (
        <Shelf title={t('Danh sách phát')}>
          {playlistItems.map((i) => (
            <ContextCard key={i.ctx.id} item={i} />
          ))}
        </Shelf>
      )}
      <PeopleShelf title={t('Người nghe')} people={people} />
      {foundTracks.length > 4 && (
        <section>
          <h2 className="mb-3 px-3 text-2xl font-bold">{t('Tất cả bài hát')}</h2>
          <TrackList rows={foundTracks.map((track) => ({ track }))} context={searchContext} />
        </section>
      )}
      <SpotifyResults q={q} />
    </>
  )
}

/** Listeners with a public profile whose name matches (after a short pause in typing). */
function useFoundPeople(q: string) {
  const [found, setFound] = useState<{ q: string; people: Person[] }>({ q: '', people: [] })
  useEffect(() => {
    if (!supabase || q.length < 2) return
    let live = true
    const tk = setTimeout(() => {
      void supabase!.rpc('search_profiles', { q }).then(({ data, error }) => {
        if (live && !error) setFound({ q, people: data as Person[] })
      })
    }, 300)
    return () => {
      live = false
      clearTimeout(tk)
    }
  }, [q])
  return found.q === q ? found.people : []
}

function TopResult({ item }: { item: ResolvedContext }) {
  const { playing } = useContextState(item.ctx.type, item.ctx.id)
  const playContextOrToggle = usePlayer((s) => s.playContextOrToggle)
  const kinds: Record<string, string> = { artist: t('Nghệ sĩ'), album: 'Album', playlist: t('Danh sách phát') }
  const kind = kinds[item.ctx.type] ?? ''
  return (
    <Link to={item.to} className="group glass-soft relative block rounded-2xl p-6 transition hover:bg-white/[0.09]">
      {item.cover(`h-28 w-28 shadow-card ${item.round ? '' : 'rounded-xl'}`)}
      <div className="mt-5 truncate text-3xl font-black tracking-[-0.01em]">{item.title}</div>
      <div className="mt-2 text-sm text-subdued">
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold tracking-wide text-white uppercase">{kind}</span>
      </div>
      <div
        className={`absolute right-5 bottom-5 transition-all ${
          playing ? 'opacity-100' : 'translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100'
        }`}
      >
        <PlayButton playing={playing} onClick={() => playContextOrToggle(item.ids, item.ctx)} />
      </div>
    </Link>
  )
}
