-- Channel Surfer: the player count and its passwords.
-- Paste all of this into your Supabase project's SQL page and tap Run.
-- It makes two new passwords and shows them once, in the result. Run it again any time for new ones. The count is kept.
-- It also works in a brand new, empty project.
create extension if not exists pgcrypto with schema extensions;

create schema if not exists game_stats;
revoke all on schema game_stats from public, anon, authenticated;

-- one row per browser: a random id made by the game, nothing personal
create table if not exists game_stats.visitors (
  id uuid primary key,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  days int not null default 1,
  visits int not null default 0,
  plays int not null default 0
);
create index if not exists visitors_first_seen_idx on game_stats.visitors (first_seen);

create table if not exists game_stats.settings (
  one boolean primary key default true check (one),
  code_hash text not null,
  salt text not null default encode(extensions.gen_random_bytes(16), 'hex')
);
alter table game_stats.settings add column if not exists transfer_hash text;

-- wrong password tries, caller kept only as a scrambled code
create table if not exists game_stats.wrong_tries (
  caller text not null,
  at timestamptz not null default now()
);
create index if not exists wrong_tries_at_idx on game_stats.wrong_tries (at);

alter table game_stats.visitors enable row level security;
alter table game_stats.settings enable row level security;
alter table game_stats.wrong_tries enable row level security;
revoke all on all tables in schema game_stats from public, anon, authenticated;

create or replace function public.record_event(p_visitor uuid, p_kind text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_visitor is null or p_kind is null or p_kind not in ('visit', 'play') then
    raise exception 'bad_event' using errcode = '22023';
  end if;
  update game_stats.visitors set
    days = days + case when (last_seen at time zone 'utc')::date < (now() at time zone 'utc')::date then 1 else 0 end,
    visits = visits + case when p_kind = 'visit' then 1 else 0 end,
    plays = plays + case when p_kind = 'play' then 1 else 0 end,
    last_seen = now()
  where id = p_visitor;
  if found then return; end if;
  -- cap new ids per day so junk calls can't fill the free database
  if (select count(*) from game_stats.visitors where first_seen > now() - interval '1 day') >= 5000 then
    return;
  end if;
  insert into game_stats.visitors as v (id, visits, plays)
  values (p_visitor, (p_kind = 'visit')::int, (p_kind = 'play')::int)
  on conflict (id) do update set
    visits = v.visits + excluded.visits, plays = v.plays + excluded.plays, last_seen = now();
end $$;

create or replace function public.get_stats(p_code text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  h json := nullif(current_setting('request.headers', true), '')::json;
  s game_stats.settings;
  who text;
  mine int;
  everyone int;
begin
  -- one check at a time, so parallel guesses can't slip past the limit
  perform pg_advisory_xact_lock(7203114);
  select * into s from game_stats.settings;
  who := encode(extensions.digest(s.salt || coalesce(h->>'cf-connecting-ip', 'unknown'), 'sha256'), 'hex');
  delete from game_stats.wrong_tries where at < now() - interval '1 hour';
  select count(*) filter (where caller = who and at > now() - interval '15 minutes'), count(*)
    into mine, everyone from game_stats.wrong_tries;
  if mine >= 5 or everyone >= 100 then
    return json_build_object('error', 'too_many_tries');
  end if;
  if p_code is null or length(p_code) > 20 or extensions.crypt(p_code, s.code_hash) <> s.code_hash then
    insert into game_stats.wrong_tries (caller) values (who);
    return json_build_object('error', 'wrong_code');
  end if;
  return (select json_build_object(
    'visitors', count(*),
    'returning', count(*) filter (where days > 1),
    'players', count(*) filter (where plays > 0),
    'plays', coalesce(sum(plays), 0),
    'visits', coalesce(sum(visits), 0)) from game_stats.visitors);
end $$;

-- the transfer password: opens "Transfer this game" in Settings
create or replace function public.check_transfer(p_code text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  h json := nullif(current_setting('request.headers', true), '')::json;
  s game_stats.settings;
  who text;
  mine int;
  everyone int;
  c text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
begin
  -- one check at a time, so parallel guesses can't slip past the limit
  perform pg_advisory_xact_lock(7203114);
  select * into s from game_stats.settings;
  who := encode(extensions.digest(s.salt || coalesce(h->>'cf-connecting-ip', 'unknown'), 'sha256'), 'hex');
  delete from game_stats.wrong_tries where at < now() - interval '1 hour';
  select count(*) filter (where caller = who and at > now() - interval '15 minutes'), count(*)
    into mine, everyone from game_stats.wrong_tries;
  if mine >= 5 or everyone >= 100 then
    return json_build_object('error', 'too_many_tries');
  end if;
  if s.transfer_hash is null or length(c) <> 12 or extensions.crypt(c, s.transfer_hash) <> s.transfer_hash then
    insert into game_stats.wrong_tries (caller) values (who);
    return json_build_object('error', 'wrong_code');
  end if;
  return json_build_object('ok', true);
end $$;

revoke all on function public.record_event(uuid, text), public.get_stats(text), public.check_transfer(text) from public, anon, authenticated;
grant execute on function public.record_event(uuid, text), public.get_stats(text), public.check_transfer(text) to anon;
notify pgrst, 'reload schema';

-- make the new passwords, and check them the way a player's phone would; what the check counts is undone
do $$
declare
  abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  b bytea := extensions.gen_random_bytes(12);
  pw text := '';
  p bytea := extensions.gen_random_bytes(3);
  pin text;
  who uuid := gen_random_uuid();
  a1 jsonb;
  t1 jsonb;
  t2 jsonb;
  good boolean := false;
begin
  for i in 0..11 loop pw := pw || substr(abc, get_byte(b, i) % 31 + 1, 1); end loop;
  pin := lpad(((get_byte(p, 0) * 65536 + get_byte(p, 1) * 256 + get_byte(p, 2)) % 10000)::text, 4, '0');
  insert into game_stats.settings (code_hash, transfer_hash)
  values (extensions.crypt(pin, extensions.gen_salt('bf')), extensions.crypt(pw, extensions.gen_salt('bf')))
  on conflict (one) do update set code_hash = excluded.code_hash, transfer_hash = excluded.transfer_hash;
  begin
    delete from game_stats.wrong_tries;
    set local role anon;
    t1 := public.check_transfer(pw)::jsonb;
    t2 := public.check_transfer('wrong')::jsonb;
    perform public.record_event(who, 'play');
    a1 := public.get_stats(pin)::jsonb;
    raise exception using errcode = 'P0099';
  exception when sqlstate 'P0099' then null;
  end;
  good := t1 = '{"ok":true}'::jsonb and t2 = '{"error":"wrong_code"}'::jsonb and (a1->>'plays')::int >= 1;
  pw := substr(pw, 1, 4) || '-' || substr(pw, 5, 4) || '-' || substr(pw, 9, 4);
  perform set_config('game.result', case when coalesce(good, false)
    then 'ALL GOOD. Player count password: ' || pin || '   Transfer password: ' || pw
    else concat_ws(' | ', 'PROBLEM', t1::text, t2::text, a1::text) end, false);
end $$;
select current_setting('game.result') as result;
