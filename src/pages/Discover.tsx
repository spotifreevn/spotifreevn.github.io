import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Shelf } from "../components/Card";
import { Cover } from "../components/Cover";
import {
  AlbumCard,
  AppleMusicBadge,
  artistImage,
  ArtistCard,
  CatalogCredits,
  CatalogNotice,
  coverOf,
  entryRows,
  SongList,
  SongListSkeleton,
  trackRows,
} from "../components/MusicCatalog";
import { PageHeader } from "../components/PageHeader";
import { useCoverColor } from "../lib/color";
import {
  ago,
  chartId,
  longDate,
  STOREFRONT_NAMES,
  storefrontsOf,
  totalLength,
  useCharts,
  useMusicAlbum,
  useMusicArtist,
  year,
  type Chart,
} from "../lib/music";
import { useHeaderColor } from "../store/ui";

/**
 * Bảng xếp hạng (/discover) and the pages of the synced catalog: a chart, an album, an artist.
 * Everything here is metadata from music APIs; see lib/music.
 */

function Updated({ chart }: { chart?: Chart }) {
  if (!chart) return null;
  return <span>Cập nhật {ago(chart.updated_at)}</span>;
}

/** /discover: charts for one storefront at a time, Vietnam first. */
export default function DiscoverPage() {
  const { charts, state, stale, load } = useCharts();
  const places = storefrontsOf(charts);
  const [picked, setPicked] = useState<string | null>(null);
  const sf = picked && places.includes(picked) ? picked : (places[0] ?? "vn");
  const [genre, setGenre] = useState<string | null>(null);

  const songs = charts[chartId("apple", sf, "songs")];
  const albums = charts[chartId("apple", sf, "albums")];
  const fresh = charts[chartId("apple", sf, "new-albums")];
  const artists = charts[chartId("apple", sf, "artists")];
  const lastfm = [
    charts["lastfm:vn:tracks"],
    charts["lastfm:global:tracks"],
  ].filter((c): c is Chart => !!c && c.entries.length > 0);
  const genres = useMemo(() => {
    const count = new Map<string, number>();
    for (const e of songs?.entries ?? [])
      if (e.track?.genre)
        count.set(e.track.genre, (count.get(e.track.genre) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
  }, [songs]);
  const shown = (songs?.entries ?? []).filter(
    (e) => !genre || e.track?.genre === genre,
  );
  const color = useCoverColor(
    coverOf(
      "discover",
      songs?.entries[0]?.track?.artwork_url ??
        fresh?.entries[0]?.album?.artwork_url,
    ),
  );
  useHeaderColor(color);
  const hasData = Object.values(charts).some((c) => c.entries.length);

  return (
    <div className="relative pb-10">
      <div
        className="lg-wash pointer-events-none absolute inset-x-0 top-0 h-[460px]"
        style={{
          background: `linear-gradient(to bottom, color-mix(in srgb, ${color} 50%, transparent), transparent)`,
          ["--wash" as string]: color,
        }}
      />
      <div className="relative px-4 pt-20 md:px-7">
        <header className="fade-up mb-5">
          <div className="text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">
            Khám phá
          </div>
          <h1 className="mt-1 text-[34px] leading-[1.25] font-black tracking-[-0.01em] md:text-[46px]">
            Bảng xếp hạng
          </h1>
          <p className="mt-1 text-sm text-subdued">
            Bài hát, album và nghệ sĩ đang được nghe nhiều nhất, tự cập nhật từ
            Apple Music. <Updated chart={songs} />
            {stale && " • đang xem bản lưu trên máy"}
          </p>
        </header>
        {places.length > 1 && (
          <div
            className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0"
            role="tablist"
            aria-label="Khu vực"
          >
            {places.map((p) => (
              <button
                key={p}
                role="tab"
                aria-selected={p === sf}
                onClick={() => {
                  setPicked(p);
                  setGenre(null);
                }}
                className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold whitespace-nowrap ring-1 transition ${
                  p === sf
                    ? "bg-white text-black ring-white"
                    : "bg-white/[0.06] ring-white/10 hover:bg-white/[0.12]"
                }`}
              >
                {STOREFRONT_NAMES[p] ?? p.toUpperCase()}
              </button>
            ))}
          </div>
        )}
      </div>

      {!hasData && state === "loading" ? (
        <SongListSkeleton rows={8} />
      ) : !hasData && state === "off" ? (
        <CatalogNotice title="Bảng xếp hạng chưa được bật">
          Kho nhạc tự động chưa được cài đặt trên máy chủ. Quản trị viên xem
          hướng dẫn trong Studio → Nguồn dữ liệu.
        </CatalogNotice>
      ) : !hasData && state === "error" ? (
        <CatalogNotice
          tone="error"
          title="Không tải được bảng xếp hạng"
          onRetry={() => void load(true)}
        >
          Kiểm tra kết nối mạng rồi thử lại.
        </CatalogNotice>
      ) : !hasData ? (
        <CatalogNotice title="Chưa có dữ liệu">
          Bảng xếp hạng sẽ xuất hiện sau lượt đồng bộ đầu tiên.
        </CatalogNotice>
      ) : (
        <>
          <section className="mb-10">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3 px-4 md:px-7">
              <h2 className="text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em] md:text-[26px]">
                {songs?.title ?? `Top bài hát ${STOREFRONT_NAMES[sf] ?? sf}`}
              </h2>
              {songs && (
                <Link
                  to={`/discover/chart/${songs.id}`}
                  className="text-[13px] font-semibold text-subdued hover:text-white"
                >
                  Xem tất cả
                </Link>
              )}
            </div>
            {genres.length > 1 && (
              <div
                className="no-scrollbar mb-3 flex gap-2 overflow-x-auto px-4 md:px-7"
                aria-label="Thể loại"
              >
                <GenreChip active={!genre} onClick={() => setGenre(null)}>
                  Tất cả
                </GenreChip>
                {genres.map((g) => (
                  <GenreChip
                    key={g}
                    active={genre === g}
                    onClick={() => setGenre(g)}
                  >
                    {g}
                  </GenreChip>
                ))}
              </div>
            )}
            {songs ? (
              <>
                <SongList rows={entryRows(shown.slice(0, genre ? 50 : 20))} />
                <div className="mt-4 flex justify-start px-4 md:px-7">
                  <AppleMusicBadge
                    href={
                      songs.entries[0]?.track?.external_url ??
                      "https://music.apple.com/vn/"
                    }
                  />
                </div>
              </>
            ) : (
              <CatalogNotice title="Chưa có bảng xếp hạng bài hát cho khu vực này" />
            )}
          </section>

          {fresh && fresh.entries.length > 0 && (
            <Shelf
              title="Mới phát hành"
              subtitle="Từ nghệ sĩ đang thịnh hành"
              to={`/discover/chart/${fresh.id}`}
            >
              {fresh.entries.flatMap((e) =>
                e.album ? [<AlbumCard key={e.position} album={e.album} />] : [],
              )}
            </Shelf>
          )}
          {albums && albums.entries.length > 0 && (
            <Shelf
              title={albums.title}
              subtitle="Album được nghe nhiều"
              to={`/discover/chart/${albums.id}`}
            >
              {albums.entries.flatMap((e) =>
                e.album
                  ? [
                      <AlbumCard
                        key={e.position}
                        album={e.album}
                        subtitle={`#${e.position} • ${e.album.artist_name}`}
                      />,
                    ]
                  : [],
              )}
            </Shelf>
          )}
          {artists && artists.entries.length > 0 && (
            <Shelf
              title={artists.title}
              subtitle="Có bài trên bảng xếp hạng"
              to={`/discover/chart/${artists.id}`}
            >
              {artists.entries.flatMap((e) =>
                e.artist
                  ? [
                      <ArtistCard
                        key={e.position}
                        artist={e.artist}
                        image={artistImage(charts, e.artist.id)}
                        subtitle={e.artist.genre ?? "Nghệ sĩ"}
                      />,
                    ]
                  : [],
              )}
            </Shelf>
          )}
          {lastfm.map((c) => (
            <section key={c.id} className="mb-10">
              <div className="mb-3 flex items-end justify-between gap-3 px-4 md:px-7">
                <h2 className="text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em] md:text-[26px]">
                  {c.title}
                </h2>
                <Link
                  to={`/discover/chart/${c.id}`}
                  className="text-[13px] font-semibold text-subdued hover:text-white"
                >
                  Xem tất cả
                </Link>
              </div>
              <SongList rows={entryRows(c.entries.slice(0, 10))} />
            </section>
          ))}
          <CatalogCredits lastfm={lastfm.length > 0} />
        </>
      )}
    </div>
  );
}

function GenreChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`shrink-0 rounded-full px-3.5 py-1 text-[13px] font-semibold whitespace-nowrap ring-1 transition ${
        active
          ? "bg-accent text-on-accent ring-accent"
          : "bg-white/[0.05] ring-white/10 hover:bg-white/[0.1]"
      }`}
    >
      {children}
    </button>
  );
}

/** /discover/chart/:id — one chart in full. */
export function ChartPage() {
  const { id = "" } = useParams();
  const { charts, state, load } = useCharts();
  const chart = charts[id];
  const top = chart?.entries[0];
  const color = useCoverColor(
    coverOf(id, top?.track?.artwork_url ?? top?.album?.artwork_url),
  );
  useHeaderColor(color);

  if (!chart) {
    return (
      <div className="pt-24 pb-10">
        {state === "loading" || state === "idle" ? (
          <SongListSkeleton rows={10} />
        ) : state === "error" ? (
          <CatalogNotice
            tone="error"
            title="Không tải được bảng xếp hạng"
            onRetry={() => void load(true)}
          />
        ) : (
          <CatalogNotice title="Không tìm thấy bảng xếp hạng này">
            <Link to="/discover" className="underline hover:text-white">
              Xem các bảng xếp hạng khác
            </Link>
          </CatalogNotice>
        )}
      </div>
    );
  }
  const place = STOREFRONT_NAMES[chart.storefront] ?? chart.storefront;
  return (
    <div className="relative pb-10">
      <div
        className="lg-wash pointer-events-none absolute inset-x-0 top-0 h-[400px]"
        style={{
          background: `linear-gradient(to bottom, color-mix(in srgb, ${color} 50%, transparent), transparent)`,
          ["--wash" as string]: color,
        }}
      />
      <header className="fade-up relative mb-6 px-4 pt-20 md:px-7">
        <div className="text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">
          {chart.provider === "lastfm" ? "Last.fm" : "Apple Music"} • {place}
        </div>
        <h1 className="mt-1 text-[30px] leading-[1.25] font-black tracking-[-0.01em] md:text-[44px]">
          {chart.title}
        </h1>
        <p className="mt-1 text-sm text-subdued">
          {chart.entries.length} mục • <Updated chart={chart} />
        </p>
      </header>
      {chart.kind === "songs" ? (
        <SongList rows={entryRows(chart.entries)} />
      ) : chart.kind === "albums" ? (
        <Shelf title="Album" wrap>
          {chart.entries.flatMap((e) =>
            e.album
              ? [
                  <AlbumCard
                    key={e.position}
                    album={e.album}
                    subtitle={
                      chart.id.endsWith("new-albums")
                        ? undefined
                        : `#${e.position} • ${e.album.artist_name}`
                    }
                  />,
                ]
              : [],
          )}
        </Shelf>
      ) : (
        <Shelf title="Nghệ sĩ" wrap>
          {chart.entries.flatMap((e) =>
            e.artist
              ? [
                  <ArtistCard
                    key={e.position}
                    artist={e.artist}
                    image={artistImage(charts, e.artist.id)}
                    subtitle={`#${e.position}`}
                  />,
                ]
              : [],
          )}
        </Shelf>
      )}
      {chart.provider === "apple" && (
        <div className="mt-4 px-4 md:px-7">
          <AppleMusicBadge
            href={
              top?.track?.external_url ??
              top?.album?.external_url ??
              "https://music.apple.com/"
            }
          />
        </div>
      )}
      <CatalogCredits lastfm={chart.provider === "lastfm"} />
    </div>
  );
}

/** /discover/album/:id */
export function MusicAlbumPage() {
  const { id = "" } = useParams();
  const res = useMusicAlbum(id);
  const data = res.state === "ready" ? res.data : null;
  const color = useCoverColor(coverOf(id, data?.album.artwork_url));
  if (res.state === "loading") return <Loading />;
  if (res.state === "off" || (res.state === "ready" && !res.data))
    return <Missing what="album" />;
  if (res.state === "error") return <Failed onRetry={res.retry} />;
  const { album, tracks, artist, more } = data!;
  const total = tracks.reduce((n, t) => n + (t.duration_ms ?? 0), 0) / 1000;
  const previews = tracks.filter((t) => t.preview_url).length;
  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        kind={album.kind}
        title={album.title}
        cover={
          <Cover
            spec={coverOf(album.id, album.artwork_url)}
            eager
            className="h-full w-full"
          />
        }
        meta={
          <>
            {artist ? (
              <Link
                to={`/discover/artist/${artist.id}`}
                className="font-bold hover:underline"
              >
                {album.artist_name}
              </Link>
            ) : (
              <span className="font-bold">{album.artist_name}</span>
            )}
            {album.release_date && <span>• {year(album.release_date)}</span>}
            {tracks.length > 0 && (
              <span>
                • {tracks.length} bài hát
                {total > 0 ? `, ${totalLength(total)}` : ""}
              </span>
            )}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-5 md:px-7 md:py-6">
        <AppleMusicBadge href={album.external_url} />
        <p className="max-w-md text-sm text-subdued">
          {previews > 0
            ? `Spotifree chỉ phát được đoạn nghe thử 30 giây${previews < tracks.length ? ` (${previews}/${tracks.length} bài có)` : ""}. Nghe trọn album trên Apple Music.`
            : "Spotifree chưa có quyền phát album này. Nghe trên Apple Music."}
        </p>
      </div>
      {tracks.length ? (
        <SongList rows={trackRows(tracks, "track")} showAlbum={false} />
      ) : (
        <CatalogNotice title="Chưa có danh sách bài hát">
          Danh sách bài sẽ có sau lượt đồng bộ tiếp theo.
        </CatalogNotice>
      )}
      <div className="mt-6 space-y-0.5 px-4 text-xs text-subdued md:px-7">
        {album.release_date && <p>{longDate(album.release_date)}</p>}
        {album.copyright && <p>{album.copyright}</p>}
      </div>
      {more.length > 0 && (
        <div className="mt-10">
          <Shelf
            title={`Thêm từ ${album.artist_name}`}
            to={artist ? `/discover/artist/${artist.id}` : undefined}
          >
            {more.map((a) => (
              <AlbumCard key={a.id} album={a} />
            ))}
          </Shelf>
        </div>
      )}
      <CatalogCredits />
    </div>
  );
}

/** /discover/artist/:id */
export function MusicArtistPage() {
  const { id = "" } = useParams();
  const res = useMusicArtist(id);
  const data = res.state === "ready" ? res.data : null;
  const picture = data
    ? (data.artist.image_url ??
      data.albums[0]?.artwork_url ??
      data.tracks[0]?.artwork_url ??
      null)
    : null;
  const color = useCoverColor(coverOf(id, picture));
  if (res.state === "loading") return <Loading />;
  if (res.state === "off" || (res.state === "ready" && !res.data))
    return <Missing what="nghệ sĩ" />;
  if (res.state === "error") return <Failed onRetry={res.retry} />;
  const { artist, albums, tracks } = data!;
  // The same song on a single and on an album: show it once here (they stay separate releases).
  const seen = new Set<string>();
  const songs = tracks.filter((t) => {
    const k = `${t.title.toLowerCase()}|${t.duration_ms ? Math.round(t.duration_ms / 2000) : ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const singles = albums.filter((a) => a.kind !== "Album");
  const full = albums.filter((a) => a.kind === "Album");
  return (
    <div className="pb-10">
      <PageHeader
        color={color}
        kind="Nghệ sĩ"
        title={artist.name}
        round
        cover={
          <Cover
            spec={coverOf(artist.id, picture)}
            round
            eager
            className="h-full w-full"
          />
        }
        meta={
          <>
            {artist.genre && <span>{artist.genre}</span>}
            <span>
              {artist.genre ? "• " : ""}
              {albums.length} bản phát hành
            </span>
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-5 md:px-7 md:py-6">
        <AppleMusicBadge href={artist.external_url} />
      </div>
      {songs.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 px-4 text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em] md:px-7 md:text-[26px]">
            Bài hát
          </h2>
          <SongList rows={trackRows(songs.slice(0, 10))} />
        </section>
      )}
      {full.length > 0 && (
        <Shelf title="Album">
          {full.map((a) => (
            <AlbumCard
              key={a.id}
              album={a}
              subtitle={[year(a.release_date), a.kind]
                .filter(Boolean)
                .join(" • ")}
            />
          ))}
        </Shelf>
      )}
      {singles.length > 0 && (
        <Shelf title="Đĩa đơn và EP">
          {singles.map((a) => (
            <AlbumCard
              key={a.id}
              album={a}
              subtitle={[year(a.release_date), a.kind]
                .filter(Boolean)
                .join(" • ")}
            />
          ))}
        </Shelf>
      )}
      {!songs.length && !albums.length && (
        <CatalogNotice title="Chưa có bài hát nào của nghệ sĩ này" />
      )}
      <CatalogCredits />
    </div>
  );
}

function Loading() {
  return (
    <div className="pt-24 pb-10">
      <div className="mb-8 flex items-end gap-6 px-4 md:px-7">
        <div className="h-44 w-44 animate-pulse rounded-2xl bg-white/[0.07]" />
        <div className="flex-1 space-y-3">
          <div className="h-4 w-20 animate-pulse rounded bg-white/[0.07]" />
          <div className="h-10 w-2/3 animate-pulse rounded bg-white/[0.09]" />
        </div>
      </div>
      <SongListSkeleton rows={6} />
    </div>
  );
}

function Missing({ what }: { what: string }) {
  return (
    <div className="pt-24 pb-10">
      <CatalogNotice title={`Không tìm thấy ${what}`}>
        <Link to="/discover" className="underline hover:text-white">
          Về Bảng xếp hạng
        </Link>
      </CatalogNotice>
    </div>
  );
}

function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="pt-24 pb-10">
      <CatalogNotice tone="error" title="Không tải được" onRetry={onRetry}>
        Kiểm tra kết nối mạng rồi thử lại.
      </CatalogNotice>
    </div>
  );
}
