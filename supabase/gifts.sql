-- Spotifree: "Gửi tặng bài hát" — send a song with a few words to another listener; it shows in their
-- "Có gì mới". Run in Supabase → SQL Editor after features.sql. Safe to run again.
--
-- Only adds things: one table and its functions. Existing data is never deleted or changed.
-- (Gifts by link need none of this: the song and the words travel in the link itself.)

create table if not exists public.song_gifts (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references auth.users on delete cascade,
  recipient uuid not null references auth.users on delete cascade,
  song_id text not null check (char_length(song_id) between 1 and 80),
  message text not null default '' check (char_length(message) <= 200),
  created_at timestamptz not null default now(),
  seen_at timestamptz,
  check (sender <> recipient)
);
create index if not exists song_gifts_recipient on public.song_gifts (recipient, created_at desc);
create index if not exists song_gifts_sender on public.song_gifts (sender, created_at desc);
-- No direct access: only through the functions below.
alter table public.song_gifts enable row level security;

-- Send a song to a listener with a public profile (the ones you can find and follow). At most 30 a day.
create or replace function public.send_gift(to_user uuid, song text, msg text default '')
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Hãy đăng nhập để gửi tặng bài hát';
  end if;
  if to_user = auth.uid() then
    raise exception 'Không thể tự tặng bài hát cho chính mình';
  end if;
  if not public.is_public_profile(to_user) then
    raise exception 'Người này chưa bật hồ sơ công khai nên chưa nhận quà được';
  end if;
  if (select count(*) from public.song_gifts g where g.sender = auth.uid() and g.created_at > now() - interval '1 day') >= 30 then
    raise exception 'Hôm nay bạn đã tặng nhiều bài rồi, mai tặng tiếp nhé';
  end if;
  insert into public.song_gifts (sender, recipient, song_id, message)
  values (auth.uid(), to_user, left(btrim(song), 80), left(btrim(coalesce(msg, '')), 200));
end;
$$;
revoke all on function public.send_gift(uuid, text, text) from public;
grant execute on function public.send_gift(uuid, text, text) to authenticated;

-- Songs given to you in the last 90 days, newest first, with the sender's public name.
create or replace function public.my_gifts()
returns table (id uuid, sender_name text, song_id text, message text, created_at timestamptz, seen boolean)
language sql stable security definer set search_path = public as $$
  select g.id, public.profile_name(g.sender), g.song_id, g.message, g.created_at, g.seen_at is not null
  from public.song_gifts g
  where g.recipient = auth.uid() and g.created_at > now() - interval '90 days'
  order by g.created_at desc
  limit 100
$$;
revoke all on function public.my_gifts() from public;
grant execute on function public.my_gifts() to authenticated;

-- Opened "Có gì mới": your gifts are no longer new.
create or replace function public.mark_gifts_seen()
returns void
language sql security definer set search_path = public as $$
  update public.song_gifts set seen_at = now() where recipient = auth.uid() and seen_at is null
$$;
revoke all on function public.mark_gifts_seen() from public;
grant execute on function public.mark_gifts_seen() to authenticated;
