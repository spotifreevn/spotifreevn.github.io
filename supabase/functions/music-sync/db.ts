/** The sync's database access, on Supabase (service role, so row-level security doesn't apply). */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Cache, ProviderId } from "./providers.ts";
import type {
  ChartRow,
  Db,
  EntryRow,
  ProviderPatch,
  Row,
  Settings,
} from "./sync.ts";

const CHUNK = 100;
const chunks = <T>(list: T[], size = CHUNK) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, i * size + size),
  );

function check<T>(
  res: { data: T; error: { message: string } | null },
  what: string,
): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

export function supabaseDb(db: SupabaseClient): Db {
  return {
    async settings() {
      const data = check(
        await db
          .from("music_settings")
          .select("storefronts, chart_size, musicbrainz_per_run")
          .eq("id", 1)
          .maybeSingle(),
        "settings",
      );
      return (
        (data as Settings | null) ?? {
          storefronts: ["vn", "us"],
          chart_size: 50,
          musicbrainz_per_run: 20,
        }
      );
    },

    async mappings(provider, kind, externalIds) {
      const out = new Map<string, string>();
      for (const part of chunks([...new Set(externalIds)])) {
        const rows = check(
          await db
            .from("music_external_ids")
            .select("external_id, entity_id")
            .eq("provider", provider)
            .eq("kind", kind)
            .in("external_id", part),
          "mappings",
        ) as { external_id: string; entity_id: string }[];
        for (const r of rows) out.set(r.external_id, r.entity_id);
      }
      return out;
    },

    async externalIds(provider, kind, entityIds) {
      const out = new Map<string, string>();
      for (const part of chunks([...new Set(entityIds)])) {
        const rows = check(
          await db
            .from("music_external_ids")
            .select("external_id, entity_id")
            .eq("provider", provider)
            .eq("kind", kind)
            .in("entity_id", part),
          "external ids",
        ) as { external_id: string; entity_id: string }[];
        for (const r of rows) out.set(r.entity_id, r.external_id);
      }
      return out;
    },

    async saveMappings(rows) {
      for (const part of chunks(rows, 500)) {
        check(
          await db
            .from("music_external_ids")
            .upsert(part, {
              onConflict: "provider,kind,external_id",
              ignoreDuplicates: true,
            }),
          "save mappings",
        );
      }
    },

    async upsert(table, rows: Row[]) {
      for (const part of chunks(rows, 200))
        check(
          await db.from(table).upsert(part, { onConflict: "id" }),
          `save ${table}`,
        );
    },

    async replaceChart(chart: ChartRow, entries: EntryRow[]) {
      check(
        await db
          .from("music_charts")
          .upsert(
            { ...chart, updated_at: new Date().toISOString() },
            { onConflict: "id" },
          ),
        "save chart",
      );
      check(
        await db.from("music_chart_entries").delete().eq("chart_id", chart.id),
        "clear chart",
      );
      if (entries.length)
        check(
          await db
            .from("music_chart_entries")
            .insert(entries.map((e) => ({ ...e, chart_id: chart.id }))),
          "save chart entries",
        );
    },

    async chartArtistIds(chartId, limit) {
      const rows = check(
        await db
          .from("music_chart_entries")
          .select("artist_id")
          .eq("chart_id", chartId)
          .not("artist_id", "is", null)
          .order("position")
          .limit(limit),
        "chart artists",
      ) as { artist_id: string }[];
      return rows.map((r) => r.artist_id);
    },

    async tracksByMatchKey(keys) {
      const out = new Map<string, { id: string; artist_id: string | null }>();
      for (const part of chunks([...new Set(keys)])) {
        const rows = check(
          await db
            .from("music_tracks")
            .select("id, artist_id, match_key, release_date")
            .in("match_key", part)
            .order("release_date", { ascending: true }),
          "match tracks",
        ) as { id: string; artist_id: string | null; match_key: string }[];
        // The earliest release of a song stands for it (later ones are often compilations).
        for (const r of rows)
          if (!out.has(r.match_key))
            out.set(r.match_key, { id: r.id, artist_id: r.artist_id });
      }
      return out;
    },

    async artistsBySearch(names) {
      const out = new Map<string, string>();
      for (const part of chunks([...new Set(names.filter(Boolean))])) {
        const rows = check(
          await db
            .from("music_artists")
            .select("id, search")
            .in("search", part),
          "match artists",
        ) as {
          id: string;
          search: string;
        }[];
        // Two artists with the same name: link neither rather than guess.
        const count = new Map<string, number>();
        for (const r of rows)
          count.set(r.search, (count.get(r.search) ?? 0) + 1);
        for (const r of rows)
          if (count.get(r.search) === 1) out.set(r.search, r.id);
      }
      return out;
    },

    async tracksNeedingMusicbrainz(limit) {
      if (limit <= 0) return [];
      return check(
        await db
          .from("music_tracks")
          .select("id, title, artist_name, duration_ms")
          .is("mb_checked_at", null)
          .order("created_at")
          .limit(limit),
        "tracks to check",
      ) as {
        id: string;
        title: string;
        artist_name: string;
        duration_ms: number | null;
      }[];
    },

    async setMusicbrainz(id, match) {
      const checked = { mb_checked_at: new Date().toISOString() };
      if (!match) {
        check(
          await db.from("music_tracks").update(checked).eq("id", id),
          "musicbrainz",
        );
        return "ok";
      }
      const res = await db
        .from("music_tracks")
        .update({ ...checked, mbid: match.mbid, isrc: match.isrc ?? null })
        .eq("id", id);
      // 23505: unique violation on the ISRC — the same recording is already in the catalog.
      if (res.error?.code === "23505") {
        check(
          await db
            .from("music_tracks")
            .update({ ...checked, mbid: match.mbid })
            .eq("id", id),
          "musicbrainz",
        );
        return "conflict";
      }
      check(res, "musicbrainz");
      return "ok";
    },

    async provider(id: ProviderId | "spotify", patch: ProviderPatch) {
      const at = new Date().toISOString();
      check(
        await db
          .from("music_providers")
          .update({
            status: patch.status,
            last_sync_at: at,
            ...(patch.configured !== undefined
              ? { configured: patch.configured }
              : {}),
            ...(patch.error !== undefined ? { last_error: patch.error } : {}),
            ...(patch.success ? { last_success_at: at } : {}),
          })
          .eq("id", id),
        "provider status",
      );
    },
  };
}

/** Provider responses in music_api_cache (server only). A failing cache never fails the sync. */
export function supabaseCache(db: SupabaseClient): Cache {
  return {
    async get(key) {
      const { data } = await db
        .from("music_api_cache")
        .select("body")
        .eq("key", key)
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();
      return data ? (data as { body: unknown }).body : undefined;
    },
    async set(key, body, ttlSeconds) {
      await db.from("music_api_cache").upsert({
        key,
        body,
        fetched_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
      });
    },
  };
}
