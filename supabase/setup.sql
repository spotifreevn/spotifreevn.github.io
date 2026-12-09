-- Spotifree: database, file storage and permissions for the admin page.
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste this file → Run.
--
-- Everyone can read (listen); only accounts listed in public.admins can add,
-- change or delete songs, albums and files. Members (anyone who signs up) can
-- only read and write their own library (liked songs, playlists...).
-- Safe to run again after changes: every step checks what already exists.

-- ---------- Admins ----------
create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade
);
alter table public.admins enable row level security;
drop policy if exists "admins: read own row" on public.admins;
create policy "admins: read own row" on public.admins for select using (user_id = auth.uid());

-- An admin who turned on "Xác minh 2 lớp" (TOTP) in Studio → Bảo mật only counts as one once this sign-in
-- has passed it (aal2): a stolen password alone then can't change the music, the files or any account.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
    and (
      coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
    )
$$;

-- ---------- Catalog ----------
-- An artist is a singer, a group (nhóm nhạc) or a band (ban nhạc): all the same here.
-- image_url: the artist's photo, or an album cover used as their picture.
create table if not exists public.artists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  image_url text,
  image_path text,
  created_at timestamptz not null default now()
);
-- Projects created before artists were merged: drop solo / group / band.
alter table public.artists add column if not exists image_path text;
alter table public.artists drop column if exists kind;
-- One artist per name (capital letters don't matter).
create unique index if not exists artists_name_unique on public.artists (lower(name));
-- Artist page like Spotify's: a wide cover photo at the top, an "about" text
-- (Giới thiệu) and a "verified" tick.
alter table public.artists add column if not exists banner_url text;
alter table public.artists add column if not exists banner_path text;
alter table public.artists add column if not exists bio text;
alter table public.artists add column if not exists verified boolean not null default false;

create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist_id uuid not null references public.artists on delete cascade,
  cover_url text,
  cover_path text,
  year int,
  genre text,
  created_at timestamptz not null default now()
);
-- Album, EP or single ("Đĩa đơn"), shown in the artist's discography.
alter table public.albums add column if not exists type text not null default 'Album'
  check (type in ('Album', 'EP', 'Đĩa đơn'));

create table if not exists public.songs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  album_id uuid references public.albums on delete set null,
  audio_url text not null,
  audio_path text not null,
  cover_url text,
  cover_path text,
  duration int,
  year int,
  genre text,
  track_number int,
  plays bigint not null default 0,
  created_at timestamptz not null default now()
);
alter table public.songs add column if not exists plays bigint not null default 0;
-- Music analysis (tempo, key, energy, start/end) for smart transitions; filled in by Studio.
alter table public.songs add column if not exists analysis jsonb;
-- Every genre of a song, main one first (the column genre stays the main one), and when Studio's AI last
-- sorted it into genres (Studio → Thể loại bằng AI).
alter table public.songs add column if not exists genres text[];
alter table public.songs add column if not exists genres_ai_at timestamptz;

-- Who performs a song (one or more artists / groups / bands), in order.
create table if not exists public.song_artists (
  song_id uuid not null references public.songs on delete cascade,
  artist_id uuid not null references public.artists on delete cascade,
  position int not null default 0,
  primary key (song_id, artist_id)
);

do $$
declare t text;
begin
  foreach t in array array['artists', 'albums', 'songs', 'song_artists'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s: public read" on public.%I', t, t);
    execute format('create policy "%s: public read" on public.%I for select using (true)', t, t);
    execute format('drop policy if exists "%s: admin write" on public.%I', t, t);
    execute format(
      'create policy "%s: admin write" on public.%I for all using (public.is_admin()) with check (public.is_admin())',
      t, t
    );
  end loop;
end $$;

-- Let the website (Data API) reach the tables. Row level security above still
-- limits writes to admins; this is needed when "Grant API access to new tables
-- automatically" was left off while creating the project.
grant usage on schema public to anon, authenticated;
grant select on public.artists, public.albums, public.songs, public.song_artists to anon, authenticated;
grant insert, update, delete on public.artists, public.albums, public.songs, public.song_artists to authenticated;
grant select on public.admins to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- Play counts ("lượt nghe"): the app adds one after 30 seconds of listening.
-- Listeners can only add 1 to a song this way, never change anything else.
-- Days are counted in Vietnam's time; daily_plays feeds Studio → Thống kê (stats.sql).
create or replace function public.vn_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Ho_Chi_Minh')::date
$$;
create table if not exists public.daily_plays (
  day date primary key,
  plays bigint not null default 0
);
alter table public.daily_plays enable row level security; -- no policies: functions only

create or replace function public.count_play(song uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.songs set plays = plays + 1 where id = count_play.song;
  if found then
    insert into public.daily_plays (day, plays) values (public.vn_today(), 1)
      on conflict (day) do update set plays = daily_plays.plays + 1;
  end if;
end $$;
revoke all on function public.count_play(uuid) from public;
grant execute on function public.count_play(uuid) to anon, authenticated;

-- Monthly listeners ("người nghe hằng tháng"): different people who played an
-- artist in the last 28 days. A listener is a random id kept on the device
-- (or the member's account id), never a name or an email. Nobody can read
-- this table directly; the two functions below are the only way in.
create table if not exists public.listens (
  artist_id uuid not null references public.artists on delete cascade,
  listener uuid not null,
  day date not null default current_date,
  primary key (artist_id, listener, day)
);
create index if not exists listens_day on public.listens (day);
alter table public.listens enable row level security;

-- One play: adds 1 to the song and remembers who listened to its artists today.
create or replace function public.count_listen(song uuid, listener uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.songs set plays = plays + 1 where id = count_listen.song;
  if found then
    insert into public.daily_plays (day, plays) values (public.vn_today(), 1)
      on conflict (day) do update set plays = daily_plays.plays + 1;
  end if;
  insert into public.listens (artist_id, listener)
    select sa.artist_id, count_listen.listener from public.song_artists sa where sa.song_id = count_listen.song
    on conflict do nothing;
  -- Now and then, forget listens older than a month.
  if random() < 0.02 then
    delete from public.listens where day < current_date - 30;
  end if;
end $$;
revoke all on function public.count_listen(uuid, uuid) from public;
grant execute on function public.count_listen(uuid, uuid) to anon, authenticated;

create or replace function public.monthly_listeners() returns table (artist_id uuid, listeners bigint)
language sql stable security definer set search_path = public as $$
  select l.artist_id, count(distinct l.listener) from public.listens l
  where l.day > current_date - 28
  group by l.artist_id
$$;
revoke all on function public.monthly_listeners() from public;
grant execute on function public.monthly_listeners() to anon, authenticated;

-- ---------- Members' libraries ----------
-- One row per member: liked songs, playlists, saved albums, followed artists.
create table if not exists public.user_libraries (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) < 2000000),
  updated_at timestamptz not null default now()
);
alter table public.user_libraries enable row level security;
drop policy if exists "user_libraries: own row" on public.user_libraries;
create policy "user_libraries: own row" on public.user_libraries for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.user_libraries to authenticated;

-- ---------- Giai điệu chung (Blend) ----------
-- A playlist that mixes the taste of 2–10 members. Each member keeps a list of
-- song ids that stands for their taste (liked songs, playlists...); the app
-- mixes them. Members only see blends they are in. Friends join with the
-- invite link, which holds the blend's random id.
create table if not exists public.blends (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.blend_members (
  blend_id uuid not null references public.blends on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  tracks jsonb not null default '[]'::jsonb
    check (jsonb_typeof(tracks) = 'array' and jsonb_array_length(tracks) <= 100),
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (blend_id, user_id)
);
alter table public.blends enable row level security;
alter table public.blend_members enable row level security;

create or replace function public.is_blend_member(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blend_members where blend_id = b and user_id = auth.uid())
$$;

drop policy if exists "blends: members read" on public.blends;
create policy "blends: members read" on public.blends for select to authenticated
  using (owner = auth.uid() or public.is_blend_member(id));
drop policy if exists "blends: owner create" on public.blends;
create policy "blends: owner create" on public.blends for insert to authenticated
  with check (owner = auth.uid());
drop policy if exists "blends: owner delete" on public.blends;
create policy "blends: owner delete" on public.blends for delete to authenticated
  using (owner = auth.uid());

drop policy if exists "blend_members: members read" on public.blend_members;
create policy "blend_members: members read" on public.blend_members for select to authenticated
  using (public.is_blend_member(blend_id));
drop policy if exists "blend_members: own row update" on public.blend_members;
create policy "blend_members: own row update" on public.blend_members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "blend_members: leave" on public.blend_members;
create policy "blend_members: leave" on public.blend_members for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.blends to authenticated;
grant select, update, delete on public.blend_members to authenticated;
grant execute on function public.is_blend_member(uuid) to authenticated;

-- Join (or create your own membership in) a blend, at most 10 people.
create or replace function public.join_blend(blend uuid, member_name text, member_tracks jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Cần đăng nhập'; end if;
  if not exists (select 1 from public.blends b where b.id = join_blend.blend) then
    raise exception 'Không tìm thấy Giai điệu chung này';
  end if;
  if not public.is_blend_member(join_blend.blend)
     and (select count(*) from public.blend_members m where m.blend_id = join_blend.blend) >= 10 then
    raise exception 'Giai điệu chung này đã đủ 10 người';
  end if;
  insert into public.blend_members (blend_id, user_id, name, tracks)
  values (join_blend.blend, auth.uid(), left(coalesce(nullif(trim(member_name), ''), 'Bạn'), 60), member_tracks)
  on conflict (blend_id, user_id) do update
    set name = excluded.name, tracks = excluded.tracks, updated_at = now();
end $$;
revoke all on function public.join_blend(uuid, text, jsonb) from public;
grant execute on function public.join_blend(uuid, text, jsonb) to authenticated;

-- What the invite page shows before joining: only the members' names.
create or replace function public.blend_invite(blend uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select array_agg(m.name order by m.joined_at) from public.blend_members m where m.blend_id = blend_invite.blend
$$;
revoke all on function public.blend_invite(uuid) from public;
grant execute on function public.blend_invite(uuid) to anon, authenticated;

-- ---------- File storage ----------
-- Public buckets: anyone can play / view the files; only admins can upload or delete.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('audio', 'audio', true, 52428800,
   array['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/flac']),
  ('images', 'images', true, 10485760,
   array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "spotifree: admin upload" on storage.objects;
create policy "spotifree: admin upload" on storage.objects for insert to authenticated
  with check (bucket_id in ('audio', 'images') and public.is_admin());

drop policy if exists "spotifree: admin update" on storage.objects;
create policy "spotifree: admin update" on storage.objects for update to authenticated
  using (bucket_id in ('audio', 'images') and public.is_admin());

drop policy if exists "spotifree: admin delete" on storage.objects;
create policy "spotifree: admin delete" on storage.objects for delete to authenticated
  using (bucket_id in ('audio', 'images') and public.is_admin());

-- ---------- Make yourself the admin ----------
-- 1. Authentication → Users → Add user → Create new user (your email + a strong password,
--    tick "Auto Confirm User").
-- 2. Run this line with your email:
--
--    insert into public.admins (user_id) select id from auth.users where email = 'EMAIL_CUA_BAN';
--
-- 3. Authentication → Sign In / Providers:
--    - "Allow new users to sign up": ON, so listeners can create member accounts.
--      Members can never change the music: that needs a row in public.admins.
--    - "Confirm email": OFF, unless you set up your own SMTP server (Authentication →
--      Emails → SMTP Settings). Supabase's built-in mailer only delivers to your own
--      team's addresses, so members would never get the confirmation email.
