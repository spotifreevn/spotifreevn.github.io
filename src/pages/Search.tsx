import { Link, useSearchParams } from "react-router";
import { PlayButton } from "../components/Buttons";
import { ContextCard, GenreTile, Shelf } from "../components/Card";
import {
  useResolveContext,
  type ResolvedContext,
} from "../components/contexts";
import { TrackList } from "../components/TrackList";
import {
  AlbumCard,
  AppleMusicBadge,
  ArtistCard,
  SongList,
  SongListSkeleton,
  trackRows,
} from "../components/MusicCatalog";
import { useCharts, useMusicSearch, type SearchResult } from "../lib/music";
import {
  albums,
  albumsByGenre,
  artists,
  ccGenres,
  tracks as catalogTracks,
  vnGenres,
} from "../data/catalog";
import type { Genre } from "../types";
import { normalize } from "../lib/format";
import { useLibrary } from "../store/library";
import { useContextState, usePlayer } from "../store/player";
import { useTrackStore } from "../store/tracks";
import type { PlayContext } from "../types";

export default function Search() {
  const [params] = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  return (
    <div className="px-1 pt-20 pb-10 md:px-4">
      {q ? <Results q={q} /> : <Browse />}
    </div>
  );
}

function Browse() {
  return (
    <div className="px-3">
      <header className="fade-up mb-7">
        <div className="text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">
          Khám phá
        </div>
        <h1 className="mt-1 text-[34px] leading-none font-black tracking-[-0.01em] md:text-[46px]">
          Hôm nay nghe <span className="text-brand">gì</span>?
        </h1>
      </header>
      <ChartsTile />
      <h2 className="mb-4 text-[22px] font-extrabold tracking-[-0.01em]">
        Nhạc Việt
      </h2>
      <GenreGrid list={vnGenres} />
      <h2 className="mt-11 mb-4 text-[22px] font-extrabold tracking-[-0.01em]">
        Nhạc quốc tế tự do
      </h2>
      <GenreGrid list={ccGenres} local />
    </div>
  );
}

/** The way into Bảng xếp hạng, when the synced catalog is on. */
function ChartsTile() {
  const { state, charts } = useCharts();
  if (state === "off" || !Object.values(charts).some((c) => c.entries.length))
    return null;
  const top = charts["apple:vn:songs"]?.entries.slice(0, 3) ?? [];
  return (
    <Link
      to="/discover"
      className="glass-soft lift relative mb-9 flex items-center gap-5 overflow-hidden rounded-3xl p-5 md:p-6"
      aria-label="Bảng xếp hạng: bài hát, album và nghệ sĩ thịnh hành"
    >
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-bold tracking-[0.16em] text-accent uppercase">
          Mới
        </div>
        <div className="mt-1 text-2xl leading-[1.25] font-black tracking-[-0.01em] md:text-3xl">
          Bảng xếp hạng
        </div>
        <p className="mt-1 text-sm text-subdued">
          Thịnh hành tại Việt Nam và quốc tế, album mới, nghệ sĩ nổi bật. Tự cập
          nhật.
        </p>
      </div>
      <div className="hidden shrink-0 -space-x-6 sm:flex">
        {top.map((e, i) =>
          e.track?.artwork_url ? (
            <img
              key={e.position}
              src={e.track.artwork_url}
              alt=""
              className="h-20 w-20 rounded-xl object-cover shadow-card ring-1 ring-white/15"
              style={{ transform: `rotate(${(i - 1) * 7}deg)` }}
            />
          ) : null,
        )}
      </div>
    </Link>
  );
}

function GenreGrid({
  list,
  local = false,
}: {
  list: Genre[];
  local?: boolean;
}) {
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
      {local && (
        <GenreTile
          to="/local"
          name="Tệp cục bộ"
          color="#b3486f"
          count="Nhạc trên máy bạn"
          className="aspect-[1.5]"
        />
      )}
    </div>
  );
}

function Results({ q }: { q: string }) {
  const resolve = useResolveContext();
  const local = useTrackStore((s) => s.local);
  const playlists = useLibrary((s) => s.playlists);
  const needle = normalize(q);
  const match = (...fields: (string | undefined)[]) =>
    fields.some((f) => f && normalize(f).includes(needle));

  const foundTracks = [...catalogTracks, ...local].filter((t) =>
    match(t.title, t.artistName, t.albumTitle),
  );
  const foundArtists = artists.filter((a) => match(a.name));
  const foundAlbums = albums.filter((a) => match(a.title));
  const foundPlaylists = playlists.filter((p) => match(p.name, p.description));

  const toItems = (list: PlayContext[]) =>
    list.map(resolve).filter((x): x is ResolvedContext => !!x);
  const artistItems = toItems(
    foundArtists.map((a) => ({ type: "artist", id: a.id, name: a.name })),
  );
  const albumItems = toItems(
    foundAlbums.map((a) => ({ type: "album", id: a.id, name: a.title })),
  );
  const playlistItems = toItems(
    foundPlaylists.map((p) => ({ type: "playlist", id: p.id, name: p.name })),
  );

  const top = artistItems[0] ?? albumItems[0] ?? playlistItems[0];
  const searchContext: PlayContext = {
    type: "search",
    id: q,
    name: `Tìm kiếm "${q}"`,
  };
  const remote = useMusicSearch(q);
  const remoteFound =
    remote.state === "ready" &&
    remote.data.tracks.length +
      remote.data.albums.length +
      remote.data.artists.length >
      0;

  if (!foundTracks.length && !top) {
    if (remote.state === "loading")
      return (
        <div className="mt-24">
          <SongListSkeleton rows={5} />
        </div>
      );
    if (remoteFound) return <CatalogResults result={remote.data} />;
    return (
      <div className="mt-24 text-center">
        <h2 className="text-2xl font-bold">Không tìm thấy kết quả cho "{q}"</h2>
        <p className="mt-2 text-subdued">
          Hãy kiểm tra lại chính tả hoặc thử từ khóa khác.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="@container mb-8 px-3">
        <div className="grid gap-6 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          {top && (
            <section>
              <h2 className="mb-3 text-[22px] font-extrabold tracking-[-0.01em]">
                Kết quả hàng đầu
              </h2>
              <TopResult item={top} />
            </section>
          )}
          {foundTracks.length > 0 && (
            <section className={`min-w-0 ${top ? "" : "@3xl:col-span-2"}`}>
              <h2 className="mb-3 text-[22px] font-extrabold tracking-[-0.01em]">
                Bài hát
              </h2>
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
        <Shelf title="Nghệ sĩ">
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
        <Shelf title="Danh sách phát">
          {playlistItems.map((i) => (
            <ContextCard key={i.ctx.id} item={i} />
          ))}
        </Shelf>
      )}
      {foundTracks.length > 4 && (
        <section>
          <h2 className="mb-3 px-3 text-2xl font-bold">Tất cả bài hát</h2>
          <TrackList
            rows={foundTracks.map((track) => ({ track }))}
            context={searchContext}
          />
        </section>
      )}
      {remoteFound && <CatalogResults result={remote.data} />}
    </>
  );
}

/** Matches from the synced catalog (charts, Apple Music): details and 30-second samples only. */
function CatalogResults({ result }: { result: SearchResult }) {
  return (
    <section className="mt-6">
      <div className="mb-4 px-3">
        <div className="text-[11px] font-bold tracking-[0.16em] text-subdued uppercase">
          Kho nhạc tự động
        </div>
        <h2 className="mt-1 text-[22px] leading-[1.25] font-extrabold tracking-[-0.01em]">
          Trên Apple Music
        </h2>
        <p className="mt-1 text-sm text-subdued">
          Spotifree chỉ phát được đoạn nghe thử 30 giây của những bài này.
        </p>
      </div>
      {result.tracks.length > 0 && (
        <div className="mb-8 -mx-1 md:-mx-4">
          <SongList rows={trackRows(result.tracks)} numbered={false} />
        </div>
      )}
      {result.artists.length > 0 && (
        <Shelf title="Nghệ sĩ">
          {result.artists.map((a) => (
            <ArtistCard
              key={a.id}
              artist={a}
              image={
                result.albums.find((al) => al.artist_id === a.id)
                  ?.artwork_url ??
                result.tracks.find((t) => t.artist_id === a.id)?.artwork_url
              }
              subtitle={a.genre ?? "Nghệ sĩ"}
            />
          ))}
        </Shelf>
      )}
      {result.albums.length > 0 && (
        <Shelf title="Album và đĩa đơn">
          {result.albums.map((a) => (
            <AlbumCard key={a.id} album={a} />
          ))}
        </Shelf>
      )}
      <div className="px-3">
        <AppleMusicBadge
          href={
            result.tracks[0]?.external_url ??
            result.albums[0]?.external_url ??
            "https://music.apple.com/"
          }
        />
      </div>
    </section>
  );
}

function TopResult({ item }: { item: ResolvedContext }) {
  const { playing } = useContextState(item.ctx.type, item.ctx.id);
  const playContextOrToggle = usePlayer((s) => s.playContextOrToggle);
  const kinds: Record<string, string> = {
    artist: "Nghệ sĩ",
    album: "Album",
    playlist: "Danh sách phát",
  };
  const kind = kinds[item.ctx.type] ?? "";
  return (
    <Link
      to={item.to}
      className="group glass-soft relative block rounded-2xl p-6 transition hover:bg-white/[0.09]"
    >
      {item.cover(`h-28 w-28 shadow-card ${item.round ? "" : "rounded-xl"}`)}
      <div className="mt-5 truncate text-3xl font-black tracking-[-0.01em]">
        {item.title}
      </div>
      <div className="mt-2 text-sm text-subdued">
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold tracking-wide text-white uppercase">
          {kind}
        </span>
      </div>
      <div
        className={`absolute right-5 bottom-5 transition-all ${
          playing
            ? "opacity-100"
            : "translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100"
        }`}
      >
        <PlayButton
          playing={playing}
          onClick={() => playContextOrToggle(item.ids, item.ctx)}
        />
      </div>
    </Link>
  );
}
