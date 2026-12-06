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

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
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
create or replace function public.count_play(song uuid) returns void
language sql security definer set search_path = public as $$
  update public.songs set plays = plays + 1 where id = song
$$;
revoke all on function public.count_play(uuid) from public;
grant execute on function public.count_play(uuid) to anon, authenticated;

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
