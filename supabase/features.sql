-- Spotifree: listener features (account deletion, "Quên mật khẩu", lyrics, profiles, shared playlists, Tổng kết năm, E).
-- Run in Supabase → SQL Editor after setup.sql and stats.sql. Safe to run again.
--
-- Only adds things: tables and functions. Existing data is never deleted or changed.

-- ---------- Xóa tài khoản (by the listener) ----------
-- Deletes the signed-in account with its library (liked songs, playlists, blends). Admin accounts
-- can't delete themselves (another admin, or the SQL editor, has to).
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Bạn chưa đăng nhập';
  end if;
  if public.is_admin() then
    raise exception 'Tài khoản quản trị viên không tự xóa được';
  end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------- Quên mật khẩu ----------
-- Without an email sender (SMTP) set up in Supabase, the reset email can't go out. The listener's
-- request then waits here, and an admin sets a new password in Studio → Thống kê → Tài khoản.
-- The request says nothing about whether the email has an account (no account guessing).
create table if not exists public.password_requests (
  id bigint generated always as identity primary key,
  email text not null,
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create index if not exists password_requests_open on public.password_requests (lower(email)) where handled_at is null;
alter table public.password_requests enable row level security; -- no policies: functions only

create or replace function public.request_password_help(email text) returns void
language plpgsql security definer set search_path = public as $$
declare
  e text := lower(btrim(coalesce(request_password_help.email, '')));
begin
  if char_length(e) > 200 or e !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Email không hợp lệ';
  end if;
  if (select count(*) from public.password_requests p where p.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Đang có quá nhiều yêu cầu. Thử lại sau ít phút.';
  end if;
  -- One open request per email is enough.
  if exists (select 1 from public.password_requests p where lower(p.email) = e and p.handled_at is null) then
    return;
  end if;
  insert into public.password_requests (email) values (e);
end $$;
revoke all on function public.request_password_help(text) from public;
grant execute on function public.request_password_help(text) to anon, authenticated;

-- For admins: the open requests, with the account each email belongs to (if any).
create or replace function public.admin_password_requests()
returns table (id bigint, email text, created_at timestamptz, user_id uuid, providers text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới xem được yêu cầu';
  end if;
  return query
    select p.id, p.email, p.created_at, u.id,
           coalesce(array(select jsonb_array_elements_text(u.raw_app_meta_data -> 'providers')), array[]::text[])
    from public.password_requests p
    left join auth.users u on lower(u.email) = lower(p.email)
    where p.handled_at is null
    order by p.created_at;
end $$;
revoke all on function public.admin_password_requests() from public, anon;
grant execute on function public.admin_password_requests() to authenticated;

-- For admins: done (a new password was set, or nothing to do).
create or replace function public.admin_close_password_request(email text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới làm được việc này';
  end if;
  update public.password_requests p set handled_at = now()
   where lower(p.email) = lower(btrim(admin_close_password_request.email)) and p.handled_at is null;
end $$;
revoke all on function public.admin_close_password_request(text) from public, anon;
grant execute on function public.admin_close_password_request(text) to authenticated;

-- ---------- Lời bài hát ----------
-- Entered in Studio (Sửa bài hát → Lời bài hát): plain text, or LRC ("[00:12.30] Câu hát") for
-- lyrics that follow the song. Kept apart from songs so the catalog doesn't download every song's lyrics.
create table if not exists public.song_lyrics (
  song_id uuid primary key references public.songs on delete cascade,
  lyrics text not null check (char_length(lyrics) <= 20000),
  updated_at timestamptz not null default now()
);
alter table public.song_lyrics enable row level security;
drop policy if exists "song_lyrics: public read" on public.song_lyrics;
create policy "song_lyrics: public read" on public.song_lyrics for select using (true);
drop policy if exists "song_lyrics: admin write" on public.song_lyrics;
create policy "song_lyrics: admin write" on public.song_lyrics
  for all using (public.is_admin()) with check (public.is_admin());

-- ---------- Hồ sơ công khai, theo dõi người nghe ----------
-- A listener's profile is private until they turn on "Hồ sơ công khai" (a row here with public = true).
-- Only the name chosen is shown: never the email.
create table if not exists public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  public boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "profiles: own row" on public.profiles;
create policy "profiles: own row" on public.profiles for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.follows (
  follower uuid not null references auth.users on delete cascade,
  followee uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);
create index if not exists follows_followee on public.follows (followee);
alter table public.follows enable row level security;
-- Your own follows only; counts and lists of others go through the functions below.
drop policy if exists "follows: own rows" on public.follows;
create policy "follows: own rows" on public.follows for select to authenticated using (follower = auth.uid());
-- profiles' own rule hides other rows from the follower, so the check reads them as the database owner.
create or replace function public.is_public_profile(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.user_id = u and p.public)
$$;
revoke all on function public.is_public_profile(uuid) from public;
grant execute on function public.is_public_profile(uuid) to anon, authenticated;
drop policy if exists "follows: follow public profiles" on public.follows;
create policy "follows: follow public profiles" on public.follows for insert to authenticated
  with check (follower = auth.uid() and public.is_public_profile(followee));
drop policy if exists "follows: unfollow" on public.follows;
create policy "follows: unfollow" on public.follows for delete to authenticated using (follower = auth.uid());

-- ---------- Danh sách phát công khai và cộng tác ----------
-- A copy of a playlist from the owner's library, readable by anyone with the link. "public" also shows it on
-- the owner's profile. Collaborative ones are edited by everyone who joined with the invite link.
create table if not exists public.shared_playlists (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users on delete cascade,
  local_id text not null check (char_length(local_id) <= 40),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 300),
  tracks text[] not null default '{}' check (cardinality(tracks) <= 2000),
  public boolean not null default true,
  collaborative boolean not null default false,
  invite text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner, local_id)
);
alter table public.shared_playlists enable row level security;
-- The owner reads and writes their rows directly; everyone else goes through the functions below.
drop policy if exists "shared_playlists: owner" on public.shared_playlists;
create policy "shared_playlists: owner" on public.shared_playlists for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

create table if not exists public.playlist_members (
  playlist uuid not null references public.shared_playlists on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (playlist, user_id)
);
alter table public.playlist_members enable row level security; -- functions only

create or replace function public.profile_name(u uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select p.name from public.profiles p where p.user_id = u and p.public), 'Người nghe')
$$;
revoke all on function public.profile_name(uuid) from public;

-- A shared playlist by its link. The invite code only for its owner.
create or replace function public.get_shared_playlist(pid uuid)
returns table (id uuid, owner uuid, owner_name text, owner_public boolean, name text, description text, tracks text[],
               public boolean, collaborative boolean, is_owner boolean, is_member boolean, members int, invite text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, s.owner, public.profile_name(s.owner),
         exists (select 1 from public.profiles p where p.user_id = s.owner and p.public),
         s.name, s.description, s.tracks, s.public, s.collaborative,
         s.owner = auth.uid(),
         exists (select 1 from public.playlist_members m where m.playlist = s.id and m.user_id = auth.uid()),
         (select count(*)::int from public.playlist_members m where m.playlist = s.id),
         case when s.owner = auth.uid() then s.invite end,
         s.updated_at
  from public.shared_playlists s where s.id = pid
$$;
revoke all on function public.get_shared_playlist(uuid) from public;
grant execute on function public.get_shared_playlist(uuid) to anon, authenticated;

-- Collaborative playlists you joined (for your library and "Thêm vào danh sách phát").
create or replace function public.my_collab_playlists()
returns table (id uuid, owner_name text, name text, tracks text[], joined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, public.profile_name(s.owner), s.name, s.tracks, m.joined_at
  from public.playlist_members m join public.shared_playlists s on s.id = m.playlist
  where m.user_id = auth.uid() and s.collaborative
  order by m.joined_at desc
$$;
revoke all on function public.my_collab_playlists() from public, anon;
grant execute on function public.my_collab_playlists() to authenticated;

create or replace function public.join_playlist(pid uuid, code text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.shared_playlists;
begin
  if auth.uid() is null then raise exception 'Bạn chưa đăng nhập'; end if;
  select * into s from public.shared_playlists where id = pid;
  if not found then raise exception 'Không tìm thấy danh sách phát'; end if;
  if s.owner = auth.uid() then return; end if;
  if not s.collaborative or s.invite is null or s.invite <> code then
    raise exception 'Lời mời không còn hiệu lực';
  end if;
  if (select count(*) from public.playlist_members m where m.playlist = pid) >= 50 then
    raise exception 'Danh sách phát đã đủ 50 người cộng tác';
  end if;
  insert into public.playlist_members (playlist, user_id) values (pid, auth.uid()) on conflict do nothing;
end $$;
revoke all on function public.join_playlist(uuid, text) from public, anon;
grant execute on function public.join_playlist(uuid, text) to authenticated;

create or replace function public.leave_playlist(pid uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.playlist_members where playlist = pid and user_id = auth.uid()
$$;
revoke all on function public.leave_playlist(uuid) from public, anon;
grant execute on function public.leave_playlist(uuid) to authenticated;

-- Add and remove songs in a collaborative playlist (its owner or a member). Changes are merged, not
-- overwritten, so two people editing at once both keep their songs. Returns the songs after the change.
create or replace function public.edit_collab_playlist(pid uuid, add_tracks text[] default '{}', remove_tracks text[] default '{}')
returns text[]
language plpgsql security definer set search_path = public as $$
declare
  s public.shared_playlists;
  t text;
  pos int;
  result text[];
begin
  select * into s from public.shared_playlists where id = pid for update;
  if not found then raise exception 'Không tìm thấy danh sách phát'; end if;
  if not s.collaborative then raise exception 'Danh sách phát này không cho cộng tác'; end if;
  if s.owner is distinct from auth.uid()
     and not exists (select 1 from public.playlist_members m where m.playlist = pid and m.user_id = auth.uid()) then
    raise exception 'Bạn không phải người cộng tác của danh sách phát này';
  end if;
  result := s.tracks;
  foreach t in array coalesce(remove_tracks, '{}') loop
    pos := array_position(result, t);
    if pos is not null then result := result[1:pos - 1] || result[pos + 1:]; end if;
  end loop;
  foreach t in array coalesce(add_tracks, '{}') loop
    if char_length(t) between 1 and 80 and not (t = any (result)) and not t like 'local-%' then result := result || t; end if;
  end loop;
  if cardinality(result) > 2000 then raise exception 'Danh sách phát tối đa 2000 bài'; end if;
  update public.shared_playlists set tracks = result, updated_at = now() where id = pid;
  return result;
end $$;
revoke all on function public.edit_collab_playlist(uuid, text[], text[]) from public, anon;
grant execute on function public.edit_collab_playlist(uuid, text[], text[]) to authenticated;

-- A listener's public profile: name, followers, following, their public playlists.
create or replace function public.profile_view(u uuid)
returns table (user_id uuid, name text, followers int, following int, i_follow boolean, playlists jsonb)
language sql stable security definer set search_path = public as $$
  select p.user_id, p.name,
         (select count(*)::int from public.follows f join public.profiles q on q.user_id = f.follower and q.public where f.followee = p.user_id),
         (select count(*)::int from public.follows f join public.profiles q on q.user_id = f.followee and q.public where f.follower = p.user_id),
         exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = p.user_id),
         coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'tracks', s.tracks, 'collaborative', s.collaborative)
                                    order by s.updated_at desc)
                   from public.shared_playlists s where s.owner = p.user_id and s.public), '[]'::jsonb)
  from public.profiles p where p.user_id = u and (p.public or p.user_id = auth.uid())
$$;
revoke all on function public.profile_view(uuid) from public;
grant execute on function public.profile_view(uuid) to anon, authenticated;

-- Who follows a listener / who they follow (public profiles only).
create or replace function public.profile_people(u uuid, which text)
returns table (user_id uuid, name text)
language sql stable security definer set search_path = public as $$
  select q.user_id, q.name
  from public.follows f
  join public.profiles q on q.public and q.user_id = case when which = 'followers' then f.follower else f.followee end
  where (case when which = 'followers' then f.followee else f.follower end) = u
    and exists (select 1 from public.profiles p where p.user_id = u and (p.public or p.user_id = auth.uid()))
  order by f.created_at desc
  limit 200
$$;
revoke all on function public.profile_people(uuid, text) from public;
grant execute on function public.profile_people(uuid, text) to anon, authenticated;

-- Find listeners with a public profile by name (Tìm kiếm → Người nghe).
create or replace function public.search_profiles(q text)
returns table (user_id uuid, name text)
language sql stable security definer set search_path = public as $$
  select p.user_id, p.name from public.profiles p
  where p.public and char_length(btrim(q)) >= 2 and p.name ilike '%' || replace(replace(btrim(q), '%', ''), '_', '') || '%'
  order by char_length(p.name), p.name
  limit 20
$$;
revoke all on function public.search_profiles(text) from public;
grant execute on function public.search_profiles(text) to anon, authenticated;

-- ---------- Nội dung nhạy cảm (E) ----------
-- Marked in Studio (Sửa bài hát). Listeners can turn "Cho phép nội dung nhạy cảm" off to skip these songs.
alter table public.songs add column if not exists explicit boolean not null default false;

-- ---------- Tổng kết năm ----------
-- What each member listened to, per year and song: how many plays and how many seconds. Only the member
-- can read their own rows; the app adds to them through log_listening (not in "Nghe riêng tư").
create table if not exists public.listening_history (
  user_id uuid not null references auth.users on delete cascade,
  year int not null,
  song_id uuid not null references public.songs on delete cascade,
  plays int not null default 0,
  seconds int not null default 0,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (user_id, year, song_id)
);
alter table public.listening_history enable row level security;
drop policy if exists "listening_history: own rows" on public.listening_history;
create policy "listening_history: own rows" on public.listening_history for select to authenticated using (user_id = auth.uid());

create or replace function public.log_listening(song uuid, plays int, seconds int) returns void
language plpgsql security definer set search_path = public as $$
declare
  p int := least(greatest(coalesce(log_listening.plays, 0), 0), 1);
  s int := least(greatest(coalesce(log_listening.seconds, 0), 0), 900);
begin
  if auth.uid() is null or (p = 0 and s = 0) then return; end if;
  if not exists (select 1 from public.songs where id = song) then return; end if;
  insert into public.listening_history as h (user_id, year, song_id, plays, seconds)
    values (auth.uid(), extract(year from now() at time zone 'Asia/Ho_Chi_Minh')::int, song, p, s)
    on conflict (user_id, year, song_id) do update
      set plays = h.plays + excluded.plays, seconds = h.seconds + excluded.seconds, last_at = now();
end $$;
revoke all on function public.log_listening(uuid, int, int) from public, anon;
grant execute on function public.log_listening(uuid, int, int) to authenticated;

-- Your year: minutes, plays, songs, top songs and artists, and the years that have data.
create or replace function public.my_year_in_review(y int)
returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (
    select h.* from public.listening_history h where h.user_id = auth.uid() and h.year = y
  ), artists as (
    select sa.artist_id, sum(m.seconds)::int seconds, sum(m.plays)::int plays, count(*)::int songs
    from mine m join public.song_artists sa on sa.song_id = m.song_id
    group by sa.artist_id
  ), genres as (
    select s.genre, sum(m.seconds)::int seconds
    from mine m join public.songs s on s.id = m.song_id
    where s.genre is not null
    group by s.genre
  )
  select jsonb_build_object(
    'year', y,
    'seconds', coalesce((select sum(seconds) from mine), 0),
    'plays', coalesce((select sum(plays) from mine), 0),
    'songs', (select count(*) from mine),
    'artists', (select count(*) from artists),
    'since', (select min(first_at) from mine),
    'top_songs', coalesce((select jsonb_agg(jsonb_build_object('song_id', song_id, 'plays', plays, 'seconds', seconds))
                           from (select * from mine order by plays desc, seconds desc limit 10) t), '[]'::jsonb),
    'top_artists', coalesce((select jsonb_agg(jsonb_build_object('artist_id', artist_id, 'plays', plays, 'seconds', seconds, 'songs', songs))
                             from (select * from artists order by seconds desc, plays desc limit 5) t), '[]'::jsonb),
    'top_genre', (select genre from genres order by seconds desc limit 1),
    'years', coalesce((select jsonb_agg(distinct h.year) from public.listening_history h where h.user_id = auth.uid()), '[]'::jsonb)
  )
  where auth.uid() is not null
$$;
revoke all on function public.my_year_in_review(int) from public, anon;
grant execute on function public.my_year_in_review(int) to authenticated;
