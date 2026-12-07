/**
 * Music API providers for the catalog sync: HTTP with retries, per-provider rate limits and a cache,
 * plus Apple (charts feed + iTunes lookup), Last.fm and MusicBrainz, normalised to one shape.
 * Plain fetch only, so it runs in the Edge Function (Deno) and in Node (scripts/music-sync-check.ts).
 */

export type ProviderId = "apple" | "lastfm" | "musicbrainz";

export interface Cache {
  get(key: string): Promise<unknown | undefined>;
  set(key: string, body: unknown, ttlSeconds: number): Promise<void>;
}

export interface HttpStats {
  calls: number;
  cacheHits: number;
}

/** Minimum time between two calls to the same provider (their published or observed limits). */
const MIN_INTERVAL: Record<ProviderId, number> = {
  // iTunes Search/lookup: Apple publishes no number; ~20 calls a minute is what holds without 403s.
  apple: 3100,
  // Last.fm: "several calls per second" gets accounts suspended; stay well under.
  lastfm: 350,
  // MusicBrainz: 1 request per second per client.
  musicbrainz: 1100,
};

const USER_AGENT = "Spotifree/1.0 (+https://spotifreevn.github.io)";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HttpError extends Error {
  status: number;
  url: string;
  constructor(status: number, url: string, message: string) {
    super(message);
    this.status = status;
    this.url = url;
  }
}

/** GET JSON with a cache, a per-provider pace, a timeout and up to 3 retries (429, 5xx, network). */
export class Http {
  stats: HttpStats = { calls: 0, cacheHits: 0 };
  private last: Partial<Record<ProviderId, number>> = {};
  private cache?: Cache;

  constructor(cache?: Cache) {
    this.cache = cache;
  }

  async json(
    provider: ProviderId,
    url: string,
    ttlSeconds: number,
    cacheKey = url,
  ): Promise<unknown> {
    const key = `${provider}:${cacheKey}`;
    if (this.cache && ttlSeconds > 0) {
      const hit = await this.cache.get(key);
      if (hit !== undefined) {
        this.stats.cacheHits++;
        return hit;
      }
    }
    let lastError: unknown;
    for (let attempt = 0; attempt < 4; attempt++) {
      await this.pace(provider);
      this.stats.calls++;
      try {
        const res = await fetch(url, {
          headers: { Accept: "application/json", "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(20000),
        });
        if (res.ok) {
          const body = await res.json();
          if (this.cache && ttlSeconds > 0)
            await this.cache.set(key, body, ttlSeconds);
          return body;
        }
        const retryable =
          res.status === 429 || res.status === 403 || res.status >= 500;
        lastError = new HttpError(
          res.status,
          url,
          `${provider}: HTTP ${res.status}`,
        );
        if (!retryable) break;
        const after = Number(res.headers.get("retry-after"));
        await sleep(
          after > 0 ? Math.min(after, 30) * 1000 : 1500 * 3 ** attempt,
        );
      } catch (e) {
        lastError = e;
        await sleep(1500 * 3 ** attempt);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private async pace(provider: ProviderId) {
    const wait =
      (this.last[provider] ?? 0) + MIN_INTERVAL[provider] - Date.now();
    if (wait > 0) await sleep(wait);
    this.last[provider] = Date.now();
  }
}

// ---------- shared shapes ----------

export type ReleaseKind = "Album" | "EP" | "Đĩa đơn";

export interface NArtist {
  externalId: string;
  name: string;
  genre?: string;
  url?: string;
}
export interface NAlbum {
  externalId: string;
  title: string;
  artistExternalId?: string;
  artistName: string;
  kind: ReleaseKind;
  releaseDate?: string;
  artworkUrl?: string;
  trackCount?: number;
  genre?: string;
  copyright?: string;
  url?: string;
}
export interface NTrack {
  externalId: string;
  title: string;
  artistExternalId?: string;
  artistName: string;
  albumExternalId?: string;
  albumTitle?: string;
  trackNumber?: number;
  discNumber?: number;
  durationMs?: number;
  releaseDate?: string;
  genre?: string;
  explicit: boolean;
  artworkUrl?: string;
  previewUrl?: string;
  url?: string;
}

/** Lowercase, no Vietnamese accents, words only: "Sơn Tùng M-TP" → "son tung m tp". */
export function fold(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** The first name in a credit: "OSAD & Hà An Huy", "A, B", "A feat. B", "A x B" → "OSAD". */
export function firstArtist(credit: string) {
  return (
    credit.split(
      /\s*(?:&|,|;|\s+feat\.?\s+|\s+ft\.?\s+|\s+featuring\s+|\s+x\s+|\s+và\s+)\s*/i,
    )[0] ?? credit
  );
}

/** "title|first artist" without accents: links a chart row to a song; never used to merge recordings. */
export const matchKey = (title: string, artist: string) =>
  `${fold(title)}|${fold(firstArtist(artist))}`;

// ---------- Apple: charts feed + iTunes lookup (no key) ----------

const APPLE_FEED = "https://rss.marketingtools.apple.com/api/v2";
const ITUNES = "https://itunes.apple.com/lookup";

/** Apple artwork URLs end in "/100x100bb.jpg": ask for a size that looks sharp on big screens. */
export const appleArtwork = (url: string | undefined, size = 600) =>
  url?.replace(/\/\d+x\d+(bb)?(\.\w+)$/, `/${size}x${size}bb$2`);

/** "Name - Single" / "Name - EP" → the plain title and its kind. */
export function releaseKind(
  title: string,
  trackCount?: number,
): { title: string; kind: ReleaseKind } {
  const m = title.match(/^(.*?)\s+-\s+(Single|EP)$/i);
  if (m)
    return {
      title: m[1],
      kind: m[2].toLowerCase() === "ep" ? "EP" : "Đĩa đơn",
    };
  if (trackCount !== undefined && trackCount <= 3)
    return { title, kind: "Đĩa đơn" };
  return { title, kind: "Album" };
}

export interface FeedItem {
  id: string;
  name: string;
  artistName: string;
  artistId?: string;
  url?: string;
  artworkUrl?: string;
  releaseDate?: string;
}
export interface Feed {
  title: string;
  url: string;
  updated?: string;
  items: FeedItem[];
}

/** Apple Music's most-played chart for one storefront ("vn", "us", …): songs or albums. */
export async function appleChart(
  http: Http,
  storefront: string,
  kind: "songs" | "albums",
  size: number,
): Promise<Feed> {
  const url = `${APPLE_FEED}/${storefront}/music/most-played/${size}/${kind}.json`;
  // The feed updates about once a day.
  const body = (await http.json("apple", url, 3 * 3600)) as {
    feed?: {
      title?: string;
      updated?: string;
      results?: Record<string, unknown>[];
    };
  };
  const results = body.feed?.results;
  if (!Array.isArray(results))
    throw new Error(`apple: feed ${storefront}/${kind} has no results`);
  return {
    title: body.feed?.title ?? "",
    url,
    updated: body.feed?.updated,
    items: results.map((r) => ({
      id: String(r.id),
      name: String(r.name ?? ""),
      artistName: String(r.artistName ?? ""),
      artistId: r.artistId ? String(r.artistId) : undefined,
      url: r.url ? String(r.url) : undefined,
      artworkUrl: appleArtwork(r.artworkUrl100 as string | undefined),
      releaseDate: r.releaseDate ? String(r.releaseDate) : undefined,
    })),
  };
}

type ItunesResult = Record<string, unknown> & {
  wrapperType?: string;
  kind?: string;
};

/** iTunes lookup for many ids at once (artists, albums or songs), in batches. */
export async function itunesLookup(
  http: Http,
  ids: string[],
  storefront: string,
  extra: Record<string, string> = {},
  batch = 100,
): Promise<ItunesResult[]> {
  const out: ItunesResult[] = [];
  const unique = [...new Set(ids)].filter(Boolean);
  for (let i = 0; i < unique.length; i += batch) {
    const chunk = unique.slice(i, i + batch);
    const params = new URLSearchParams({
      id: chunk.join(","),
      country: storefront,
      ...extra,
    });
    // Lookups change rarely; a day keeps re-runs cheap.
    const body = (await http.json(
      "apple",
      `${ITUNES}?${params}`,
      24 * 3600,
    )) as { results?: ItunesResult[] };
    out.push(...(body.results ?? []));
  }
  return out;
}

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const day = (v: unknown) => str(v)?.slice(0, 10);
/** Drops Apple's tracking parameter. */
const cleanUrl = (v: unknown) =>
  str(v)
    ?.replace(/([?&])uo=\d+&?/, "$1")
    .replace(/[?&]$/, "");

export function appleArtistFrom(r: ItunesResult): NArtist | null {
  if (r.wrapperType !== "artist" || !r.artistId) return null;
  return {
    externalId: String(r.artistId),
    name: String(r.artistName ?? ""),
    genre: str(r.primaryGenreName),
    url: cleanUrl(r.artistLinkUrl),
  };
}

export function appleAlbumFrom(r: ItunesResult): NAlbum | null {
  if (r.wrapperType !== "collection" || !r.collectionId) return null;
  const trackCount = num(r.trackCount);
  const { title, kind } = releaseKind(
    String(r.collectionName ?? ""),
    trackCount,
  );
  return {
    externalId: String(r.collectionId),
    title,
    artistExternalId: r.artistId ? String(r.artistId) : undefined,
    artistName: String(r.artistName ?? ""),
    kind,
    releaseDate: day(r.releaseDate),
    artworkUrl: appleArtwork(str(r.artworkUrl100)),
    trackCount,
    genre: str(r.primaryGenreName),
    copyright: str(r.copyright),
    url: cleanUrl(r.collectionViewUrl),
  };
}

export function appleTrackFrom(r: ItunesResult): NTrack | null {
  if (r.wrapperType !== "track" || r.kind !== "song" || !r.trackId) return null;
  return {
    externalId: String(r.trackId),
    title: String(r.trackName ?? ""),
    artistExternalId: r.artistId ? String(r.artistId) : undefined,
    artistName: String(r.artistName ?? ""),
    albumExternalId: r.collectionId ? String(r.collectionId) : undefined,
    albumTitle: str(r.collectionName)
      ? releaseKind(String(r.collectionName)).title
      : undefined,
    trackNumber: num(r.trackNumber),
    discNumber: num(r.discNumber),
    durationMs: num(r.trackTimeMillis),
    releaseDate: day(r.releaseDate),
    genre: str(r.primaryGenreName),
    explicit: r.trackExplicitness === "explicit",
    artworkUrl: appleArtwork(str(r.artworkUrl100)),
    previewUrl: str(r.previewUrl),
    url: cleanUrl(r.trackViewUrl),
  };
}

// ---------- Last.fm (needs LASTFM_API_KEY) ----------

const LASTFM = "https://ws.audioscrobbler.com/2.0/";

export interface LastfmRow {
  name: string;
  artist: string;
  url?: string;
}

async function lastfm(http: Http, key: string, params: Record<string, string>) {
  const q = new URLSearchParams({ ...params, api_key: key, format: "json" });
  // The key must never reach the cache key (the cache table is server-only, but keep it clean anyway).
  const cacheKey = `${LASTFM}?${new URLSearchParams({ ...params, format: "json" })}`;
  const body = (await http.json(
    "lastfm",
    `${LASTFM}?${q}`,
    6 * 3600,
    cacheKey,
  )) as Record<string, unknown> & {
    error?: number;
    message?: string;
  };
  if (body.error)
    throw new Error(`lastfm: ${body.message ?? `error ${body.error}`}`);
  return body;
}

/** Weekly top tracks for a country (ISO 3166 English name, e.g. "Viet Nam"), or worldwide. */
export async function lastfmTopTracks(
  http: Http,
  key: string,
  country: string | null,
  limit: number,
): Promise<LastfmRow[]> {
  const body = country
    ? await lastfm(http, key, {
        method: "geo.gettoptracks",
        country,
        limit: String(limit),
      })
    : await lastfm(http, key, {
        method: "chart.gettoptracks",
        limit: String(limit),
      });
  const list = ((body.tracks as { track?: unknown[] } | undefined)?.track ??
    []) as Record<string, unknown>[];
  return list.map((t) => ({
    name: String(t.name ?? ""),
    artist: String((t.artist as { name?: string } | undefined)?.name ?? ""),
    url: str(t.url),
  }));
}

export async function lastfmTopArtists(
  http: Http,
  key: string,
  country: string | null,
  limit: number,
): Promise<LastfmRow[]> {
  const body = country
    ? await lastfm(http, key, {
        method: "geo.gettopartists",
        country,
        limit: String(limit),
      })
    : await lastfm(http, key, {
        method: "chart.gettopartists",
        limit: String(limit),
      });
  const list =
    ((body.topartists ?? body.artists) as { artist?: unknown[] } | undefined)
      ?.artist ?? [];
  return (list as Record<string, unknown>[]).map((a) => ({
    name: String(a.name ?? ""),
    artist: String(a.name ?? ""),
    url: str(a.url),
  }));
}

// ---------- MusicBrainz (no key, 1 request per second) ----------

export interface MbMatch {
  mbid: string;
  isrc?: string;
}

/**
 * The MusicBrainz recording for a song, only when the match is unambiguous: same title and first artist,
 * length within 3 seconds, a top score, and no second candidate that fits as well. Returns null otherwise:
 * two recordings that merely share a name are not the same song.
 */
export async function musicbrainzRecording(
  http: Http,
  title: string,
  artist: string,
  durationMs: number | undefined,
): Promise<MbMatch | null> {
  const esc = (s: string) => s.replace(/(["\\])/g, "\\$1");
  const query = `recording:"${esc(title)}" AND artist:"${esc(firstArtist(artist))}"`;
  const url = `https://musicbrainz.org/ws/2/recording?${new URLSearchParams({ query, fmt: "json", limit: "5" })}`;
  const body = (await http.json("musicbrainz", url, 7 * 24 * 3600)) as {
    recordings?: Record<string, unknown>[];
  };
  const want = matchKey(title, artist);
  const fits = (body.recordings ?? []).filter((r) => {
    const credit = (
      (r["artist-credit"] as { name?: string }[] | undefined) ?? []
    )
      .map((c) => c.name ?? "")
      .join(", ");
    const length = num(r.length);
    return (
      num(r.score) !== undefined &&
      (r.score as number) >= 95 &&
      matchKey(String(r.title ?? ""), credit) === want &&
      (durationMs === undefined ||
        length === undefined ||
        Math.abs(length - durationMs) <= 3000)
    );
  });
  if (fits.length !== 1) return null;
  const isrcs = (fits[0].isrcs as string[] | undefined) ?? [];
  return {
    mbid: String(fits[0].id),
    isrc: isrcs.length === 1 ? isrcs[0] : undefined,
  };
}
