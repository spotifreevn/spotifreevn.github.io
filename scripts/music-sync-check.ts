// Runs the music catalog sync against the real APIs with an in-memory database, then runs it again
// to check nothing is duplicated. No Supabase needed: a way to see what the Edge Function will do.
//
//   node scripts/music-sync-check.ts [storefronts=vn] [chartSize=25] [out.json]
//
// LASTFM_API_KEY in the environment turns on the Last.fm step.
import { writeFile } from "node:fs/promises";
import {
  Http,
  type Cache,
} from "../supabase/functions/music-sync/providers.ts";
import {
  Sync,
  type ChartRow,
  type Db,
  type EntryRow,
  type Row,
} from "../supabase/functions/music-sync/sync.ts";

const [storefronts = "vn", size = "25", out] = process.argv.slice(2);

type Tables = Record<
  "music_artists" | "music_albums" | "music_tracks",
  Map<string, Row>
>;
const tables: Tables = {
  music_artists: new Map(),
  music_albums: new Map(),
  music_tracks: new Map(),
};
const mappings = new Map<string, string>(); // provider|kind|external → entity
const charts = new Map<string, { chart: ChartRow; entries: EntryRow[] }>();
const providers: Record<string, unknown> = {};

const memoryDb: Db = {
  async settings() {
    return {
      storefronts: storefronts.split(","),
      chart_size: Number(size),
      musicbrainz_per_run: 8,
    };
  },
  async mappings(provider, kind, ids) {
    const m = new Map<string, string>();
    for (const id of ids) {
      const e = mappings.get(`${provider}|${kind}|${id}`);
      if (e) m.set(id, e);
    }
    return m;
  },
  async externalIds(provider, kind, entityIds) {
    const want = new Set(entityIds);
    const m = new Map<string, string>();
    for (const [k, v] of mappings) {
      const [p, kd, ext] = k.split("|");
      if (p === provider && kd === kind && want.has(v)) m.set(v, ext);
    }
    return m;
  },
  async saveMappings(rows) {
    for (const r of rows) {
      const key = `${r.provider}|${r.kind}|${r.external_id}`;
      if (!mappings.has(key)) mappings.set(key, r.entity_id);
    }
  },
  async upsert(table, rows) {
    for (const r of rows)
      tables[table].set(String(r.id), {
        ...tables[table].get(String(r.id)),
        ...r,
      });
  },
  async replaceChart(chart, entries) {
    charts.set(chart.id, { chart, entries });
  },
  async chartArtistIds(id, limit) {
    return (charts.get(id)?.entries ?? [])
      .map((e) => e.artist_id)
      .filter((x): x is string => !!x)
      .slice(0, limit);
  },
  async tracksByMatchKey(keys) {
    const want = new Set(keys);
    const m = new Map<string, { id: string; artist_id: string | null }>();
    for (const t of tables.music_tracks.values())
      if (want.has(String(t.match_key)) && !m.has(String(t.match_key)))
        m.set(String(t.match_key), {
          id: String(t.id),
          artist_id: (t.artist_id as string) ?? null,
        });
    return m;
  },
  async artistsBySearch(names) {
    const want = new Set(names);
    const m = new Map<string, string>();
    for (const a of tables.music_artists.values())
      if (want.has(String(a.search))) m.set(String(a.search), String(a.id));
    return m;
  },
  async tracksNeedingMusicbrainz(limit) {
    return [...tables.music_tracks.values()]
      .filter((t) => !t.mb_checked_at)
      .slice(0, limit)
      .map((t) => ({
        id: String(t.id),
        title: String(t.title),
        artist_name: String(t.artist_name),
        duration_ms: (t.duration_ms as number) ?? null,
      }));
  },
  async setMusicbrainz(id, match) {
    const t = tables.music_tracks.get(id)!;
    t.mb_checked_at = new Date().toISOString();
    if (!match) return "ok";
    t.mbid = match.mbid;
    if (match.isrc) {
      if (
        [...tables.music_tracks.values()].some(
          (x) => x.isrc === match.isrc && x.id !== id,
        )
      )
        return "conflict";
      t.isrc = match.isrc;
    }
    return "ok";
  },
  async provider(id, patch) {
    providers[id] = patch;
  },
};

// A cache in memory, shared by both runs: the second run should hardly call the APIs.
const store = new Map<string, unknown>();
const cache: Cache = {
  async get(k) {
    return store.get(k);
  },
  async set(k, v) {
    store.set(k, v);
  },
};

const counts = () => ({
  artists: tables.music_artists.size,
  albums: tables.music_albums.size,
  tracks: tables.music_tracks.size,
  mappings: mappings.size,
});

async function once(label: string) {
  const http = new Http(cache);
  const sync = new Sync(
    memoryDb,
    http,
    process.env.LASTFM_API_KEY || undefined,
  );
  const t0 = Date.now();
  await sync.run("all");
  console.log(
    `\n== ${label} (${((Date.now() - t0) / 1000).toFixed(1)} s, ${http.stats.calls} lần gọi API, ${http.stats.cacheHits} lấy từ cache)`,
  );
  for (const l of sync.stats.log) console.log("  " + l);
  for (const e of sync.stats.errors)
    console.log("  LỖI " + e.job + ": " + e.message);
  console.log("  bảng:", counts());
}

await once("Lần 1");
const first = counts();
await once("Lần 2 (phải không tạo thêm gì)");
const second = counts();
const same = JSON.stringify(first) === JSON.stringify(second);
console.log(
  same
    ? "\nOK: không có bản ghi trùng sau lần chạy thứ hai"
    : "\nSAI: lần chạy thứ hai đã thêm bản ghi",
);

const songs = charts.get(`apple:${storefronts.split(",")[0]}:songs`);
if (songs) {
  console.log(`\n${songs.chart.title}:`);
  for (const e of songs.entries.slice(0, 10)) {
    const t = e.track_id ? tables.music_tracks.get(e.track_id) : undefined;
    console.log(
      `  ${String(e.position).padStart(2)}. ${e.name} — ${e.artist_name}` +
        (t
          ? `  [${Math.round(Number(t.duration_ms) / 1000)}s, ${t.album_title}, ${t.availability}${t.isrc ? ", ISRC " + t.isrc : ""}]`
          : "  [không có chi tiết]"),
    );
  }
}
const withIsrc = [...tables.music_tracks.values()].filter((t) => t.isrc).length;
const withMb = [...tables.music_tracks.values()].filter((t) => t.mbid).length;
console.log(
  `\nMusicBrainz: ${withMb} bài có mã MusicBrainz, ${withIsrc} có ISRC`,
);
console.log("Trạng thái nguồn:", providers);

if (out) {
  await writeFile(
    out,
    JSON.stringify({
      music_artists: [...tables.music_artists.values()],
      music_albums: [...tables.music_albums.values()],
      music_tracks: [...tables.music_tracks.values()],
      music_charts: [...charts.values()].map((c) => c.chart),
      music_chart_entries: [...charts.values()].flatMap((c) =>
        c.entries.map((e) => ({ ...e, chart_id: c.chart.id })),
      ),
    }),
  );
  console.log("Đã ghi", out);
}
process.exit(same ? 0 : 1);
