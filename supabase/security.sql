-- Spotifree: security. Run in Supabase → SQL Editor (after setup.sql, stats.sql, features.sql). Safe to run again.
--
-- Only replaces two functions and adds one; no table, row or setting is changed. setup.sql and stats.sql
-- carry the same versions, so running those again later keeps this.
--
-- 1. Xác minh 2 lớp for admins: once an admin turns it on in Studio → Bảo mật, the database only treats
--    them as an admin after the 6-digit code of this sign-in (every song, album, file and account change
--    checks it, not just the Studio page).
--    MẤT ĐIỆN THOẠI? Chạy lệnh dưới đây ở SQL Editor (thay EMAIL_CUA_BAN bằng email quản trị viên), đăng nhập
--    Studio bằng mật khẩu rồi bật lại Xác minh 2 lớp với điện thoại mới:
--      delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'EMAIL_CUA_BAN');
-- 2. Editing accounts in Studio → Thống kê: another admin's email and password can't be changed there (your own
--    can), passwords need at least 8 characters, and a new email or password signs that account out on every
--    other device.

-- ---------- Xác minh 2 lớp ----------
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

-- Studio asks this to know the file has been run (and so that 2-step sign-in is enforced).
create or replace function public.security_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'version', 1,
    'mfa_enforced', true,
    'my_factors', (select count(*) from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
  )
$$;
revoke all on function public.security_status() from public, anon;
grant execute on function public.security_status() to authenticated;

-- ---------- Studio → Thống kê: edit an account ----------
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
