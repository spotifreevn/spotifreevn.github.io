-- Spotifree: music catalog synced from free music APIs (iTunes Search / lookup and the Apple Music
-- charts feed, MusicBrainz). No API key anywhere.
-- Run in Supabase → SQL Editor after setup.sql (it uses public.is_admin()). Safe to run again: it
-- creates what is missing and upgrades an older version of itself in place.
--
-- Studio's own data (public.artists, albums, songs, song_artists) is only ever READ here: the sync
-- links catalog rows to it (local_*_id) instead of copying or changing it. Nothing in this file
-- drops, truncates or rewrites those tables.
--
-- What lives here is METADATA. It is not music Spotifree may stream: tracks carry an `availability`
-- ('metadata', 'preview', 'stream') and only a licensed source may ever set 'stream'.
-- Writes come only from the music-sync Edge Function (service role) and a few admin-only functions.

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
  -- Lowercase, no accents ("son tung m tp"): what search and matching use.
  search text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- MusicBrainz details, once matched (metadata task).
alter table public.music_artists add column if not exists mbid text;
alter table public.music_artists add column if not exists country text;
alter table public.music_artists add column if not exists artist_type text;
alter table public.music_artists add column if not exists aliases text[] not null default '{}';
-- The aliases folded like `search`, to match an artist under another name.
alter table public.music_artists add column if not exists alias_keys text[] not null default '{}';
alter table public.music_artists add column if not exists mb_checked_at timestamptz;
-- Followed: imported by an admin, so their discography is kept up to date.
alter table public.music_artists add column if not exists followed boolean not null default false;
alter table public.music_artists add column if not exists albums_synced_at timestamptz;
-- The Apple storefront they were found in (their releases are looked up there).
alter table public.music_artists add column if not exists storefront text;
-- The same artist in Studio, when there is exactly one.
alter table public.music_artists add column if not exists local_artist_id uuid references public.artists (id) on delete set null;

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
alter table public.music_albums add column if not exists mbid text;
alter table public.music_albums add column if not exists release_type text;
alter table public.music_albums add column if not exists country text;
alter table public.music_albums add column if not exists mb_checked_at timestamptz;
-- When its track list was last fetched (albums task); null = not yet.
alter table public.music_albums add column if not exists tracks_synced_at timestamptz;
alter table public.music_albums add column if not exists local_album_id uuid references public.albums (id) on delete set null;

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
  -- MusicBrainz recording id, once matched.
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
  -- "title|first artist", lowercase without accents: finds the Studio song with the same name.
  -- Used to link, never to merge recordings.
  match_key text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Original, remix, live…: different recordings, never merged.
alter table public.music_tracks add column if not exists version text not null default 'original';
alter table public.music_tracks drop constraint if exists music_tracks_version_check;
alter table public.music_tracks add constraint music_tracks_version_check
  check (version in ('original', 'remix', 'live', 'acoustic', 'instrumental', 'remastered', 'other'));
-- The same recording uploaded in Studio (title, artist and length agree).
alter table public.music_tracks add column if not exists local_song_id uuid references public.songs (id) on delete set null;
-- The song's official video on YouTube (the artist's channel, VEVO or YouTube's "- Topic" channel),
-- found by the youtube-match Edge Function and played through YouTube's embedded player. Not a
-- licence for Spotifree to stream the song: YouTube plays it, on YouTube's terms.
-- youtube_checked_at: when it was last searched (null: never); null youtube_id after a search: none found.
alter table public.music_tracks add column if not exists youtube_id text;
alter table public.music_tracks add column if not exists youtube_channel text;
alter table public.music_tracks add column if not exists youtube_checked_at timestamptz;

create unique index if not exists music_tracks_isrc on public.music_tracks (isrc) where isrc is not null;
create index if not exists music_tracks_album on public.music_tracks (album_id);
create index if not exists music_tracks_artist on public.music_tracks (artist_id);
create index if not exists music_tracks_match on public.music_tracks (match_key);
create index if not exists music_tracks_local on public.music_tracks (local_song_id) where local_song_id is not null;
create index if not exists music_tracks_mb on public.music_tracks (created_at) where mb_checked_at is null;
create index if not exists music_albums_artist on public.music_albums (artist_id);
create index if not exists music_albums_release on public.music_albums (release_date desc);
create index if not exists music_albums_tracks_due on public.music_albums (release_date desc) where tracks_synced_at is null;
create index if not exists music_artists_search on public.music_artists (search);
create index if not exists music_artists_followed on public.music_artists (albums_synced_at) where followed;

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
  id text primary key, -- e.g. apple:vn:songs, apple:vn:new-albums
  provider text not null,
  storefront text not null,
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
  name text not null,
  artist_name text,
  external_url text,
  primary key (chart_id, position)
);
-- Charts of providers Spotifree no longer uses (Last.fm). Charts are rebuilt by every sync; no song,
-- album or artist is removed.
delete from public.music_charts where provider <> 'apple';

-- ---------- sync: providers, settings, tasks, history, imports, review, cache ----------
create table if not exists public.music_providers (
  id text primary key,
  name text not null,
  enabled boolean not null default true,
  configured boolean not null default false,
  status text not null default 'idle' check (status in ('idle', 'ok', 'error', 'not_configured', 'disabled')),
  last_sync_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  note text
);
-- Only the two free sources. (Last.fm now needs a paid Pro account for an API key; Spotify isn't a
-- source of music for Spotifree.)
delete from public.music_providers where id not in ('apple', 'musicbrainz');
insert into public.music_providers (id, name, enabled, configured, status, note) values
  ('apple', 'Apple: iTunes Search và bảng xếp hạng', true, true, 'idle',
   'Không cần khóa. Tìm nghệ sĩ, album, bài hát (iTunes Search), danh sách bài của album, ảnh bìa, thời lượng, ngày phát hành, thể loại, đoạn nghe thử 30 giây; bảng xếp hạng theo khu vực.'),
  ('musicbrainz', 'MusicBrainz', true, true, 'idle',
   'Không cần khóa, tối đa 1 yêu cầu mỗi giây. Mã MusicBrainz, quốc gia, loại nghệ sĩ, bí danh, loại bản phát hành và ISRC, chỉ khi khớp chắc chắn.')
on conflict (id) do update set name = excluded.name, note = excluded.note, enabled = true, configured = true,
  status = case when public.music_providers.status in ('not_configured', 'disabled') then 'idle' else public.music_providers.status end;

create table if not exists public.music_settings (
  id int primary key default 1 check (id = 1),
  -- Apple storefronts to sync, Vietnam first.
  storefronts text[] not null default array['vn', 'us'],
  chart_size int not null default 50 check (chart_size between 10 and 100),
  schedule text not null default '', -- unused since the per-task schedule (music_sync_tasks)
  musicbrainz_per_run int not null default 20 check (musicbrainz_per_run between 0 and 60),
  updated_at timestamptz not null default now()
);
insert into public.music_settings (id) values (1) on conflict (id) do nothing;

-- What the sync does, each on its own schedule. A run does one task for at most ~2 minutes (the
-- Edge Function time limit); a task with work left (has_more) carries on in the next run.
create table if not exists public.music_sync_tasks (
  id text primary key check (id in ('charts', 'artists', 'albums', 'metadata')),
  position int not null,
  interval_hours int not null check (interval_hours between 1 and 720),
  enabled boolean not null default true,
  next_run_at timestamptz not null default now(),
  -- The admin who asked for a run now (null: the schedule).
  requested_by uuid,
  last_run_at timestamptz,
  last_status text check (last_status in ('success', 'partial', 'failed')),
  has_more boolean not null default false
);
insert into public.music_sync_tasks (id, position, interval_hours) values
  ('charts', 1, 12),   -- bảng xếp hạng và nhạc mới
  ('artists', 2, 24),  -- album mới của nghệ sĩ đang theo dõi / trên bảng xếp hạng
  ('albums', 3, 24),   -- danh sách bài của album
  ('metadata', 4, 24)  -- MusicBrainz, liên kết với Studio
on conflict (id) do nothing;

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
alter table public.music_sync_runs add column if not exists new_artists int not null default 0;
alter table public.music_sync_runs add column if not exists new_albums int not null default 0;
alter table public.music_sync_runs add column if not exists new_tracks int not null default 0;
create index if not exists music_sync_runs_started on public.music_sync_runs (started_at desc);

-- "Nhập" in Studio: an artist (with everything they released), an album or a song found with
-- iTunes Search. Done by the next run, so every write goes through the one sync at a time.
create table if not exists public.music_import_requests (
  id bigserial primary key,
  kind text not null check (kind in ('artist', 'album', 'track')),
  external_id text not null check (external_id ~ '^[0-9]{1,20}$'),
  storefront text not null default 'vn' check (storefront ~ '^[a-z]{2}$'),
  name text,
  requested_by uuid,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  entity_id uuid,
  error text,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists music_import_requests_pending on public.music_import_requests (id) where status = 'pending';

-- "Cần xác minh": two records that may be the same but aren't certain to be. Never merged
-- automatically; an admin links or dismisses them.
create table if not exists public.music_review (
  id bigserial primary key,
  kind text not null check (kind in ('artist', 'album', 'track')),
  entity_id uuid not null,
  -- local_artist / local_album / local_song: may be this Studio record; isrc: shares an ISRC.
  reason text not null check (reason in ('local_artist', 'local_album', 'local_song', 'isrc')),
  title text not null,
  detail text,
  candidates jsonb not null default '[]'::jsonb, -- [{ "id": uuid, "name": text }]
  status text not null default 'open' check (status in ('open', 'linked', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid,
  unique (kind, entity_id, reason)
);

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
alter table public.music_sync_tasks enable row level security;
alter table public.music_sync_runs enable row level security;
alter table public.music_import_requests enable row level security;
alter table public.music_review enable row level security;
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
-- Sync status, settings, imports and review: admins only (no secret lives in any of these tables).
drop policy if exists "music_providers: admins read" on public.music_providers;
create policy "music_providers: admins read" on public.music_providers for select to authenticated using (public.is_admin());
drop policy if exists "music_settings: admins read" on public.music_settings;
create policy "music_settings: admins read" on public.music_settings for select to authenticated using (public.is_admin());
drop policy if exists "music_sync_tasks: admins read" on public.music_sync_tasks;
create policy "music_sync_tasks: admins read" on public.music_sync_tasks for select to authenticated using (public.is_admin());
drop policy if exists "music_sync_runs: admins read" on public.music_sync_runs;
create policy "music_sync_runs: admins read" on public.music_sync_runs for select to authenticated using (public.is_admin());
drop policy if exists "music_import_requests: admins read" on public.music_import_requests;
create policy "music_import_requests: admins read" on public.music_import_requests for select to authenticated using (public.is_admin());
drop policy if exists "music_review: admins read" on public.music_review;
create policy "music_review: admins read" on public.music_review for select to authenticated using (public.is_admin());

-- ---------- running the sync ----------
-- pg_cron calls music_tick() every 10 minutes; it starts the Edge Function only when a task is due
-- or an import is waiting, with a random token kept in Vault (nobody copies a secret anywhere).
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

-- Starts a run if there is something to do and nothing running. Returns whether it did.
create or replace function public.music_tick() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.music_sync_runs where status = 'running' and started_at > now() - interval '3 minutes') then
    return false;
  end if;
  if not exists (select 1 from public.music_sync_tasks where enabled and next_run_at <= now())
     and not exists (select 1 from public.music_import_requests where status = 'pending') then
    return false;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'music_sync_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-sync-token', (select decrypted_secret from vault.decrypted_secrets where name = 'music_sync_token')
    ),
    body := jsonb_build_object('job', 'tick'),
    timeout_milliseconds := 10000
  );
  return true;
end $$;
revoke all on function public.music_tick() from public, anon, authenticated;
grant execute on function public.music_tick() to service_role;

-- Called by the Edge Function: picks the task most overdue (or pending imports), records the run.
-- One run at a time: a lock, and no claim while a run younger than 3 minutes is going. A run older
-- than that was cut off by the time limit and is closed as failed.
create or replace function public.music_claim_task() returns table (run_id bigint, task text, triggered_by uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_task text;
  v_by uuid;
  v_run bigint;
begin
  perform pg_advisory_xact_lock(7302811);
  if exists (select 1 from public.music_sync_runs r where r.status = 'running' and r.started_at > now() - interval '3 minutes') then
    return;
  end if;
  update public.music_sync_runs r
     set status = 'failed', finished_at = now(),
         errors = r.errors || jsonb_build_array(jsonb_build_object('job', 'run', 'message', 'Bị dừng giữa chừng (quá giới hạn thời gian của Edge Function)'))
   where r.status = 'running';
  select t.id, t.requested_by into v_task, v_by
    from public.music_sync_tasks t
   where t.enabled and t.next_run_at <= now()
   order by t.next_run_at, t.position
   limit 1;
  if v_task is null then
    if not exists (select 1 from public.music_import_requests where status = 'pending') then
      return;
    end if;
    v_task := 'imports';
    select i.requested_by into v_by from public.music_import_requests i where i.status = 'pending' order by i.id limit 1;
  else
    -- If this run is cut off, the task is tried again in 15 minutes rather than at once.
    update public.music_sync_tasks set next_run_at = now() + interval '15 minutes', requested_by = null where id = v_task;
  end if;
  insert into public.music_sync_runs (job, trigger, triggered_by)
  values (v_task, case when v_by is null then 'cron' else 'manual' end, v_by)
  returning id into v_run;
  return query select v_run, v_task, v_by;
end $$;
revoke all on function public.music_claim_task() from public, anon, authenticated;
grant execute on function public.music_claim_task() to service_role;

-- After a run: when the task is next due. Work left → again soon (p_retry_minutes); failed → in
-- 30 minutes; done → after its interval. An admin's "run now" during the run is kept.
create or replace function public.music_finish_task(p_task text, p_status text, p_has_more boolean, p_retry_minutes int)
returns void
language sql security definer set search_path = '' as $$
  update public.music_sync_tasks
     set last_run_at = now(), last_status = p_status, has_more = p_has_more,
         next_run_at = case
           when requested_by is not null then next_run_at
           when p_status = 'failed' then now() + interval '30 minutes'
           when p_has_more then now() + make_interval(mins => greatest(p_retry_minutes, 0))
           else now() + make_interval(hours => interval_hours)
         end
   where id = p_task
$$;
revoke all on function public.music_finish_task(text, text, boolean, int) from public, anon, authenticated;
grant execute on function public.music_finish_task(text, text, boolean, int) to service_role;

-- ---------- what admins can do (Studio → Nguồn dữ liệu) ----------
create or replace function public.music_run_now(p_tasks text[]) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới chạy được đồng bộ';
  end if;
  update public.music_sync_tasks set next_run_at = now(), requested_by = auth.uid() where id = any (p_tasks) and enabled;
  return public.music_tick();
end $$;
revoke all on function public.music_run_now(text[]) from public, anon;
grant execute on function public.music_run_now(text[]) to authenticated;

create or replace function public.music_request_import(p_kind text, p_external_id text, p_storefront text, p_name text)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới nhập được dữ liệu';
  end if;
  select id into v_id from public.music_import_requests
   where kind = p_kind and external_id = p_external_id and status = 'pending';
  if v_id is null then
    insert into public.music_import_requests (kind, external_id, storefront, name, requested_by)
    values (p_kind, p_external_id, p_storefront, left(p_name, 300), auth.uid())
    returning id into v_id;
  end if;
  perform public.music_tick();
  return v_id;
end $$;
revoke all on function public.music_request_import(text, text, text, text) from public, anon;
grant execute on function public.music_request_import(text, text, text, text) to authenticated;

-- Follow an artist: their releases are fetched and kept up to date (artists task).
create or replace function public.music_follow(p_artist uuid, p_follow boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới đổi được';
  end if;
  update public.music_artists
     set followed = p_follow, albums_synced_at = case when p_follow then null else albums_synced_at end
   where id = p_artist;
  if p_follow then
    update public.music_sync_tasks set next_run_at = now() where id = 'artists' and enabled;
    perform public.music_tick();
  end if;
end $$;
revoke all on function public.music_follow(uuid, boolean) from public, anon;
grant execute on function public.music_follow(uuid, boolean) to authenticated;

-- "Cần xác minh": link to one of the candidates, or dismiss (it won't come back).
create or replace function public.music_resolve_review(p_id bigint, p_action text, p_target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.music_review;
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới xác minh được';
  end if;
  select * into r from public.music_review where id = p_id;
  if r.id is null then
    raise exception 'Không tìm thấy mục cần xác minh';
  end if;
  if p_action = 'link' then
    if r.reason = 'isrc' or not exists (select 1 from jsonb_array_elements(r.candidates) c where c ->> 'id' = p_target::text) then
      raise exception 'Không liên kết được mục này';
    end if;
    if r.reason = 'local_artist' then
      update public.music_artists set local_artist_id = p_target where id = r.entity_id;
    elsif r.reason = 'local_album' then
      update public.music_albums set local_album_id = p_target where id = r.entity_id;
    elsif r.reason = 'local_song' then
      update public.music_tracks set local_song_id = p_target where id = r.entity_id;
    end if;
    update public.music_review set status = 'linked', resolved_at = now(), resolved_by = auth.uid() where id = p_id;
  elsif p_action = 'dismiss' then
    update public.music_review set status = 'dismissed', resolved_at = now(), resolved_by = auth.uid() where id = p_id;
  else
    raise exception 'Thao tác không hợp lệ';
  end if;
end $$;
revoke all on function public.music_resolve_review(bigint, text, uuid) from public, anon;
grant execute on function public.music_resolve_review(bigint, text, uuid) to authenticated;

-- What is synced and how often.
drop function if exists public.music_update_settings(text[], int, text, int);
create or replace function public.music_update_settings(
  p_storefronts text[], p_chart_size int, p_musicbrainz_per_run int, p_intervals jsonb, p_enabled jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới đổi được cài đặt đồng bộ';
  end if;
  if coalesce(array_length(p_storefronts, 1), 0) = 0 or array_length(p_storefronts, 1) > 8
     or exists (select 1 from unnest(p_storefronts) x where x !~ '^[a-z]{2}$') then
    raise exception 'Khu vực không hợp lệ';
  end if;
  if exists (select 1 from jsonb_each_text(p_intervals) e where e.value not in ('6', '12', '24', '48', '168')) then
    raise exception 'Lịch không hợp lệ';
  end if;
  update public.music_settings
     set storefronts = p_storefronts, chart_size = p_chart_size, musicbrainz_per_run = p_musicbrainz_per_run, updated_at = now()
   where id = 1;
  update public.music_sync_tasks t
     set interval_hours = coalesce((p_intervals ->> t.id)::int, t.interval_hours),
         enabled = coalesce((p_enabled ->> t.id)::boolean, t.enabled),
         -- A shorter interval takes effect now, not after the old one runs out.
         next_run_at = least(t.next_run_at, coalesce(t.last_run_at, now()) + make_interval(hours => coalesce((p_intervals ->> t.id)::int, t.interval_hours)))
   where p_intervals ? t.id or p_enabled ? t.id;
end $$;
revoke all on function public.music_update_settings(text[], int, int, jsonb, jsonb) from public, anon;
grant execute on function public.music_update_settings(text[], int, int, jsonb, jsonb) to authenticated;

-- ---------- schedule ----------
-- The first versions of this file ran two fixed jobs; one tick every 10 minutes replaces them.
drop function if exists public.music_schedule_status();
drop function if exists public.music_apply_schedule();
drop function if exists public.music_cron_command(text);
do $$
declare
  j text;
begin
  foreach j in array array['spotifree-music-sync', 'spotifree-music-charts', 'spotifree-music-enrich'] loop
    if exists (select 1 from cron.job where jobname = j) then
      perform cron.unschedule(j);
    end if;
  end loop;
end $$;
select cron.schedule('spotifree-music-tick', '*/10 * * * *', 'select public.music_tick()');
