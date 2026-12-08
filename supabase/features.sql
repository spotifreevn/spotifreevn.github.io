-- Spotifree: listener features (deleting your own account, "Quên mật khẩu", lyrics).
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
