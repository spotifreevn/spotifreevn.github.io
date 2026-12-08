-- Spotifree: Studio → Thống kê (accounts, visits, plays per day; edit or delete accounts) and the
-- "Google sign-in only for existing accounts" check. Run in Supabase → SQL Editor after setup.sql. Safe to run again.
--
-- Only adds things: two tables (visits, daily_plays) and functions. Existing data is never deleted
-- or changed. count_play / count_listen are replaced by the same functions that also add the play to
-- today's total (setup.sql has the same versions, so running either file again keeps them).
--
-- Privacy: a visitor is the random id the app keeps on the device (the same one used for "người
-- nghe hằng tháng"), plus the account id when signed in. No IP address, no browser details. Only
-- admins can read any of it, through the functions at the end.

-- Days are counted in Vietnam's time.
create or replace function public.vn_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Ho_Chi_Minh')::date
$$;

-- ---------- plays per day ----------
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

-- ---------- visits ----------
-- One row per device per day: how many times the app was opened (sessions) and pages viewed.
create table if not exists public.visits (
  day date not null,
  visitor uuid not null,
  user_id uuid references auth.users on delete set null,
  sessions int not null default 0,
  views int not null default 0,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (day, visitor)
);
create index if not exists visits_user on public.visits (user_id) where user_id is not null;
alter table public.visits enable row level security; -- no policies: functions only

-- Called by the app: a new session (opened, or back after 30 minutes away) and/or pages viewed.
create or replace function public.track_visit(visitor uuid, new_session boolean, views int) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.visits (day, visitor, user_id, sessions, views)
  values (public.vn_today(), track_visit.visitor, auth.uid(), case when new_session then 1 else 0 end,
          greatest(0, least(coalesce(track_visit.views, 0), 200)))
  -- (By constraint name: "visitor" is also a parameter here.)
  on conflict on constraint visits_pkey do update set
    sessions = least(visits.sessions + excluded.sessions, 500),
    views = least(visits.views + excluded.views, 20000),
    user_id = coalesce(excluded.user_id, visits.user_id),
    last_at = now();
end $$;
revoke all on function public.track_visit(uuid, boolean, int) from public;
grant execute on function public.track_visit(uuid, boolean, int) to anon, authenticated;

-- ---------- for admins: Studio → Thống kê ----------
create or replace function public.admin_stats(days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := public.vn_today();
  n int := least(greatest(coalesce(days, 30), 7), 365);
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới xem được thống kê';
  end if;
  return jsonb_build_object(
    'today', today,
    'tracking_since', (select min(day) from public.visits),
    'accounts', (select count(*) from auth.users),
    'accounts_google', (select count(distinct user_id) from auth.identities where provider = 'google'),
    'accounts_new_7d', (select count(*) from auth.users where (created_at at time zone 'Asia/Ho_Chi_Minh')::date > today - 7),
    'members_active_30d', (select count(distinct user_id) from public.visits where day > today - 30 and user_id is not null),
    'plays_total', (select coalesce(sum(plays), 0) from public.songs),
    'plays_today', (select coalesce(sum(plays), 0) from public.daily_plays where day = today),
    'visitors_today', (select count(*) from public.visits where day = today),
    'sessions_today', (select coalesce(sum(sessions), 0) from public.visits where day = today),
    'views_today', (select coalesce(sum(views), 0) from public.visits where day = today),
    'visitors_30d', (select count(distinct visitor) from public.visits where day > today - 30),
    'sessions_30d', (select coalesce(sum(sessions), 0) from public.visits where day > today - 30),
    'views_30d', (select coalesce(sum(views), 0) from public.visits where day > today - 30),
    'daily', (
      select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'visitors', coalesce(v.visitors, 0),
        'members', coalesce(v.members, 0),
        'sessions', coalesce(v.sessions, 0),
        'views', coalesce(v.views, 0),
        'plays', coalesce(p.plays, 0),
        'signups', coalesce(s.signups, 0)
      ) order by d.day)
      from (select (today - g)::date as day from generate_series(0, n - 1) g) d
      left join (
        select day, count(*) as visitors, count(distinct user_id) as members, sum(sessions) as sessions, sum(views) as views
        from public.visits where day > today - n group by day
      ) v on v.day = d.day
      left join public.daily_plays p on p.day = d.day
      left join (
        select (created_at at time zone 'Asia/Ho_Chi_Minh')::date as day, count(*) as signups
        from auth.users group by 1
      ) s on s.day = d.day
    )
  );
end $$;
revoke all on function public.admin_stats(int) from public, anon;
grant execute on function public.admin_stats(int) to authenticated;

-- The accounts, newest first: email, name, how they sign in, when they joined and were last seen.
drop function if exists public.admin_accounts(text, int, int);
create or replace function public.admin_accounts(search text default null, lim int default 50, off int default 0)
returns table (
  id uuid,
  email text,
  name text,
  providers text[],
  created_at timestamptz,
  last_sign_in_at timestamptz,
  last_seen_at timestamptz,
  liked int,
  playlists int,
  is_admin boolean,
  total bigint
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới xem được danh sách tài khoản';
  end if;
  return query
    select
      u.id,
      u.email::text,
      coalesce(nullif(u.raw_user_meta_data ->> 'display_name', ''), u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
      coalesce(array(select jsonb_array_elements_text(u.raw_app_meta_data -> 'providers')), array['email']),
      u.created_at,
      u.last_sign_in_at,
      (select max(v.last_at) from public.visits v where v.user_id = u.id),
      coalesce(jsonb_array_length(case when jsonb_typeof(l.data -> 'liked') = 'array' then l.data -> 'liked' end), 0),
      coalesce(jsonb_array_length(case when jsonb_typeof(l.data -> 'playlists') = 'array' then l.data -> 'playlists' end), 0),
      exists (select 1 from public.admins a where a.user_id = u.id),
      count(*) over ()
    from auth.users u
    left join public.user_libraries l on l.user_id = u.id
    where search is null or search = ''
       or u.email ilike '%' || search || '%'
       or coalesce(u.raw_user_meta_data ->> 'display_name', u.raw_user_meta_data ->> 'full_name', '') ilike '%' || search || '%'
    order by u.created_at desc
    limit least(greatest(coalesce(lim, 50), 1), 200) offset greatest(coalesce(off, 0), 0);
end $$;
revoke all on function public.admin_accounts(text, int, int) from public, anon;
grant execute on function public.admin_accounts(text, int, int) to authenticated;

-- ---------- for admins: edit or delete an account ----------
-- Name for everyone; email and password only for accounts that sign in with email (a Google account's
-- email belongs to Google, and it has no Spotifree password). Leave a value null to keep it.
-- Another admin's email and password can't be changed here (one admin account can't take over another).
-- A new email or password signs the account out everywhere else, so whoever had it can't stay signed in.
create or replace function public.admin_update_account(
  target uuid,
  new_name text default null,
  new_email text default null,
  new_password text default null
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  cur_email text;
  email_only boolean;
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới sửa được tài khoản';
  end if;
  select u.email into cur_email from auth.users u where u.id = target;
  if not found then
    raise exception 'Không tìm thấy tài khoản này';
  end if;
  email_only := not exists (select 1 from auth.identities i where i.user_id = target and i.provider <> 'email');
  if (coalesce(new_password, '') <> '' or (new_email is not null and lower(btrim(new_email)) <> lower(coalesce(cur_email, ''))))
     and target <> auth.uid() and exists (select 1 from public.admins a where a.user_id = target) then
    raise exception 'Không đổi email hay mật khẩu của tài khoản quản trị viên ở đây';
  end if;

  if new_name is not null then
    new_name := btrim(new_name);
    if char_length(new_name) > 60 then
      raise exception 'Tên tối đa 60 ký tự';
    end if;
    update auth.users
      set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('display_name', nullif(new_name, '')),
          updated_at = now()
      where id = target;
  end if;

  if new_email is not null and lower(btrim(new_email)) <> lower(coalesce(cur_email, '')) then
    if not email_only then
      raise exception 'Tài khoản Google dùng email của Google, không đổi ở đây được';
    end if;
    new_email := lower(btrim(new_email));
    if new_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      raise exception 'Email không hợp lệ';
    end if;
    if exists (select 1 from auth.users u where lower(u.email) = new_email and u.id <> target) then
      raise exception 'Email này đã thuộc tài khoản khác';
    end if;
    update auth.users
      set email = new_email, email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
      where id = target;
    update auth.identities
      set identity_data = identity_data || jsonb_build_object('email', new_email), updated_at = now()
      where user_id = target and provider = 'email';
    delete from auth.sessions where user_id = target and id::text <> coalesce(auth.jwt() ->> 'session_id', '');
  end if;

  if coalesce(new_password, '') <> '' then
    if not email_only then
      raise exception 'Tài khoản Google đăng nhập bằng Google, không có mật khẩu Spotifree';
    end if;
    if char_length(new_password) < 8 then
      raise exception 'Mật khẩu cần ít nhất 8 ký tự';
    end if;
    update auth.users
      set encrypted_password = crypt(new_password, gen_salt('bf')), updated_at = now()
      where id = target;
    delete from auth.sessions where user_id = target and id::text <> coalesce(auth.jwt() ->> 'session_id', '');
  end if;
end $$;
revoke all on function public.admin_update_account(uuid, text, text, text) from public, anon;
grant execute on function public.admin_update_account(uuid, text, text, text) to authenticated;

-- Deletes the account with its library (liked songs, playlists, blends). Admin accounts can't be
-- deleted here: remove them from public.admins first. Their past visits stay, without the account.
create or replace function public.admin_delete_account(target uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Chỉ quản trị viên mới xóa được tài khoản';
  end if;
  if exists (select 1 from public.admins a where a.user_id = target) then
    raise exception 'Không xóa được tài khoản quản trị viên';
  end if;
  delete from auth.users where id = target;
  if not found then
    raise exception 'Không tìm thấy tài khoản này';
  end if;
end $$;
revoke all on function public.admin_delete_account(uuid) from public, anon;
grant execute on function public.admin_delete_account(uuid) to authenticated;

-- ---------- "Đăng nhập bằng Google" only for existing accounts ----------
-- Google creates the account on the first sign-in. When that happened from the "Đăng nhập" page (the
-- listener hasn't signed up), the app calls this to take the just-made account back, then sends them
-- to "Đăng ký". It only deletes the caller's own account, and only one this very sign-in created:
-- Google only, made in the last 10 minutes and signed in just that once. Never an admin.
create or replace function public.cancel_google_signup() returns boolean
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null or exists (select 1 from public.admins a where a.user_id = me) then
    return false;
  end if;
  delete from auth.users u
   where u.id = me
     and u.created_at > now() - interval '10 minutes'
     and (u.last_sign_in_at is null or u.last_sign_in_at < u.created_at + interval '10 seconds')
     and exists (select 1 from auth.identities i where i.user_id = me and i.provider = 'google')
     and not exists (select 1 from auth.identities i where i.user_id = me and i.provider <> 'google');
  return found;
end $$;
revoke all on function public.cancel_google_signup() from public, anon;
grant execute on function public.cancel_google_signup() to authenticated;
