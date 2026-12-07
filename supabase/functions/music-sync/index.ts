/**
 * Edge Function "music-sync": updates the music catalog from music APIs.
 *
 * Called by the schedule (pg_cron, see supabase/music-catalog.sql) with the x-sync-token header, or by
 * an admin from Studio → Nguồn dữ liệu (their sign-in token). Answers at once with the run id and keeps
 * working in the background; progress and results land in music_sync_runs.
 *
 * Secrets (Supabase → Edge Functions → Secrets), never sent to the browser:
 *   LASTFM_API_KEY  optional, turns on the Last.fm charts.
 * SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
 */
import { createClient } from "@supabase/supabase-js";
import { supabaseCache, supabaseDb } from "./db.ts";
import { Http } from "./providers.ts";
import { JOBS, Sync, type Job } from "./sync.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

/** A run older than this that still says "running" was cut off (time limit, crash). */
const STALE_MS = 15 * 60_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Chỉ nhận POST" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const service = createClient(
    url,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  // Who is asking: the schedule (token from Vault) or a signed-in admin.
  let trigger: "cron" | "manual" = "manual";
  let by: string | null = null;
  const token = req.headers.get("x-sync-token");
  if (token) {
    const { data } = await service.rpc("music_check_sync_token", { token });
    if (data !== true) return reply(401, { error: "Token không hợp lệ" });
    trigger = "cron";
  } else {
    const jwt = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!jwt) return reply(401, { error: "Cần đăng nhập" });
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false },
    });
    const { data: user } = await asUser.auth.getUser(jwt);
    const { data: admin } = await asUser.rpc("is_admin");
    if (!user.user || admin !== true)
      return reply(403, { error: "Chỉ quản trị viên mới chạy được đồng bộ" });
    by = user.user.id;
  }

  const body = (await req.json().catch(() => ({}))) as { job?: string };
  const job = (JOBS as string[]).includes(body.job ?? "")
    ? (body.job as Job)
    : "all";

  // One run at a time; a run stuck in "running" for too long is closed as failed.
  const { data: running } = await service
    .from("music_sync_runs")
    .select("id, started_at")
    .eq("status", "running");
  for (const r of running ?? []) {
    if (Date.now() - Date.parse(r.started_at) > STALE_MS) {
      await service
        .from("music_sync_runs")
        .update({
          status: "failed",
          finished_at: new Date().toISOString(),
          errors: [
            { job: "run", message: "Bị dừng giữa chừng (quá thời gian)" },
          ],
        })
        .eq("id", r.id);
    } else {
      return reply(409, {
        error: "Đang có một lượt đồng bộ chạy",
        runId: r.id,
      });
    }
  }

  const { data: run, error } = await service
    .from("music_sync_runs")
    .insert({ job, trigger, triggered_by: by })
    .select("id")
    .single();
  if (error || !run)
    return reply(500, {
      error: `Không tạo được lượt đồng bộ: ${error?.message}`,
    });

  const http = new Http(supabaseCache(service));
  const sync = new Sync(
    supabaseDb(service),
    http,
    Deno.env.get("LASTFM_API_KEY") || undefined,
  );
  const work = (async () => {
    try {
      await sync.run(job);
    } catch (e) {
      sync.stats.errors.push({
        job,
        message: e instanceof Error ? e.message : String(e),
      });
    }
    const { errors, log, artists, albums, tracks } = sync.stats;
    const done = artists + albums + tracks > 0 || log.length > 0;
    await service
      .from("music_sync_runs")
      .update({
        status: errors.length === 0 ? "success" : done ? "partial" : "failed",
        finished_at: new Date().toISOString(),
        artists,
        albums,
        tracks,
        api_calls: http.stats.calls,
        cache_hits: http.stats.cacheHits,
        errors,
        log,
      })
      .eq("id", run.id);
    // Old cache entries.
    await service
      .from("music_api_cache")
      .delete()
      .lt("expires_at", new Date().toISOString());
  })();

  if (typeof EdgeRuntime !== "undefined") {
    EdgeRuntime.waitUntil(work);
    return reply(202, { runId: run.id, job });
  }
  await work;
  return reply(200, { runId: run.id, job });
});
