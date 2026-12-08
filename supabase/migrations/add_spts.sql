-- SPTS 2024 Live Dashboard & Smart Planner (alleen admin in de app).
-- Het Roblox-script (SPTS_Hub.lua) stuurt elke 3–5 s per account een heartbeat naar de Supabase-RPC
--   POST https://<project>.supabase.co/rest/v1/rpc/spts_heartbeat
--   headers: apikey: <anon key>, Content-Type: application/json, x-spts-key: <eigen sleutel uit Dash>
-- Bewust geen Netlify-functie: elke aanroep telt daar mee (125K/maand), 4 accounts × elke 4 s = ~2,6M/maand.
-- Zie docs/spts-telemetry.md voor het volledige JSON-schema.

-- Alleen het admin-account (zhafirfachri@gmail.com) mag SPTS gebruiken: sleutel maken, data sturen en lezen.
create or replace function public.spts_is_admin(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from auth.users where id = uid and lower(email) = 'zhafirfachri@gmail.com')
$$;
revoke all on function public.spts_is_admin(uuid) from public, anon;
grant execute on function public.spts_is_admin(uuid) to authenticated;

-- 1) Sleutel per Dash-gebruiker (aan te maken/vernieuwen in Dash → SPTS → Koppeling)
create table if not exists public.spts_keys (
  user_id uuid primary key references auth.users(id) on delete cascade,
  api_key text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

-- 2) Laatste live status per Roblox-account (klein: wordt elke paar seconden overschreven en realtime gepusht)
create table if not exists public.spts_accounts (
  owner uuid not null references auth.users(id) on delete cascade,
  roblox_user_id bigint not null,
  username text,
  display_name text,
  is_main boolean,
  job_id text,
  place_id bigint,
  server_players int,
  max_players int,
  live jsonb not null default '{}'::jsonb,
  last_seen timestamptz not null default now(),
  first_seen timestamptz not null default now(),
  primary key (owner, roblox_user_id)
);

-- 3) Zware, traag veranderende data (quests, eventuele progressie-override): alleen bij wijziging bijgewerkt
create table if not exists public.spts_details (
  owner uuid not null references auth.users(id) on delete cascade,
  roblox_user_id bigint not null,
  detail jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (owner, roblox_user_id)
);

-- 4) Persistente kalibratie per account per stat (FS/BT/PP/MS/JF)
create table if not exists public.spts_calibration (
  owner uuid not null references auth.users(id) on delete cascade,
  roblox_user_id bigint not null,
  stat text not null check (stat in ('FS', 'BT', 'PP', 'MS', 'JF')),
  base_rate double precision not null,       -- liveGainPerSec / spotGive (incl. multiplier op dat moment)
  stat_multi double precision,               -- statMultiplier op het moment van kalibreren
  gain_per_sec double precision,             -- gemeten gain/sec
  spot_give double precision,                -- Give van de plek waar gemeten is
  spot text,                                 -- label, bv. "Chains II • Zone #2 (Death)"
  window_sec numeric,
  ticks int,
  updated_at timestamptz not null default now(),
  primary key (owner, roblox_user_id, stat)
);

do $$
declare t text;
begin
  foreach t in array array['spts_accounts', 'spts_details', 'spts_calibration'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows read" on public.%I', t);
    execute format('create policy "own rows read" on public.%I for select to authenticated using (owner = auth.uid() and public.spts_is_admin(auth.uid()))', t);
    execute format('drop policy if exists "own rows delete" on public.%I', t);
    execute format('create policy "own rows delete" on public.%I for delete to authenticated using (owner = auth.uid() and public.spts_is_admin(auth.uid()))', t);
  end loop;
end $$;

alter table public.spts_keys enable row level security;
drop policy if exists "own key" on public.spts_keys;
-- Alleen lezen (admin); aanmaken/vernieuwen gaat via spts_rotate_key()
create policy "own key" on public.spts_keys for select to authenticated using (user_id = auth.uid() and public.spts_is_admin(auth.uid()));

-- Nieuwe sleutel (oude werkt direct niet meer)
create or replace function public.spts_rotate_key() returns text
language plpgsql security definer set search_path = public as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.spts_is_admin(auth.uid()) then raise exception 'SPTS is alleen voor het admin-account' using errcode = '42501'; end if;
  insert into spts_keys (user_id, api_key) values (auth.uid(), k)
  on conflict (user_id) do update set api_key = excluded.api_key, created_at = now(), last_used_at = null;
  return k;
end $$;
revoke all on function public.spts_rotate_key() from public, anon;
grant execute on function public.spts_rotate_key() to authenticated;

-- Heartbeat: één onbenoemde jsonb-parameter → PostgREST geeft de hele body door.
create or replace function public.spts_heartbeat(jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p jsonb := $1;
  k text;
  uid uuid;
  rid bigint;
  st text;
  c jsonb;
  br double precision;
  wrote int := 0;
  rejected int := 0;
  nm double precision;
  prev record;
begin
  k := coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-spts-key', p ->> 'key');
  if k is null or length(k) < 20 then raise exception 'missing x-spts-key' using errcode = '28000'; end if;
  select user_id into uid from spts_keys where api_key = k;
  if uid is null or not public.spts_is_admin(uid) then raise exception 'invalid x-spts-key' using errcode = '28000'; end if;
  if octet_length(p::text) > 65536 then raise exception 'payload too large (max 64 KB)' using errcode = '22023'; end if;

  begin rid := (p ->> 'userId')::bigint; exception when others then rid := null; end;
  if rid is null or rid <= 0 then raise exception 'userId (number) required' using errcode = '22023'; end if;

  insert into spts_accounts as a (owner, roblox_user_id, username, display_name, is_main, job_id, place_id, server_players, max_players, live, last_seen)
  values (uid, rid, p ->> 'username', p ->> 'displayName', (p ->> 'isMain')::boolean, p ->> 'jobId', (p ->> 'placeId')::bigint,
          (p ->> 'serverPlayers')::int, (p ->> 'maxPlayers')::int, coalesce(p -> 'live', '{}'::jsonb), now())
  on conflict (owner, roblox_user_id) do update set
    username = coalesce(excluded.username, a.username),
    display_name = coalesce(excluded.display_name, a.display_name),
    is_main = coalesce(excluded.is_main, a.is_main),
    job_id = excluded.job_id,
    place_id = coalesce(excluded.place_id, a.place_id),
    server_players = excluded.server_players,
    max_players = coalesce(excluded.max_players, a.max_players),
    live = excluded.live,
    last_seen = now();

  if jsonb_typeof(p -> 'detail') = 'object' then
    insert into spts_details as d (owner, roblox_user_id, detail, updated_at)
    values (uid, rid, p -> 'detail', now())
    on conflict (owner, roblox_user_id) do update set detail = excluded.detail, updated_at = now()
      where d.detail is distinct from excluded.detail;
  end if;

  if jsonb_typeof(p -> 'calibration') = 'object' then
    for st, c in select * from jsonb_each(p -> 'calibration') loop
      continue when st not in ('FS', 'BT', 'PP', 'MS', 'JF') or jsonb_typeof(c) <> 'object';
      br := coalesce((c ->> 'baseRate')::double precision,
                     case when (c ->> 'spotGive')::double precision > 0
                          then (c ->> 'liveGainPerSec')::double precision / (c ->> 'spotGive')::double precision end);
      continue when br is null or br <= 0 or br = 'Infinity'::double precision;
      -- Bescherming: passieve ticks/uitschieters niet opslaan. Te weinig ticks, of per multiplier
      -- een factor > 50 lager dan wat er al staat → negeren (een foute meting wis je met Reset in Dash).
      if (c ->> 'ticks') is not null and (c ->> 'ticks')::int < 3 then rejected := rejected + 1; continue; end if;
      nm := nullif((c ->> 'statMulti')::double precision, 0);
      select base_rate, stat_multi into prev from spts_calibration where owner = uid and roblox_user_id = rid and stat = st;
      if found and prev.base_rate > 0
         and br / coalesce(nm, 1) * 50 < prev.base_rate / coalesce(nullif(prev.stat_multi, 0), 1) then
        rejected := rejected + 1; continue;
      end if;
      insert into spts_calibration as cal (owner, roblox_user_id, stat, base_rate, stat_multi, gain_per_sec, spot_give, spot, window_sec, ticks, updated_at)
      values (uid, rid, st, br, (c ->> 'statMulti')::double precision, (c ->> 'liveGainPerSec')::double precision,
              (c ->> 'spotGive')::double precision, c ->> 'spot', (c ->> 'windowSec')::numeric, (c ->> 'ticks')::int, now())
      on conflict (owner, roblox_user_id, stat) do update set
        base_rate = excluded.base_rate, stat_multi = excluded.stat_multi, gain_per_sec = excluded.gain_per_sec,
        spot_give = excluded.spot_give, spot = excluded.spot, window_sec = excluded.window_sec, ticks = excluded.ticks, updated_at = now()
        -- dezelfde meting niet elke 4 s opnieuw schrijven (scheelt realtime-berichten)
        where cal.updated_at < now() - interval '30 seconds' or abs(cal.base_rate - excluded.base_rate) > cal.base_rate * 0.02;
      wrote := wrote + 1;
    end loop;
  end if;

  update spts_keys set last_used_at = now() where user_id = uid and (last_used_at is null or last_used_at < now() - interval '1 minute');
  return jsonb_build_object('ok', true, 'serverTime', now(), 'calibrated', wrote, 'calibrationRejected', rejected);
end $$;
revoke all on function public.spts_heartbeat(jsonb) from public;
grant execute on function public.spts_heartbeat(jsonb) to anon, authenticated;

-- Realtime voor het dashboard (RLS bepaalt wie wat ontvangt)
do $$
declare t text;
begin
  foreach t in array array['spts_accounts', 'spts_details', 'spts_calibration'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
