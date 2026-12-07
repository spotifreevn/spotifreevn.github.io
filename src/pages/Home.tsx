import { useMemo } from "react";
import { Link } from "react-router";
import {
  Chip,
  ContextCard,
  GenreTile,
  HeroBanner,
  QuickTile,
  Shelf,
} from "../components/Card";
import {
  AlbumCard,
  AppleMusicBadge,
  artistImage,
  ArtistCard,
  CatalogNotice,
  CompactSongs,
  entryRows,
  SongListSkeleton,
} from "../components/MusicCatalog";
import {
  LIKED_CONTEXT,
  useResolveContext,
  type ResolvedContext,
} from "../components/contexts";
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
  wellKnownOnly,
  albumArtistName,
} from "../data/catalog";
import { useCoverColor } from "../lib/color";
import {
  ago,
  chartId,
  STOREFRONT_NAMES,
  storefrontsOf,
  useCharts,
  type Chart,
} from "../lib/music";
import { greeting } from "../lib/format";
import { useLibrary } from "../store/library";
import { useHeaderColor } from "../store/ui";
import type { PlayContext } from "../types";

/** Changes once a day: which free album is the spotlight while nothing has been uploaded. */
const dayIndex = Math.floor(Date.now() / 86_400_000);

const albumCtx = (id: string, name: string): PlayContext => ({
  type: "album",
  id,
  name,
});
const artistCtx = (id: string, name: string): PlayContext => ({
  type: "artist",
  id,
  name,
});
const genreCtx = (id: string, name: string): PlayContext => ({
  type: "genre",
  id,
  name: `Mix ${name}`,
});

export default function Home() {
  const resolve = useResolveContext();
  const recent = useLibrary((s) => s.recent);
  const playlists = useLibrary((s) => s.playlists);

  // Every artist with songs, in today's order: newest releases first in line (see catalog).
  const artistsToday = featuredArtists;
  // Spotlight: an uploaded artist, or a free album while nothing has been uploaded yet.
  const hero = artistsToday[0];
  const heroAlbum = hero
    ? undefined
    : featuredAlbums[dayIndex % Math.max(1, featuredAlbums.length)];
  const heroColor = useCoverColor(hero?.cover ?? heroAlbum?.cover);
  useHeaderColor(heroColor);

  const resolveAll = (list: PlayContext[]) =>
    list.map(resolve).filter((x): x is ResolvedContext => !!x);

  const quick = useMemo(() => {
    const seen = new Set<string>();
    const all: PlayContext[] = [
      LIKED_CONTEXT,
      ...recent,
      ...playlists.map((p) => ({
        type: "playlist" as const,
        id: p.id,
        name: p.name,
      })),
      ...artistsToday.slice(1, 9).map((a) => artistCtx(a.id, a.name)),
      ...featuredAlbums.slice(0, 8).map((a) => albumCtx(a.id, a.title)),
    ];
    return all
      .filter((c) => {
        const key = `${c.type}:${c.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 8);
  }, [recent, playlists, artistsToday]);

  const heroItem = hero
    ? resolve(artistCtx(hero.id, hero.name))
    : heroAlbum
      ? resolve(albumCtx(heroAlbum.id, heroAlbum.title))
      : null;

  const today = new Date().toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div className="relative pb-8">
      {/* Color wash behind the top of the page, taken from the featured artist. */}
      <div
        className="lg-wash pointer-events-none absolute inset-x-0 top-0 h-[520px] transition-colors duration-700"
        style={{
          background: `linear-gradient(to bottom, color-mix(in srgb, ${heroColor} 55%, transparent), transparent)`,
          ["--wash" as string]: heroColor,
        }}
      />

      <div className="relative px-4 pt-20 md:px-7">
        <header className="fade-up mb-5">
          <div className="text-[13px] font-semibold text-white/60 first-letter:uppercase">
            {today}
          </div>
          <h1 className="mt-1 text-[34px] leading-none font-black tracking-[-0.01em] md:text-[46px]">
            {greeting()}
          </h1>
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
          <div className="fade-up mb-9" style={{ animationDelay: "60ms" }}>
            {hero ? (
              <HeroBanner
                item={heroItem}
                cover={hero.cover}
                eyebrow="Nghệ sĩ nổi bật"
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

        <div className="mb-3 text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">
          Nghe tiếp
        </div>
        <div className="mb-11 grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-3 2xl:grid-cols-4">
          {resolveAll(quick).map((item) => (
            <QuickTile key={`${item.ctx.type}:${item.ctx.id}`} item={item} />
          ))}
        </div>
      </div>

      <div className="relative">
        <Trending />

        {recent.length > 0 && (
          <Shelf title="Nghe gần đây" subtitle="Lịch sử của bạn">
            {resolveAll(recent.slice(0, 12)).map((item) => (
              <ContextCard
                key={`${item.ctx.type}:${item.ctx.id}`}
                item={item}
              />
            ))}
          </Shelf>
        )}

        {latestAlbums.length > 0 && (
          <Shelf title="Mới phát hành" subtitle="Vừa cập nhật">
            {resolveAll(
              latestAlbums.slice(0, 16).map((a) => albumCtx(a.id, a.title)),
            ).map((item) => (
              <ContextCard key={item.ctx.id} item={item} />
            ))}
          </Shelf>
        )}

        {vnGenres.length > 1 && (
          <Shelf title="Mix nhạc Việt" subtitle="Dành cho bạn">
            {resolveAll(vnGenres.map((g) => genreCtx(g.id, g.name))).map(
              (item) => (
                <ContextCard key={item.ctx.id} item={item} />
              ),
            )}
          </Shelf>
        )}

        {artistsByGenre("genz").length > 0 && (
          <Shelf
            title="Gen Z đang nghe gì"
            subtitle="Nghệ sĩ Gen Z"
            to="/genre/genz"
          >
            {resolveAll(
              artistsByGenre("genz").map((a) => artistCtx(a.id, a.name)),
            ).map((item) => (
              <ContextCard key={item.ctx.id} item={item} />
            ))}
          </Shelf>
        )}

        {vnGenres.length > 0 && (
          <section className="mb-11 px-4 md:px-7">
            <div className="mb-1 text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">
              Theo tâm trạng
            </div>
            <h2 className="mb-4 text-[22px] font-extrabold tracking-[-0.01em] md:text-[26px]">
              Khám phá thể loại
            </h2>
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
          <Shelf title="Nghệ sĩ Việt" subtitle="Nổi bật">
            {resolveAll(
              artistsToday.slice(0, 16).map((a) => artistCtx(a.id, a.name)),
            ).map((item) => (
              <ContextCard key={item.ctx.id} item={item} />
            ))}
          </Shelf>
        )}

        {vnGenres.map((g) => {
          const items = resolveAll(
            albumsByGenre(g.id)
              .slice(0, 14)
              .map((a) => albumCtx(a.id, a.title)),
          );
          if (items.length < 2) return null;
          const names = wellKnownOnly(artistsByGenre(g.id))
            .slice(0, 3)
            .map((a) => a.name)
            .join(", ");
          return (
            <Shelf
              key={g.id}
              title={g.name}
              subtitle={names}
              to={`/genre/${g.id}`}
            >
              {items.map((item) => (
                <ContextCard key={item.ctx.id} item={item} />
              ))}
            </Shelf>
          );
        })}

        <div className="glass-soft mx-4 mt-4 mb-9 rounded-[26px] pt-7 md:mx-7">
          <div className="px-6 md:px-7">
            <div className="mb-1 text-[11px] font-bold tracking-[0.16em] text-accent uppercase">
              Creative Commons
            </div>
            <h2 className="text-2xl font-black tracking-[-0.01em] md:text-3xl">
              Nhạc quốc tế tự do
            </h2>
            <p className="mt-1 mb-6 max-w-xl text-sm text-subdued">
              Nghệ sĩ độc lập khắp thế giới — nghe trọn bài, không quảng cáo, cả
              khi khóa màn hình.
            </p>
          </div>
          <div className="-mx-0">
            <Shelf title="Mix quốc tế">
              {resolveAll(ccGenres.map((g) => genreCtx(g.id, g.name))).map(
                (item) => (
                  <ContextCard key={item.ctx.id} item={item} />
                ),
              )}
            </Shelf>
            <Shelf title="Album nổi bật">
              {resolveAll(
                featuredAlbums.map((a) => albumCtx(a.id, a.title)),
              ).map((item) => (
                <ContextCard key={item.ctx.id} item={item} />
              ))}
            </Shelf>
          </div>
        </div>

        <Credits />
      </div>
    </div>
  );
}

/**
 * What's charting (lib/music): songs, new releases and artists from Apple Music, Vietnam first,
 * then one international chart. Hidden while the catalog isn't set up or has nothing yet.
 */
function Trending() {
  const { charts, state, load } = useCharts();
  const has = Object.values(charts).some((c) => c.entries.length);
  if (!has) {
    if (state === "loading" || state === "idle")
      return (
        <section className="mb-11" aria-busy>
          <ChartHead title="Thịnh hành tại Việt Nam" subtitle="Bảng xếp hạng" />
          <SongListSkeleton rows={4} />
        </section>
      );
    if (state === "error")
      return (
        <div className="mb-11">
          <CatalogNotice
            tone="error"
            title="Không tải được bảng xếp hạng"
            onRetry={() => void load(true)}
          >
            Nhạc của Spotifree vẫn nghe bình thường.
          </CatalogNotice>
        </div>
      );
    return null;
  }
  const vn = charts[chartId("apple", "vn", "songs")];
  const fresh = charts[chartId("apple", "vn", "new-albums")];
  const artists = charts[chartId("apple", "vn", "artists")];
  const abroad = storefrontsOf(charts).find((s) => s !== "vn");
  const world = abroad ? charts[chartId("apple", abroad, "songs")] : undefined;
  return (
    <>
      {vn && vn.entries.length > 0 && (
        <TopSongs chart={vn} title="Thịnh hành tại Việt Nam" />
      )}
      {fresh && fresh.entries.length > 0 && (
        <Shelf
          title="Album mới ra mắt"
          subtitle="Từ nghệ sĩ đang thịnh hành"
          to={`/discover/chart/${fresh.id}`}
        >
          {fresh.entries.flatMap((e) =>
            e.album ? [<AlbumCard key={e.position} album={e.album} />] : [],
          )}
        </Shelf>
      )}
      {artists && artists.entries.length > 0 && (
        <Shelf
          title="Nghệ sĩ đang nổi bật"
          subtitle="Trên bảng xếp hạng Việt Nam"
          to={`/discover/chart/${artists.id}`}
        >
          {artists.entries.flatMap((e) =>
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
      {world && world.entries.length > 0 && (
        <TopSongs
          chart={world}
          title={`Bảng xếp hạng quốc tế • ${STOREFRONT_NAMES[world.storefront] ?? world.storefront.toUpperCase()}`}
        />
      )}
    </>
  );
}

function ChartHead({
  title,
  subtitle,
  to,
}: {
  title: string;
  subtitle: string;
  to?: string;
}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-4 px-4 md:px-7">
      <div className="min-w-0">
        <div className="mb-1 truncate text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">
          {subtitle}
        </div>
        <h2 className="text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em] text-balance md:text-[26px]">
          {title}
        </h2>
      </div>
      {to && (
        <Link
          to={to}
          className="shrink-0 rounded-full px-3 py-1.5 text-[13px] font-semibold text-subdued transition hover:bg-white/[0.06] hover:text-white"
        >
          Xem tất cả
        </Link>
      )}
    </div>
  );
}

function TopSongs({ chart, title }: { chart: Chart; title: string }) {
  return (
    <section className="mb-11">
      <ChartHead
        title={title}
        subtitle={`Apple Music • cập nhật ${ago(chart.updated_at)}`}
        to={`/discover/chart/${chart.id}`}
      />
      <CompactSongs rows={entryRows(chart.entries.slice(0, 10))} />
      <div className="mt-3 px-4 md:px-7">
        <AppleMusicBadge
          href={
            chart.entries[0]?.track?.external_url ?? "https://music.apple.com/"
          }
        />
      </div>
    </section>
  );
}

export function Credits() {
  return (
    <footer className="mx-4 mt-2 space-y-2 border-t border-white/[0.07] pt-6 text-xs leading-relaxed text-subdued md:mx-7">
      <p>Nhạc Việt trên Spotifree do quản trị viên tải lên.</p>
      <p>
        Bảng xếp hạng, thông tin bài hát, ảnh bìa và đoạn nghe thử 30 giây từ
        Apple Music; Spotifree chưa có quyền phát trọn các bài trên bảng xếp
        hạng.
      </p>
      <p>
        Nhạc quốc tế tự do là nhạc của các nghệ sĩ độc lập trên{" "}
        <a
          href="https://www.jamendo.com"
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-white"
        >
          Jamendo
        </a>
        , phát hành theo giấy phép{" "}
        <a
          href="https://creativecommons.org/licenses/"
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-white"
        >
          Creative Commons
        </a>{" "}
        và được tìm qua{" "}
        <a
          href="https://openverse.org"
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-white"
        >
          Openverse
        </a>
        .
      </p>
    </footer>
  );
}
