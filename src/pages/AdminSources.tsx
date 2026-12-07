import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  Clock3,
  Database,
  Loader2,
  Play,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { STOREFRONT_NAMES } from "../lib/music";
import { supabase } from "../lib/supabase";
import { toast } from "../store/ui";

/**
 * Studio → Nguồn dữ liệu: the music APIs behind Bảng xếp hạng (Edge Function music-sync,
 * supabase/music-catalog.sql). Status, history, a manual sync and what to sync. Secrets
 * live in Supabase (Edge Function secrets) and are never read or shown here.
 */

interface Provider {
  id: string;
  name: string;
  enabled: boolean;
  configured: boolean;
  status: "idle" | "ok" | "error" | "not_configured" | "disabled";
  last_sync_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  note: string | null;
}
interface Settings {
  storefronts: string[];
  chart_size: number;
  schedule: string;
  musicbrainz_per_run: number;
  updated_at: string;
}
interface Run {
  id: number;
  job: string;
  trigger: "manual" | "cron";
  status: "running" | "success" | "partial" | "failed";
  started_at: string;
  finished_at: string | null;
  artists: number;
  albums: number;
  tracks: number;
  api_calls: number;
  cache_hits: number;
  errors: { job: string; message: string }[];
  log: string[];
}
interface Data {
  providers: Provider[];
  settings: Settings | null;
  runs: Run[];
  counts: { artists: number; albums: number; tracks: number };
  schedule: { schedule: string; active: boolean } | null;
}

const SCHEDULES: { value: string; label: string }[] = [
  { value: "17 */3 * * *", label: "Mỗi 3 giờ" },
  { value: "17 */6 * * *", label: "Mỗi 6 giờ" },
  { value: "17 */12 * * *", label: "Mỗi 12 giờ" },
  { value: "17 3 * * *", label: "Mỗi ngày (10:17 sáng giờ Việt Nam)" },
];
const JOB_NAMES: Record<string, string> = {
  all: "Tất cả",
  charts: "Bảng xếp hạng",
  enrich: "Bổ sung",
  releases: "Mới phát hành",
  lastfm: "Last.fm",
  musicbrainz: "MusicBrainz",
};

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
      })
    : "—";
const seconds = (r: Run) =>
  r.finished_at
    ? Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000)
    : null;

export function SourcesPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const db = supabase!;
    const count = (t: string) =>
      db.from(t).select("id", { count: "exact", head: true });
    const [p, s, r, a, al, tr, sc] = await Promise.all([
      db
        .from("music_providers")
        .select("*")
        .order("enabled", { ascending: false }),
      db.from("music_settings").select("*").eq("id", 1).maybeSingle(),
      db
        .from("music_sync_runs")
        .select("*")
        .order("started_at", { ascending: false })
        .limit(15),
      count("music_artists"),
      count("music_albums"),
      count("music_tracks"),
      db.rpc("music_schedule_status"),
    ]);
    if (p.error) {
      setMissing(true);
      return;
    }
    setMissing(false);
    setData({
      providers: p.data as Provider[],
      settings: (s.data as Settings | null) ?? null,
      runs: (r.data ?? []) as Run[],
      counts: {
        artists: a.count ?? 0,
        albums: al.count ?? 0,
        tracks: tr.count ?? 0,
      },
      schedule:
        ((sc.data as { schedule: string; active: boolean }[] | null) ??
          [])[0] ?? null,
    });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // While a run is going, follow it.
  const running = data?.runs.some((r) => r.status === "running");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void refresh(), 4000);
    return () => clearInterval(t);
  }, [running, refresh]);

  const sync = async (job: string) => {
    setBusy(job);
    const { error } = await supabase!.functions.invoke("music-sync", {
      body: { job },
    });
    setBusy(null);
    if (error) {
      let msg = "Không chạy được đồng bộ.";
      if (error instanceof FunctionsHttpError) {
        const status =
          error.context instanceof Response ? error.context.status : 0;
        const body =
          error.context instanceof Response
            ? await error.context.json().catch(() => null)
            : null;
        msg =
          status === 404
            ? 'Chưa triển khai Edge Function "music-sync" (xem hướng dẫn bên dưới).'
            : status === 409
              ? "Đang có một lượt đồng bộ chạy, đợi xong rồi thử lại."
              : (body?.error ?? `Lỗi ${status}`);
      } else if (error instanceof FunctionsFetchError) {
        msg =
          'Không gọi được Edge Function "music-sync": chưa triển khai, hoặc mất kết nối.';
      }
      toast(msg);
      return;
    }
    toast(`Đã bắt đầu: ${JOB_NAMES[job] ?? job}`);
    await refresh();
  };

  if (missing) return <SetupGuide step="sql" />;
  if (!data)
    return (
      <div className="flex justify-center py-16 text-subdued">
        <Loader2 size={26} className="animate-spin" />
      </div>
    );

  const neverRan = data.runs.length === 0;
  return (
    <div className="space-y-6">
      <Box
        title="Đồng bộ kho nhạc"
        hint="Tự lấy bảng xếp hạng, bài hát, album, nghệ sĩ và ảnh bìa từ các nguồn bên dưới, theo lịch. Chỉ là thông tin: Spotifree chỉ phát được đoạn nghe thử 30 giây của những bài này."
      >
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Nghệ sĩ" value={data.counts.artists} />
          <Stat label="Album" value={data.counts.albums} />
          <Stat label="Bài hát" value={data.counts.tracks} />
        </div>
        <div className="flex flex-wrap gap-2">
          <SyncButton
            busy={busy === "charts"}
            disabled={!!busy || !!running}
            onClick={() => void sync("charts")}
          >
            Đồng bộ bảng xếp hạng
          </SyncButton>
          <SyncButton
            busy={busy === "enrich"}
            disabled={!!busy || !!running}
            onClick={() => void sync("enrich")}
            secondary
          >
            Bổ sung (mới phát hành, Last.fm, MusicBrainz)
          </SyncButton>
          <button
            onClick={() => void refresh()}
            className="flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-subdued transition hover:bg-white/[0.07] hover:text-white"
          >
            <RefreshCw size={15} /> Làm mới
          </button>
        </div>
        {running && (
          <p className="flex items-center gap-2 text-sm text-subdued">
            <Loader2 size={14} className="animate-spin" /> Đang đồng bộ… (thường
            mất 1–2 phút)
          </p>
        )}
        <p className="text-sm text-subdued">
          Lịch tự động:{" "}
          {data.schedule ? (
            <span className="text-white">
              {SCHEDULES.find((s) => s.value === data.schedule!.schedule)
                ?.label ?? data.schedule.schedule}
              {data.schedule.active ? "" : " (đang tắt)"}
            </span>
          ) : (
            <span className="text-white">chưa có</span>
          )}
          . Bảng xếp hạng chạy ở phút 17, phần bổ sung ở phút 47.
        </p>
      </Box>

      {neverRan && <SetupGuide step="function" />}

      <Box
        title="Nguồn dữ liệu"
        hint="Khóa API nằm trong Supabase (Edge Functions → Secrets), không hiện ở đây."
      >
        <div className="grid gap-3 md:grid-cols-2">
          {data.providers.map((p) => (
            <ProviderCard key={p.id} p={p} />
          ))}
        </div>
      </Box>

      {data.settings && (
        <SettingsForm settings={data.settings} onSaved={refresh} />
      )}

      <Box title="Lịch sử đồng bộ" hint="15 lượt gần nhất.">
        {data.runs.length ? (
          <ul className="divide-y divide-white/[0.06]">
            {data.runs.map((r) => (
              <RunRow key={r.id} r={r} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-subdued">Chưa có lượt đồng bộ nào.</p>
        )}
      </Box>
    </div>
  );
}

function Box({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6">
      <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
      {hint && (
        <p className="mt-0.5 text-sm leading-relaxed text-subdued">{hint}</p>
      )}
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/[0.06]">
      <div className="text-[13px] text-subdued">{label}</div>
      <div className="text-2xl font-black tracking-tight tabular-nums">
        {value.toLocaleString("vi-VN")}
      </div>
    </div>
  );
}

function SyncButton({
  busy,
  disabled,
  onClick,
  secondary,
  children,
}: {
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  secondary?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition disabled:opacity-50 ${
        secondary
          ? "bg-white/[0.07] ring-1 ring-white/10 enabled:hover:bg-white/[0.12]"
          : "bg-white text-black enabled:hover:scale-[1.02]"
      }`}
    >
      {busy ? (
        <Loader2 size={15} className="animate-spin" />
      ) : (
        <Play size={15} />
      )}
      {children}
    </button>
  );
}

const STATUS: Record<
  Provider["status"],
  { label: string; icon: ReactNode; cls: string }
> = {
  ok: {
    label: "Hoạt động",
    icon: <CheckCircle2 size={14} />,
    cls: "text-emerald-300 bg-emerald-400/10",
  },
  error: {
    label: "Lỗi",
    icon: <XCircle size={14} />,
    cls: "text-red-300 bg-red-400/10",
  },
  not_configured: {
    label: "Chưa có khóa",
    icon: <AlertTriangle size={14} />,
    cls: "text-amber-200 bg-amber-300/10",
  },
  disabled: {
    label: "Chưa tích hợp",
    icon: <CircleDashed size={14} />,
    cls: "text-subdued bg-white/[0.06]",
  },
  idle: {
    label: "Chưa chạy",
    icon: <Clock3 size={14} />,
    cls: "text-subdued bg-white/[0.06]",
  },
};

function ProviderCard({ p }: { p: Provider }) {
  const s = STATUS[p.status] ?? STATUS.idle;
  return (
    <div className="rounded-2xl bg-white/[0.035] p-4 ring-1 ring-white/[0.06]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 font-bold">
          <Database size={16} className="shrink-0 text-subdued" />
          <span className="truncate">{p.name}</span>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}
        >
          {s.icon}
          {s.label}
        </span>
      </div>
      {p.note && (
        <p className="mt-2 text-sm leading-relaxed text-subdued">{p.note}</p>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-subdued">
        <dt>Lần chạy gần nhất</dt>
        <dd className="text-right text-white/80">{when(p.last_sync_at)}</dd>
        <dt>Thành công gần nhất</dt>
        <dd className="text-right text-white/80">{when(p.last_success_at)}</dd>
      </dl>
      {p.last_error && (
        <p className="mt-2 rounded-lg bg-red-400/10 px-2.5 py-1.5 text-xs break-words text-red-200">
          {p.last_error}
        </p>
      )}
    </div>
  );
}

function SettingsForm({
  settings,
  onSaved,
}: {
  settings: Settings;
  onSaved: () => Promise<void>;
}) {
  const [storefronts, setStorefronts] = useState(settings.storefronts);
  const [size, setSize] = useState(settings.chart_size);
  const [schedule, setSchedule] = useState(settings.schedule);
  const [mb, setMb] = useState(settings.musicbrainz_per_run);
  const [saving, setSaving] = useState(false);

  const toggle = (sf: string) =>
    setStorefronts((list) =>
      list.includes(sf)
        ? list.filter((x) => x !== sf)
        : [...list, sf].sort((a, b) => (a === "vn" ? -1 : b === "vn" ? 1 : 0)),
    );

  const save = async () => {
    setSaving(true);
    const { error } = await supabase!.rpc("music_update_settings", {
      p_storefronts: storefronts,
      p_chart_size: size,
      p_schedule: schedule,
      p_musicbrainz_per_run: mb,
    });
    setSaving(false);
    toast(
      error ? `Không lưu được: ${error.message}` : "Đã lưu cài đặt đồng bộ",
    );
    if (!error) await onSaved();
  };

  const select =
    "w-full rounded-xl bg-white/[0.06] px-3 py-2.5 text-sm ring-1 ring-white/10 outline-none focus:ring-white/30";
  return (
    <Box
      title="Cài đặt đồng bộ"
      hint="Khu vực đầu tiên được ưu tiên (mặc định Việt Nam)."
    >
      <div>
        <div className="mb-2 text-sm font-semibold">Khu vực (Apple Music)</div>
        <div className="flex flex-wrap gap-2">
          {Object.entries(STOREFRONT_NAMES)
            .filter(([k]) => k !== "global")
            .map(([k, name]) => (
              <button
                key={k}
                onClick={() => toggle(k)}
                aria-pressed={storefronts.includes(k)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 transition ${
                  storefronts.includes(k)
                    ? "bg-white text-black ring-white"
                    : "bg-white/[0.05] ring-white/10 hover:bg-white/[0.1]"
                }`}
              >
                {name}
              </button>
            ))}
        </div>
        {storefronts.length > 3 && (
          <p className="mt-2 text-xs text-amber-200">
            Nhiều khu vực làm lượt đồng bộ lâu hơn, có thể vượt giới hạn thời
            gian của Edge Function.
          </p>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold">
            Số bài mỗi bảng xếp hạng
          </span>
          <select
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            className={select}
          >
            {[25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold">
            Lịch cập nhật
          </span>
          <select
            value={schedule}
            onChange={(e) => setSchedule(e.target.value)}
            className={select}
          >
            {SCHEDULES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold">
            MusicBrainz mỗi lượt
          </span>
          <select
            value={mb}
            onChange={(e) => setMb(Number(e.target.value))}
            className={select}
          >
            {[0, 10, 20, 40].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "Tắt" : `${n} bài`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        onClick={() => void save()}
        disabled={saving || storefronts.length === 0}
        className="flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black transition enabled:hover:scale-[1.02] disabled:opacity-50"
      >
        {saving && <Loader2 size={15} className="animate-spin" />} Lưu cài đặt
      </button>
    </Box>
  );
}

const RUN_STATUS: Record<Run["status"], { label: string; cls: string }> = {
  running: { label: "Đang chạy", cls: "text-sky-200 bg-sky-400/10" },
  success: { label: "Thành công", cls: "text-emerald-300 bg-emerald-400/10" },
  partial: { label: "Có lỗi", cls: "text-amber-200 bg-amber-300/10" },
  failed: { label: "Thất bại", cls: "text-red-300 bg-red-400/10" },
};

function RunRow({ r }: { r: Run }) {
  const [open, setOpen] = useState(false);
  const s = RUN_STATUS[r.status];
  const secs = seconds(r);
  return (
    <li className="py-3">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 text-left text-sm"
        aria-expanded={open}
      >
        <span className="w-28 shrink-0 text-subdued tabular-nums">
          {when(r.started_at)}
        </span>
        <span className="min-w-24 font-semibold">
          {JOB_NAMES[r.job] ?? r.job}
        </span>
        <span className="text-xs text-subdued">
          {r.trigger === "cron" ? "Tự động" : "Thủ công"}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}
        >
          {s.label}
        </span>
        <span className="text-subdued tabular-nums">
          {r.artists} nghệ sĩ • {r.albums} album • {r.tracks} bài
        </span>
        <span className="ml-auto flex items-center gap-2 text-xs text-subdued tabular-nums">
          {r.api_calls} lần gọi API, {r.cache_hits} từ cache
          {secs !== null ? ` • ${secs} giây` : ""}
          <ChevronDown
            size={15}
            className={`transition ${open ? "rotate-180" : ""}`}
          />
        </span>
      </button>
      {open && (
        <div className="mt-2 space-y-1 rounded-xl bg-white/[0.03] p-3 text-xs leading-relaxed">
          {r.log.map((l, i) => (
            <p key={i} className="text-white/80">
              {l}
            </p>
          ))}
          {r.errors.map((e, i) => (
            <p key={i} className="break-words text-red-200">
              {JOB_NAMES[e.job.split(":")[0]] ?? e.job}
              {e.job.includes(":") ? ` (${e.job.split(":")[1]})` : ""}:{" "}
              {e.message}
            </p>
          ))}
          {!r.log.length && !r.errors.length && (
            <p className="text-subdued">Không có ghi chú.</p>
          )}
        </div>
      )}
    </li>
  );
}

/** What an admin (or the developer) still has to do on Supabase. */
function SetupGuide({ step }: { step: "sql" | "function" }) {
  return (
    <Box
      title={
        step === "sql"
          ? "Kho nhạc tự động chưa được cài đặt"
          : "Chưa có lượt đồng bộ nào"
      }
      hint={
        step === "sql"
          ? "Cần làm một lần trên Supabase. Không có khóa bí mật nào phải dán vào trang web."
          : 'Nếu bấm "Đồng bộ" báo chưa triển khai, làm bước 2 bên dưới.'
      }
    >
      <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-white/85">
        <li className={step === "function" ? "text-subdued line-through" : ""}>
          Supabase → SQL Editor: chạy toàn bộ file{" "}
          <code className="rounded bg-white/10 px-1">
            supabase/music-catalog.sql
          </code>{" "}
          (sau <code className="rounded bg-white/10 px-1">setup.sql</code>).
          File này tạo bảng, quyền truy cập và lịch chạy.
        </li>
        <li>
          Triển khai Edge Function:{" "}
          <code className="rounded bg-white/10 px-1">npx supabase login</code>,
          rồi{" "}
          <code className="rounded bg-white/10 px-1 break-all">
            npx supabase functions deploy music-sync --no-verify-jwt
          </code>{" "}
          (thư mục{" "}
          <code className="rounded bg-white/10 px-1">
            supabase/functions/music-sync
          </code>
          ).
        </li>
        <li>
          Không bắt buộc: thêm{" "}
          <code className="rounded bg-white/10 px-1">LASTFM_API_KEY</code> trong
          Supabase → Edge Functions → Secrets để bật bảng xếp hạng Last.fm.
        </li>
        <li>Quay lại đây, bấm "Đồng bộ bảng xếp hạng".</li>
      </ol>
    </Box>
  );
}
