/**
 * The catalog sync: Apple charts per storefront, new releases from charting artists, Last.fm charts,
 * MusicBrainz identifiers. Every row is keyed by its provider id (music_external_ids), so running
 * it again updates what is there instead of adding duplicates.
 */
import {
  appleAlbumFrom,
  appleArtistFrom,
  appleChart,
  appleTrackFrom,
  fold,
  Http,
  itunesLookup,
  lastfmTopArtists,
  lastfmTopTracks,
  matchKey,
  musicbrainzRecording,
  type NAlbum,
  type NArtist,
  type NTrack,
  type ProviderId,
} from "./providers.ts";

/** "enrich": everything after the charts (new releases, Last.fm, MusicBrainz), scheduled half an hour later. */
export type Job =
  "all" | "charts" | "enrich" | "releases" | "lastfm" | "musicbrainz";
export const JOBS: Job[] = [
  "all",
  "charts",
  "enrich",
  "releases",
  "lastfm",
  "musicbrainz",
];

type Kind = "artist" | "album" | "track";
type Table = "music_artists" | "music_albums" | "music_tracks";
export type Row = Record<string, string | number | boolean | null>;

export interface Settings {
  storefronts: string[];
  chart_size: number;
  musicbrainz_per_run: number;
}
export interface ChartRow {
  id: string;
  provider: string;
  storefront: string;
  kind: "songs" | "albums" | "artists";
  title: string;
  source_url: string | null;
}
export interface EntryRow {
  position: number;
  track_id: string | null;
  album_id: string | null;
  artist_id: string | null;
  name: string;
  artist_name: string | null;
  external_url: string | null;
}
export interface RunStats {
  artists: number;
  albums: number;
  tracks: number;
  errors: { job: string; message: string }[];
  log: string[];
}
export interface ProviderPatch {
  status: "ok" | "error" | "not_configured" | "idle";
  configured?: boolean;
  error?: string | null;
  success?: boolean;
}

/** Everything the sync needs from the database (Supabase in the function, memory in the local check). */
export interface Db {
  settings(): Promise<Settings>;
  /** provider id → catalog id, for the ids given. */
  mappings(
    provider: string,
    kind: Kind,
    externalIds: string[],
  ): Promise<Map<string, string>>;
  /** catalog id → provider id. */
  externalIds(
    provider: string,
    kind: Kind,
    entityIds: string[],
  ): Promise<Map<string, string>>;
  saveMappings(
    rows: {
      provider: string;
      kind: Kind;
      external_id: string;
      entity_id: string;
      url: string | null;
    }[],
  ): Promise<void>;
  upsert(table: Table, rows: Row[]): Promise<void>;
  replaceChart(chart: ChartRow, entries: EntryRow[]): Promise<void>;
  chartArtistIds(chartId: string, limit: number): Promise<string[]>;
  tracksByMatchKey(
    keys: string[],
  ): Promise<Map<string, { id: string; artist_id: string | null }>>;
  artistsBySearch(names: string[]): Promise<Map<string, string>>;
  tracksNeedingMusicbrainz(
    limit: number,
  ): Promise<
    {
      id: string;
      title: string;
      artist_name: string;
      duration_ms: number | null;
    }[]
  >;
  /** 'conflict' when another track already has this ISRC (the same recording on another release). */
  setMusicbrainz(
    id: string,
    match: { mbid: string; isrc?: string } | null,
  ): Promise<"ok" | "conflict">;
  provider(id: ProviderId | "spotify", patch: ProviderPatch): Promise<void>;
}

const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const nonNull = <T>(x: T | null | undefined): x is T =>
  x !== null && x !== undefined;
const uniqueBy = <T>(list: T[], key: (x: T) => string) => [
  ...new Map(list.map((x) => [key(x), x])).values(),
];

/** Countries Spotifree shows, in Vietnamese. Others fall back to their code. */
export const STOREFRONT_NAMES: Record<string, string> = {
  vn: "Việt Nam",
  us: "Mỹ",
  gb: "Anh",
  kr: "Hàn Quốc",
  jp: "Nhật Bản",
  th: "Thái Lan",
  sg: "Singapore",
  ph: "Philippines",
};

export class Sync {
  stats: RunStats = { artists: 0, albums: 0, tracks: 0, errors: [], log: [] };
  http: Http;
  private db: Db;
  private lastfmKey?: string;

  constructor(db: Db, http: Http, lastfmKey?: string) {
    this.db = db;
    this.http = http;
    this.lastfmKey = lastfmKey;
  }

  log(line: string) {
    this.stats.log.push(line);
  }

  /** Runs one job (or all of them, Vietnam first). Errors are recorded per step; the rest still runs. */
  async run(job: Job) {
    const settings = await this.db.settings();
    const steps: [Job, () => Promise<void>][] = [
      ["charts", () => this.charts(settings)],
      ["releases", () => this.releases(settings)],
      ["lastfm", () => this.lastfm(settings)],
      ["musicbrainz", () => this.musicbrainz(settings)],
    ];
    for (const [name, step] of steps) {
      if (
        job !== "all" &&
        job !== name &&
        !(job === "enrich" && name !== "charts")
      )
        continue;
      try {
        await step();
      } catch (e) {
        this.stats.errors.push({
          job: name,
          message: e instanceof Error ? e.message : String(e),
        });
      }
    }
  }

  // ---------- saving (dedupe by provider id) ----------

  private async ids(
    provider: string,
    kind: Kind,
    list: { externalId: string; url?: string }[],
  ) {
    const known = await this.db.mappings(
      provider,
      kind,
      list.map((x) => x.externalId),
    );
    const fresh: {
      provider: string;
      kind: Kind;
      external_id: string;
      entity_id: string;
      url: string | null;
    }[] = [];
    for (const x of list) {
      if (known.has(x.externalId)) continue;
      const id = uuid();
      known.set(x.externalId, id);
      fresh.push({
        provider,
        kind,
        external_id: x.externalId,
        entity_id: id,
        url: x.url ?? null,
      });
    }
    return { known, fresh };
  }

  async saveArtists(list: NArtist[]) {
    const artists = uniqueBy(
      list.filter((a) => a.name),
      (a) => a.externalId,
    );
    if (!artists.length) return new Map<string, string>();
    const { known, fresh } = await this.ids("apple", "artist", artists);
    await this.db.upsert(
      "music_artists",
      artists.map((a) => ({
        id: known.get(a.externalId)!,
        name: a.name,
        genre: a.genre ?? null,
        external_url: a.url ?? null,
        search: fold(a.name),
        updated_at: now(),
      })),
    );
    // Mappings after the rows: a failed upsert must not leave ids pointing at nothing.
    await this.db.saveMappings(fresh);
    this.stats.artists += artists.length;
    return known;
  }

  /** Catalog ids for provider artist ids, including artists saved in earlier runs. */
  private async artistIds(
    extIds: (string | undefined)[],
    known: Map<string, string>,
  ) {
    const missing = [...new Set(extIds.filter(nonNull))].filter(
      (x) => !known.has(x),
    );
    if (missing.length)
      for (const [k, v] of await this.db.mappings("apple", "artist", missing))
        known.set(k, v);
    return known;
  }

  async saveAlbums(list: NAlbum[], artists: Map<string, string>) {
    const albums = uniqueBy(
      list.filter((a) => a.title),
      (a) => a.externalId,
    );
    if (!albums.length) return new Map<string, string>();
    await this.artistIds(
      albums.map((a) => a.artistExternalId),
      artists,
    );
    const { known, fresh } = await this.ids("apple", "album", albums);
    await this.db.upsert(
      "music_albums",
      albums.map((a) => ({
        id: known.get(a.externalId)!,
        title: a.title,
        artist_id:
          (a.artistExternalId && artists.get(a.artistExternalId)) || null,
        artist_name: a.artistName,
        kind: a.kind,
        release_date: a.releaseDate ?? null,
        artwork_url: a.artworkUrl ?? null,
        track_count: a.trackCount ?? null,
        genre: a.genre ?? null,
        copyright: a.copyright ?? null,
        external_url: a.url ?? null,
        search: fold(`${a.title} ${a.artistName}`),
        updated_at: now(),
      })),
    );
    await this.db.saveMappings(fresh);
    this.stats.albums += albums.length;
    return known;
  }

  async saveTracks(
    list: NTrack[],
    artists: Map<string, string>,
    albums: Map<string, string>,
  ) {
    const tracks = uniqueBy(
      list.filter((t) => t.title),
      (t) => t.externalId,
    );
    if (!tracks.length) return new Map<string, string>();
    await this.artistIds(
      tracks.map((t) => t.artistExternalId),
      artists,
    );
    const missingAlbums = [
      ...new Set(tracks.map((t) => t.albumExternalId).filter(nonNull)),
    ].filter((x) => !albums.has(x));
    if (missingAlbums.length)
      for (const [k, v] of await this.db.mappings(
        "apple",
        "album",
        missingAlbums,
      ))
        albums.set(k, v);
    const { known, fresh } = await this.ids("apple", "track", tracks);
    await this.db.upsert(
      "music_tracks",
      tracks.map((t) => ({
        id: known.get(t.externalId)!,
        title: t.title,
        artist_id:
          (t.artistExternalId && artists.get(t.artistExternalId)) || null,
        artist_name: t.artistName,
        album_id: (t.albumExternalId && albums.get(t.albumExternalId)) || null,
        album_title: t.albumTitle ?? null,
        track_number: t.trackNumber ?? null,
        disc_number: t.discNumber ?? null,
        duration_ms: t.durationMs ?? null,
        release_date: t.releaseDate ?? null,
        genre: t.genre ?? null,
        explicit: t.explicit,
        artwork_url: t.artworkUrl ?? null,
        preview_url: t.previewUrl ?? null,
        preview_source: t.previewUrl ? "apple" : null,
        external_url: t.url ?? null,
        // A provider sample is all Spotifree may play of these; never 'stream'.
        availability: t.previewUrl ? "preview" : "metadata",
        search: fold(`${t.title} ${t.artistName}`),
        match_key: matchKey(t.title, t.artistName),
        updated_at: now(),
      })),
    );
    await this.db.saveMappings(fresh);
    this.stats.tracks += tracks.length;
    return known;
  }

  // ---------- jobs ----------

  /** Apple's most-played songs and albums for each storefront, with full details and album track lists. */
  async charts(settings: Settings) {
    let failed = 0;
    for (const sf of settings.storefronts) {
      try {
        await this.storefront(sf, settings.chart_size);
      } catch (e) {
        failed++;
        this.stats.errors.push({
          job: `charts:${sf}`,
          message: e instanceof Error ? e.message : String(e),
        });
      }
    }
    const ok = failed < settings.storefronts.length;
    await this.db.provider("apple", {
      status: ok ? "ok" : "error",
      error: failed ? this.stats.errors.at(-1)?.message : null,
      success: ok,
    });
  }

  async storefront(sf: string, size: number) {
    const place = STOREFRONT_NAMES[sf] ?? sf.toUpperCase();
    const songsFeed = await appleChart(this.http, sf, "songs", size);
    const albumsFeed = await appleChart(
      this.http,
      sf,
      "albums",
      Math.min(size, 50),
    );

    const songs = (
      await itunesLookup(
        this.http,
        songsFeed.items.map((i) => i.id),
        sf,
      )
    )
      .map(appleTrackFrom)
      .filter(nonNull);
    // Charting albums, with their track lists, plus the release of every charting song.
    const albumTrackResults = await itunesLookup(
      this.http,
      albumsFeed.items.map((i) => i.id),
      sf,
      { entity: "song" },
      10,
    );
    const listed = new Set(
      albumTrackResults
        .map(appleAlbumFrom)
        .filter(nonNull)
        .map((a) => a.externalId),
    );
    const albumIds = songs
      .map((t) => t.albumExternalId)
      .filter((x): x is string => !!x && !listed.has(x));
    const albums = [
      ...albumTrackResults,
      ...(await itunesLookup(this.http, albumIds, sf)),
    ]
      .map(appleAlbumFrom)
      .filter(nonNull);
    const albumTracks = albumTrackResults.map(appleTrackFrom).filter(nonNull);
    const artistIds = [...songs, ...albums, ...albumTracks]
      .map((x) => x.artistExternalId)
      .filter(nonNull);
    const artistList = (await itunesLookup(this.http, artistIds, sf))
      .map(appleArtistFrom)
      .filter(nonNull);

    const artists = await this.saveArtists(artistList);
    const albumMap = await this.saveAlbums(albums, artists);
    const trackMap = await this.saveTracks(
      [...songs, ...albumTracks],
      artists,
      albumMap,
    );

    await this.db.replaceChart(
      {
        id: `apple:${sf}:songs`,
        provider: "apple",
        storefront: sf,
        kind: "songs",
        title: `Top bài hát ${place}`,
        source_url: songsFeed.url,
      },
      songsFeed.items.map((item, i) => {
        const t = songs.find((s) => s.externalId === item.id);
        return {
          position: i + 1,
          track_id: trackMap.get(item.id) ?? null,
          album_id:
            (t?.albumExternalId && albumMap.get(t.albumExternalId)) || null,
          artist_id: (item.artistId && artists.get(item.artistId)) || null,
          name: item.name,
          artist_name: item.artistName,
          external_url: item.url ?? null,
        };
      }),
    );
    await this.db.replaceChart(
      {
        id: `apple:${sf}:albums`,
        provider: "apple",
        storefront: sf,
        kind: "albums",
        title: `Top album ${place}`,
        source_url: albumsFeed.url,
      },
      albumsFeed.items.map((item, i) => ({
        position: i + 1,
        track_id: null,
        album_id: albumMap.get(item.id) ?? null,
        artist_id: (item.artistId && artists.get(item.artistId)) || null,
        name: item.name,
        artist_name: item.artistName,
        external_url: item.url ?? null,
      })),
    );
    // Artists, in the order they first appear on the songs chart.
    const seen = new Set<string>();
    const artistEntries: EntryRow[] = [];
    for (const item of songsFeed.items) {
      const id = item.artistId && artists.get(item.artistId);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const a = artistList.find((x) => x.externalId === item.artistId);
      artistEntries.push({
        position: artistEntries.length + 1,
        track_id: null,
        album_id: null,
        artist_id: id,
        name: a?.name ?? item.artistName,
        artist_name: null,
        external_url: a?.url ?? null,
      });
    }
    await this.db.replaceChart(
      {
        id: `apple:${sf}:artists`,
        provider: "apple",
        storefront: sf,
        kind: "artists",
        title: `Nghệ sĩ nổi bật ${place}`,
        source_url: songsFeed.url,
      },
      artistEntries,
    );
    this.log(
      `Apple ${sf}: ${songsFeed.items.length} bài trên bảng xếp hạng, ${albumsFeed.items.length} album, ${artistEntries.length} nghệ sĩ`,
    );
  }

  /** Releases from the last 120 days by the artists on each storefront's chart. */
  async releases(settings: Settings) {
    const since = new Date(Date.now() - 120 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    let failed = 0;
    for (const [n, sf] of settings.storefronts.entries()) {
      try {
        const top = await this.db.chartArtistIds(
          `apple:${sf}:artists`,
          n === 0 ? 30 : 15,
        );
        if (!top.length) {
          this.log(
            `Mới phát hành ${sf}: chưa có bảng xếp hạng nghệ sĩ (chạy "charts" trước)`,
          );
          continue;
        }
        const ext = [
          ...(await this.db.externalIds("apple", "artist", top)).values(),
        ];
        const results = await itunesLookup(
          this.http,
          ext,
          sf,
          { entity: "album", sort: "recent", limit: "6" },
          30,
        );
        const recent = results
          .map(appleAlbumFrom)
          .filter(nonNull)
          .filter((a) => a.releaseDate && a.releaseDate >= since);
        const artists = await this.saveArtists(
          results.map(appleArtistFrom).filter(nonNull),
        );
        const albumMap = await this.saveAlbums(recent, artists);
        const trackResults = await itunesLookup(
          this.http,
          recent.map((a) => a.externalId),
          sf,
          { entity: "song" },
          10,
        );
        await this.saveTracks(
          trackResults.map(appleTrackFrom).filter(nonNull),
          artists,
          albumMap,
        );
        // One entry per title and artist: clean/explicit and deluxe editions stay in the catalog but are listed once.
        const ordered = uniqueBy(
          uniqueBy(recent, (a) => a.externalId).sort((a, b) =>
            (a.releaseDate ?? "").localeCompare(b.releaseDate ?? ""),
          ),
          (a) => `${fold(a.title)}|${a.artistExternalId ?? fold(a.artistName)}`,
        )
          .sort((a, b) =>
            (b.releaseDate ?? "").localeCompare(a.releaseDate ?? ""),
          )
          .slice(0, 40);
        const place = STOREFRONT_NAMES[sf] ?? sf.toUpperCase();
        await this.db.replaceChart(
          {
            id: `apple:${sf}:new-albums`,
            provider: "apple",
            storefront: sf,
            kind: "albums",
            title: `Mới phát hành ${place}`,
            source_url: null,
          },
          ordered.map((a, i) => ({
            position: i + 1,
            track_id: null,
            album_id: albumMap.get(a.externalId) ?? null,
            artist_id:
              (a.artistExternalId && artists.get(a.artistExternalId)) || null,
            name: a.title,
            artist_name: a.artistName,
            external_url: a.url ?? null,
          })),
        );
        this.log(
          `Mới phát hành ${sf}: ${ordered.length} bản phát hành từ ${ext.length} nghệ sĩ`,
        );
      } catch (e) {
        failed++;
        this.stats.errors.push({
          job: `releases:${sf}`,
          message: e instanceof Error ? e.message : String(e),
        });
      }
    }
    if (failed)
      await this.db.provider("apple", {
        status: "error",
        error: this.stats.errors.at(-1)?.message,
      });
  }

  /** Last.fm's weekly charts for Vietnam and the world, linked to catalog songs and artists where they match. */
  async lastfm(settings: Settings) {
    if (!this.lastfmKey) {
      await this.db.provider("lastfm", {
        status: "not_configured",
        configured: false,
        error: null,
      });
      this.log("Last.fm: chưa có LASTFM_API_KEY, bỏ qua");
      return;
    }
    const size = Math.min(settings.chart_size, 50);
    const charts: [string, string | null, "songs" | "artists", string][] = [
      [
        "lastfm:vn:tracks",
        "Viet Nam",
        "songs",
        "Last.fm: được nghe nhiều tại Việt Nam",
      ],
      [
        "lastfm:global:tracks",
        null,
        "songs",
        "Last.fm: được nghe nhiều toàn cầu",
      ],
      [
        "lastfm:vn:artists",
        "Viet Nam",
        "artists",
        "Last.fm: nghệ sĩ phổ biến tại Việt Nam",
      ],
      [
        "lastfm:global:artists",
        null,
        "artists",
        "Last.fm: nghệ sĩ phổ biến toàn cầu",
      ],
    ];
    try {
      for (const [id, country, kind, title] of charts) {
        const rows =
          kind === "songs"
            ? await lastfmTopTracks(this.http, this.lastfmKey, country, size)
            : await lastfmTopArtists(this.http, this.lastfmKey, country, size);
        const tracks =
          kind === "songs"
            ? await this.db.tracksByMatchKey(
                rows.map((r) => matchKey(r.name, r.artist)),
              )
            : new Map();
        const artists = await this.db.artistsBySearch(
          rows.map((r) => fold(r.artist)),
        );
        let linked = 0;
        const entries = rows.map((r, i) => {
          const t =
            kind === "songs"
              ? tracks.get(matchKey(r.name, r.artist))
              : undefined;
          if (t || (kind === "artists" && artists.get(fold(r.artist))))
            linked++;
          return {
            position: i + 1,
            track_id: t?.id ?? null,
            album_id: null,
            artist_id: t?.artist_id ?? artists.get(fold(r.artist)) ?? null,
            name: r.name,
            artist_name: kind === "songs" ? r.artist : null,
            external_url: r.url ?? null,
          };
        });
        await this.db.replaceChart(
          {
            id,
            provider: "lastfm",
            storefront: country ? "vn" : "global",
            kind,
            title,
            source_url: "https://www.last.fm/charts",
          },
          entries,
        );
        this.log(`${title}: ${rows.length} mục, ${linked} khớp với kho nhạc`);
      }
      await this.db.provider("lastfm", {
        status: "ok",
        configured: true,
        error: null,
        success: true,
      });
    } catch (e) {
      await this.db.provider("lastfm", {
        status: "error",
        configured: true,
        error: e instanceof Error ? e.message : String(e),
      });
      throw e;
    }
  }

  /** MusicBrainz ids and ISRCs for songs not checked yet, only on an unambiguous match. */
  async musicbrainz(settings: Settings) {
    const todo = await this.db.tracksNeedingMusicbrainz(
      settings.musicbrainz_per_run,
    );
    let found = 0;
    let conflicts = 0;
    try {
      for (const t of todo) {
        const match = await musicbrainzRecording(
          this.http,
          t.title,
          t.artist_name,
          t.duration_ms ?? undefined,
        );
        if (match) found++;
        if ((await this.db.setMusicbrainz(t.id, match)) === "conflict")
          conflicts++;
      }
      await this.db.provider("musicbrainz", {
        status: "ok",
        error: null,
        success: true,
      });
    } catch (e) {
      await this.db.provider("musicbrainz", {
        status: "error",
        error: e instanceof Error ? e.message : String(e),
      });
      throw e;
    } finally {
      this.log(
        `MusicBrainz: kiểm tra ${todo.length} bài, khớp ${found}` +
          (conflicts
            ? `, ${conflicts} bài trùng ISRC với bài đã có (cùng bản thu, khác bản phát hành)`
            : ""),
      );
    }
  }
}
