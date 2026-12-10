import { ExternalLink, Heart } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { GlassIconButton, PlayButton } from '../components/Buttons'
import { ContextCard, Shelf } from '../components/Card'
import { useResolveContext, type ResolvedContext } from '../components/contexts'
import { Cover } from '../components/Cover'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { QuickListenButton } from '../components/QuickListen'
import { AlbumArtistLinks } from '../components/ArtistLinks'
import { albumArtistIds, albumArtistName, albumById, albumsByArtist, albumsByGenre, artistById, genreById } from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { formatTotal } from '../lib/format'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { useTracks } from '../store/tracks'
import { toast } from '../store/ui'
import NotFound from './NotFound'
import { t } from '../lib/i18n'

export default function AlbumPage() {
  const { id = '' } = useParams()
  const album = albumById[id]
  const tracks = useTracks(album?.trackIds ?? [])
  const saved = useLibrary((s) => s.savedAlbums.includes(id))
  const { playing } = useContextState('album', id)
  const resolve = useResolveContext()
  const rows = useMemo(() => tracks.map((track) => ({ track })), [tracks])
  const color = useCoverColor(album?.cover)

  if (!album) return <NotFound />
  const artist = artistById[album.artistId]
  const total = tracks.reduce((sum, tk) => sum + (tk.duration ?? 0), 0)
  const context = { type: 'album' as const, id, name: album.title }
  const licenses = [...new Set(tracks.map((tk) => tk.license).filter(Boolean))]

  const toItems = (list: (typeof album)[]) =>
    list.map((a) => resolve({ type: 'album', id: a.id, name: a.title })).filter((x): x is ResolvedContext => !!x)
  const mainIds = albumArtistIds(album)
  const moreByArtist = toItems(albumsByArtist(artist.id).filter((a) => a.id !== id))
  const similar = toItems(
    albumsByGenre(album.genre)
      .filter((a) => a.id !== id && !albumArtistIds(a).some((x) => mainIds.includes(x)))
      .slice(0, 12),
  )

  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        backdrop={album.cover.image}
        hero={album.cover.image}
        kind={t(album.type)}
        title={album.title}
        cover={<Cover spec={album.cover} eager className="h-full w-full rounded-none" />}
        meta={
          <>
            <Cover spec={artist.cover} round className="h-6 w-6" />
            <span className="font-bold text-white">
              <AlbumArtistLinks album={album} className="hover:underline" />
            </span>
            <Dot />
            <Link to={`/genre/${album.genre}`} className="hover:underline">
              {genreById[album.genre]?.name}
            </Link>
            <Dot />
            <span>{t('{0} bài hát{1}', tracks.length, total > 0 ? `, ${formatTotal(total)}` : '')}</span>
          </>
        }
      />
      <ActionBar color={color}>
        <PlayButton size="lg" playing={playing} onClick={() => usePlayer.getState().playContextOrToggle(album.trackIds, context)} />
        <GlassIconButton
          label={saved ? t('Xóa khỏi Thư viện') : t('Lưu vào Thư viện')}
          active={saved}
          onClick={() => toast(useLibrary.getState().toggleSaveAlbum(id) ? t('Đã lưu vào Thư viện') : t('Đã xóa khỏi Thư viện'))}
        >
          <Heart size={22} fill={saved ? 'currentColor' : 'none'} />
        </GlassIconButton>
        <QuickListenButton tracks={tracks} context={context} title={album.title} />
        {album.sourceUrl && (
          <a
            href={album.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 text-sm font-semibold text-subdued transition hover:text-white"
          >
            <ExternalLink size={16} /> {album.sourceUrl.includes('apple.com') ? 'Apple Music' : 'Jamendo'}
          </a>
        )}
      </ActionBar>

      <TrackList
        rows={rows}
        context={context}
        defaultOrder={t('Thứ tự trong album')}
        // Every song here is on this release: an "Album" column would only repeat its name (and call a single an album).
        showAlbum={false}
        showPlays={rows.some((r) => r.track.plays !== undefined)}
      />

      <div className="px-4 pt-8 text-xs leading-relaxed text-subdued md:px-7">
        {licenses.length === 0 && (
          <div>
            {album.year && `${album.year} `}© {albumArtistName(album)}
          </div>
        )}
        <div className={licenses.length ? '' : 'hidden'}>
          {t('© {0}. Phát hành theo giấy phép{1}', albumArtistName(album), ' ')}
          {licenses.map((l, i) => {
            const url = tracks.find((tk) => tk.license === l)?.licenseUrl
            return (
              <span key={l}>
                {i > 0 && ', '}
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer" className="underline hover:text-white">
                    {l}
                  </a>
                ) : (
                  l
                )}
              </span>
            )
          })}
          .
        </div>
      </div>

      <div className="mt-10">
        {moreByArtist.length > 0 && (
          <Shelf title={t('Thêm từ {0}', artist.name)} to={`/artist/${artist.id}`}>
            {moreByArtist.map((i) => (
              <ContextCard key={i.ctx.id} item={i} />
            ))}
          </Shelf>
        )}
        {similar.length > 0 && (
          <Shelf title={t('Có thể bạn cũng thích')} to={`/genre/${album.genre}`}>
            {similar.map((i) => (
              <ContextCard key={i.ctx.id} item={i} />
            ))}
          </Shelf>
        )}
      </div>
    </div>
  )
}
