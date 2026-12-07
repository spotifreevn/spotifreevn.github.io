-- Spotifree: music catalog synced from music APIs (metadata, artwork, charts, previews).
-- Run in Supabase → SQL Editor after setup.sql (it uses public.is_admin()). Safe to run again.
--
-- What lives here is METADATA from providers (Apple Music charts and iTunes lookups, Last.fm
-- charts, MusicBrainz identifiers). It is not music Spotifree may stream: tracks carry an
-- `availability` ('metadata', 'preview', 'stream'), and only a licensed source may ever set 'stream'.
-- Writes come only from the music-sync Edge Function (service role); visitors can only read.

-- ---------- extensions (scheduling) ----------
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- ---------- catalog ----------
create table if not exists public.music_artists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  genre text,
  image_url text,
  external_url text,
  -- Lowercase, no accents ("son tung m-tp"): what search matches against.
  search text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.music_albums (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist_id uuid references public.music_artists (id) on delete set null,
  artist_name text not null,
  kind text not null default 'Album' check (kind in ('Album', 'EP', 'Đĩa đơn')),
  release_date date,
  artwork_url text,
  track_count int,
  genre text,
  copyright text,
  external_url text,
  search text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.music_tracks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist_id uuid references public.music_artists (id) on delete set null,
  artist_name text not null,
  album_id uuid references public.music_albums (id) on delete set null,
  album_title text,
  track_number int,
  disc_number int,
  duration_ms int,
  release_date date,
  genre text,
  explicit boolean not null default false,
  -- International Standard Recording Code: one recording, whatever release it is on.
  isrc text,
  -- MusicBrainz recording id, once matched (see the musicbrainz job).
  mbid text,
  mb_checked_at timestamptz,
  artwork_url text,
  -- 30-second sample from the provider; may only be used the way its terms allow (Apple: to promote
  -- the song, shown next to the "Listen on Apple Music" badge).
  preview_url text,
  preview_source text,
  external_url text,
  -- metadata: details only; preview: a provider sample may be played; stream: a licensed full-track
  -- source (stream_url) Spotifree has the rights to. Nothing sets 'stream' today.
  availability text not null default 'metadata' check (availability in ('metadata', 'preview', 'stream')),
  stream_url text,
  search text not null default '',
  -- "title|first artist", lowercase without accents: lets a chart that only names songs (Last.fm)
  -- point at a song already in the catalog. Used for linking chart rows, never to merge recordings.
  match_key text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists music_tracks_isrc on public.music_tracks (isrc) where isrc is not null;
create index if not exists music_tracks_album on public.music_tracks (album_id);
create index if not exists music_tracks_artist on public.music_tracks (artist_id);
create index if not exists music_tracks_match on public.music_tracks (match_key);
create index if not exists music_albums_artist on public.music_albums (artist_id);
create index if not exists music_albums_release on public.music_albums (release_date desc);

-- Which provider id is which catalog row: the key to never creating the same thing twice.
create table if not exists public.music_external_ids (
  provider text not null,
  kind text not null check (kind in ('artist', 'album', 'track')),
  external_id text not null,
  entity_id uuid not null,
  url text,
  primary key (provider, kind, external_id)
);
create index if not exists music_external_ids_entity on public.music_external_ids (entity_id);

-- ---------- charts (the latest snapshot of each) ----------
create table if not exists public.music_charts (
  id text primary key, -- e.g. apple:vn:songs, apple:vn:new-albums, lastfm:vn:tracks
  provider text not null,
  storefront text not null, -- vn, us, … or global
  kind text not null check (kind in ('songs', 'albums', 'artists')),
  title text not null,
  source_url text,
  updated_at timestamptz not null default now()
);
create table if not exists public.music_chart_entries (
  chart_id text not null references public.music_charts (id) on delete cascade,
  position int not null,
  track_id uuid references public.music_tracks (id) on delete cascade,
  album_id uuid references public.music_albums (id) on delete cascade,
  artist_id uuid references public.music_artists (id) on delete cascade,
  -- As the chart printed them (Last.fm rows may not match anything in the catalog).
  name text not null,
  artist_name text,
  external_url text,
  primary key (chart_id, position)
);

-- ---------- sync: providers, settings, history, cache ----------
create table if not exists public.music_providers (
  id text primary key,
  name text not null,
  enabled boolean not null default true,
  -- Whether the Edge Function found the key it needs (checked on each run).
  configured boolean not null default false,
  status text not null default 'idle' check (status in ('idle', 'ok', 'error', 'not_configured', 'disabled')),
  last_sync_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  note text
);
insert into public.music_providers (id, name, enabled, configured, status, note) values
  ('apple', 'Apple Music (bảng xếp hạng, iTunes)', true, true, 'idle',
   'Không cần khóa. Bảng xếp hạng theo khu vực, thông tin bài hát, album, nghệ sĩ, ảnh bìa và đoạn nghe thử 30 giây.'),
  ('lastfm', 'Last.fm', true, false, 'not_configured',
   'Cần LASTFM_API_KEY (Last.fm yêu cầu gói Pro trả phí để có khóa). Bảng xếp hạng bài hát, nghệ sĩ theo quốc gia và toàn cầu.'),
  ('musicbrainz', 'MusicBrainz', true, true, 'idle',
   'Không cần khóa, tối đa 1 yêu cầu mỗi giây. Bổ sung mã ISRC và mã MusicBrainz khi khớp chắc chắn.'),
  ('spotify', 'Spotify Web API', false, false, 'disabled',
   'Chưa tích hợp: chế độ phát triển cần tài khoản Premium và chỉ cho 5 người dùng; chế độ mở rộng chỉ dành cho doanh nghiệp có từ 250.000 người dùng mỗi tháng.')
on conflict (id) do update set name = excluded.name, note = excluded.note;

create table if not exists public.music_settings (
  id int primary key default 1 check (id = 1),
  -- Apple storefronts to sync, Vietnam first.
  storefronts text[] not null default array['vn', 'us'],
  chart_size int not null default 50 check (chart_size between 10 and 100),
  schedule text not null default '17 */6 * * *',
  musicbrainz_per_run int not null default 20 check (musicbrainz_per_run between 0 and 60),
  updated_at timestamptz not null default now()
);
insert into public.music_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.music_sync_runs (
  id bigserial primary key,
  job text not null,
  trigger text not null default 'manual' check (trigger in ('manual', 'cron')),
  triggered_by uuid,
  status text not null default 'running' check (status in ('running', 'success', 'partial', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  artists int not null default 0,
  albums int not null default 0,
  tracks int not null default 0,
  api_calls int not null default 0,
  cache_hits int not null default 0,
  errors jsonb not null default '[]'::jsonb,
  log jsonb not null default '[]'::jsonb
);
create index if not exists music_sync_runs_started on public.music_sync_runs (started_at desc);

-- Provider responses, so a re-run within the TTL doesn't call the API again. Server only.
create table if not exists public.music_api_cache (
  key text primary key,
  body jsonb not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- ---------- permissions ----------
alter table public.music_artists enable row level security;
alter table public.music_albums enable row level security;
alter table public.music_tracks enable row level security;
alter table public.music_external_ids enable row level security;
alter table public.music_charts enable row level security;
alter table public.music_chart_entries enable row level security;
alter table public.music_providers enable row level security;
alter table public.music_settings enable row level security;
alter table public.music_sync_runs enable row level security;
alter table public.music_api_cache enable row level security; -- no policies: service role only

drop policy if exists "music_artists: read" on public.music_artists;
create policy "music_artists: read" on public.music_artists for select using (true);
drop policy if exists "music_albums: read" on public.music_albums;
create policy "music_albums: read" on public.music_albums for select using (true);
drop policy if exists "music_tracks: read" on public.music_tracks;
create policy "music_tracks: read" on public.music_tracks for select using (true);
drop policy if exists "music_external_ids: read" on public.music_external_ids;
create policy "music_external_ids: read" on public.music_external_ids for select using (true);
drop policy if exists "music_charts: read" on public.music_charts;
create policy "music_charts: read" on public.music_charts for select using (true);
drop policy if exists "music_chart_entries: read" on public.music_chart_entries;
create policy "music_chart_entries: read" on public.music_chart_entries for select using (true);
-- Sync status and settings: admins only (secrets never live in these tables).
drop policy if exists "music_providers: admins read" on public.music_providers;
create policy "music_providers: admins read" on public.music_providers for select to authenticated using (public.is_admin());
drop policy if exists "music_settings: admins read" on public.music_settings;
create policy "music_settings: admins read" on public.music_settings for select to authenticated using (public.is_admin());
drop policy if exists "music_sync_runs: admins read" on public.music_sync_runs;
create policy "music_sync_runs: admins read" on public.music_sync_runs for select to authenticated using (public.is_admin());

-- ---------- scheduled sync ----------
-- The schedule calls the Edge Function with a random token kept in Vault; the function checks it
-- with music_check_sync_token(). Nobody has to copy a secret anywhere.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'music_sync_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'music_sync_token', 'Spotifree music-sync schedule');
  end if;
  if not exists (select 1 from vault.secrets where name = 'music_sync_url') then
    -- The project's public URL (the same one the web app uses).
    perform vault.create_secret('https://umxeotpvwdpcpoxexgvh.supabase.co/functions/v1/music-sync', 'music_sync_url', 'Spotifree music-sync endpoint');
  end if;
end $$;

create or replace function public.music_check_sync_token(token text) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'music_sync_token' and decrypted_secret = token)
$$;
revoke all on function public.music_check_sync_token(text) from public, anon, authenticated;
grant execute on function public.music_check_sync_token(text) to service_role;

-- (Re)schedule from music_settings.schedule: the charts at minute 17, everything that builds on them
-- (new releases, Last.fm, MusicBrainz) at minute 47, so each run fits the Edge Function time limit.
create or replace function public.music_cron_command(job text) returns text
language sql immutable set search_path = '' as $$
  select format($cmd$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'music_sync_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-sync-token', (select decrypted_secret from vault.decrypted_secrets where name = 'music_sync_token')
      ),
      body := jsonb_build_object('job', %L, 'trigger', 'cron'),
      timeout_milliseconds := 300000
    )
  $cmd$, job)
$$;

create or replace function public.music_apply_schedule() returns void
language plpgsql security definer set search_path = '' as $$
declare
  s text;
begin
  select schedule into s from public.music_settings where id = 1;
  perform cron.schedule('spotifree-music-charts', s, public.music_cron_command('charts'));
  perform cron.schedule('spotifree-music-enrich', regexp_replace(s, '^17 ', '47 '), public.music_cron_command('enrich'));
  -- The single job of the first version of this file.
  if exists (select 1 from cron.job where jobname = 'spotifree-music-sync') then
    perform cron.unschedule('spotifree-music-sync');
  end if;
end $$;
revoke all on function public.music_apply_schedule() from public, anon, authenticated;

-- Admins change what is synced and how often (Studio → Nguồn dữ liệu).
create or replace function public.music_update_settings(
  p_storefronts text[], p_chart_size int, p_schedule text, p_musicbrainz_per_run int
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới đổi được cài đặt đồng bộ';
  end if;
  if p_schedule not in ('17 */3 * * *', '17 */6 * * *', '17 */12 * * *', '17 3 * * *') then
    raise exception 'Lịch không hợp lệ';
  end if;
  if coalesce(array_length(p_storefronts, 1), 0) = 0 or array_length(p_storefronts, 1) > 8
     or exists (select 1 from unnest(p_storefronts) x where x !~ '^[a-z]{2}$') then
    raise exception 'Khu vực không hợp lệ';
  end if;
  update public.music_settings
     set storefronts = p_storefronts, chart_size = p_chart_size, schedule = p_schedule,
         musicbrainz_per_run = p_musicbrainz_per_run, updated_at = now()
   where id = 1;
  perform public.music_apply_schedule();
end $$;
revoke all on function public.music_update_settings(text[], int, text, int) from public, anon;
grant execute on function public.music_update_settings(text[], int, text, int) to authenticated;

-- Whether the schedule exists and is active (cron.job isn't readable by visitors).
create or replace function public.music_schedule_status() returns table (schedule text, active boolean)
language sql security definer set search_path = '' stable as $$
  select j.schedule, j.active from cron.job j where public.is_admin() and j.jobname = 'spotifree-music-charts'
$$;
revoke all on function public.music_schedule_status() from public, anon;
grant execute on function public.music_schedule_status() to authenticated;

select public.music_apply_schedule();
