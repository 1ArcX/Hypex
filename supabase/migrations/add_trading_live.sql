-- Hypex Trading fase 5a: live prijzen + betrouwbare alerts (alleen admin, zoals SPTS).
-- Vereist add_trading.sql, add_spts.sql (spts_is_admin) en add_cron_scheduler.sql (call_netlify, pg_net, pg_cron).
--
-- Werking (geen Netlify in het live-pad):
--   * De prijs-agent op de pc (tools/price-agent, MT5-demo, alleen-lezen) roept elke paar seconden
--     POST /rest/v1/rpc/trading_tick aan met headers apikey: <anon key>, x-trade-key: <sleutel uit Dash>.
--     De RPC slaat prijzen/candles op, zendt ze live uit naar het privékanaal trading-live:<uid> en geeft de actieve alerts terug.
--     De agent controleert de alerts zelf (snelst) en meldt gevuurde alerts in de volgende tick.
--   * Elke melding is een rij in trading_alert_events. Een trigger roept direct de Netlify-functie trading-alerts aan
--     (web-push naar je telefoon), dus alleen als er echt iets te melden is.
--   * pg_cron (elke minuut, alleen SQL): agent offline (werkdag 09:00–18:00), begin handelsvenster, rood nieuws over 15 min,
--     inactiviteit (30-dagenregel). Nieuwscache 1× per dag verversen.
-- Opnieuw draaien mag.

-- ── Tabellen ────────────────────────────────────────────────────────────────
create table if not exists public.trading_agent (
  user_id uuid primary key references auth.users(id) on delete cascade,
  api_key text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  last_seen timestamptz,
  info jsonb not null default '{}'::jsonb,              -- versie, broker-server (geen accountnummer), symbolen
  offline_notified boolean not null default false,
  settings jsonb not null default '{"window": true, "news": true, "inactivity": true, "offline": true}'::jsonb,
  sent jsonb not null default '{}'::jsonb,              -- wat al gemeld is: {"window": dag, "inactivity": dag, "news": [sleutels]}
  created_at timestamptz not null default now()
);

create table if not exists public.trading_prices (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,              -- {"EURUSD": {"b": 1.0842, "a": 1.0843, "o": 1.0830, "t": 1765370000000}, ...}
  updated_at timestamptz not null default now()
);

create table if not exists public.trading_candles (
  user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null,
  tf text not null check (tf in ('M15','M30','H1','H4','D','W','M')),
  t timestamptz not null,                               -- opentijd van de candle (UTC)
  o double precision not null, h double precision not null, l double precision not null, c double precision not null,
  primary key (user_id, symbol, tf, t)
);

create table if not exists public.trading_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  symbol text not null,
  kind text not null check (kind in ('cross', 'close_beyond')),
  level double precision not null,
  direction text check (direction in ('above', 'below')),   -- null bij kruisen = beide kanten
  tf text check (tf in ('M15','M30','H1','H4','D')),
  note text,
  active boolean not null default true,
  drawing_id uuid,
  created_at timestamptz not null default now(),
  fired_at timestamptz,
  fired_price double precision,
  constraint close_needs_tf check (kind <> 'close_beyond' or (tf is not null and direction is not null))
);
create index if not exists trading_alerts_active_idx on public.trading_alerts(user_id) where active;

create table if not exists public.trading_alert_events (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('price', 'window', 'news', 'inactivity', 'offline', 'online', 'test')),
  title text not null,
  body text not null default '',
  alert_id uuid,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists trading_alert_events_unsent_idx on public.trading_alert_events(created_at) where sent_at is null;

create table if not exists public.trading_drawings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  symbol text not null,
  kind text not null,                                   -- hline, hray, trend, channel, rect, position, measure, text
  data jsonb not null default '{}'::jsonb,              -- punten {t, price}, tekst, instellingen
  color text,
  alert_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists trading_drawings_symbol_idx on public.trading_drawings(user_id, symbol);

-- ── RLS: eigen rijen, alleen het admin-account ─────────────────────────────
alter table public.trading_agent enable row level security;
alter table public.trading_prices enable row level security;
alter table public.trading_candles enable row level security;
alter table public.trading_alerts enable row level security;
alter table public.trading_alert_events enable row level security;
alter table public.trading_drawings enable row level security;

drop policy if exists "own read" on public.trading_agent;
drop policy if exists "own update" on public.trading_agent;
create policy "own read" on public.trading_agent for select to authenticated using (user_id = auth.uid() and public.spts_is_admin(auth.uid()));
create policy "own update" on public.trading_agent for update to authenticated
  using (user_id = auth.uid() and public.spts_is_admin(auth.uid())) with check (user_id = auth.uid());

drop policy if exists "own read" on public.trading_prices;
create policy "own read" on public.trading_prices for select to authenticated using (user_id = auth.uid() and public.spts_is_admin(auth.uid()));

drop policy if exists "own read" on public.trading_candles;
create policy "own read" on public.trading_candles for select to authenticated using (user_id = auth.uid() and public.spts_is_admin(auth.uid()));

do $$
declare t text;
begin
  foreach t in array array['trading_alerts', 'trading_drawings'] loop
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = auth.uid() and public.spts_is_admin(auth.uid())) with check (user_id = auth.uid() and public.spts_is_admin(auth.uid()))', t);
  end loop;
end $$;

drop policy if exists "own read" on public.trading_alert_events;
drop policy if exists "own test" on public.trading_alert_events;
drop policy if exists "own delete" on public.trading_alert_events;
create policy "own read" on public.trading_alert_events for select to authenticated using (user_id = auth.uid() and public.spts_is_admin(auth.uid()));
create policy "own test" on public.trading_alert_events for insert to authenticated with check (user_id = auth.uid() and kind = 'test' and public.spts_is_admin(auth.uid()));
create policy "own delete" on public.trading_alert_events for delete to authenticated using (user_id = auth.uid() and public.spts_is_admin(auth.uid()));

-- Realtime: live prijzen op het privékanaal trading-live:<uid>
drop policy if exists "trading live: eigen kanaal" on realtime.messages;
create policy "trading live: eigen kanaal" on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and realtime.topic() = 'trading-live:' || auth.uid()::text);

-- Realtime voor de Alerts-tab (status agent, gevuurde alerts, verstuurde meldingen)
do $$
begin
  begin alter publication supabase_realtime add table public.trading_agent; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.trading_alerts; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.trading_alert_events; exception when duplicate_object then null; end;
end $$;

-- ── Sleutel voor de agent ──────────────────────────────────────────────────
create or replace function public.trading_rotate_key() returns text
language plpgsql security definer set search_path = public as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.spts_is_admin(auth.uid()) then raise exception 'Trading is alleen voor het admin-account' using errcode = '42501'; end if;
  insert into trading_agent (user_id, api_key) values (auth.uid(), k)
  on conflict (user_id) do update set api_key = excluded.api_key;
  return k;
end $$;
revoke all on function public.trading_rotate_key() from public, anon;
grant execute on function public.trading_rotate_key() to authenticated;

-- ── Helpers voor de meldingstekst ──────────────────────────────────────────
-- Handelsvenster uit de accountregels (standaard 14:30-17:30)
create or replace function public.trading_window(uid uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select string_to_array(coalesce((select rules ->> 'window' from trading_accounts where user_id = uid and active order by created_at limit 1), '14:30-17:30'), '-')
$$;
revoke all on function public.trading_window(uuid) from public, anon, authenticated;

-- Eerstvolgende rood nieuws (USD/EUR/GBP) na een tijdstip, bv. "vr 14:30 NFP"
create or replace function public.trading_next_red(after timestamptz) returns text
language sql stable security definer set search_path = public as $$
  with ev as (
    select (e ->> 'date')::timestamptz as at, e ->> 'title' as title
    from app_cache c, jsonb_array_elements(case when jsonb_typeof(c.data) = 'array' then c.data else '[]'::jsonb end) e
    where c.key = 'ff_week' and e ->> 'impact' = 'High' and e ->> 'country' in ('USD', 'EUR', 'GBP')
  ), nxt as (select min(at) as at from ev where at > after)
  select (array['zo','ma','di','wo','do','vr','za'])[extract(dow from (n.at at time zone 'Europe/Amsterdam'))::int + 1]
         || ' ' || to_char(n.at at time zone 'Europe/Amsterdam', 'HH24:MI') || ' '
         || string_agg(case when ev.title ilike 'non-farm employment change%' then 'NFP' else ev.title end, ' + ' order by ev.title)
  from nxt n join ev on ev.at = n.at
  group by n.at
$$;
revoke all on function public.trading_next_red(timestamptz) from public, anon, authenticated;

create or replace function public.trading_fmt(x double precision) returns text
language sql immutable as $$ select rtrim(rtrim(to_char(x, 'FM999999990.00000'), '0'), '.') $$;

-- ── Tick van de agent ──────────────────────────────────────────────────────
-- p: { prices: {SYM: {b,a,o,t}}, candles: [{s, tf, t (epoch s), o, h, l, c}], fired: [{id, price, t}], info: {...}, test: true }
create or replace function public.trading_tick(jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p jsonb := $1;
  k text;
  uid uuid;
  ag record;
  f jsonb;
  al record;
  nl timestamptz;
  win text[];
  hm text;
  red text;
  lbl text;
  wrote int := 0;
  pr record;
begin
  k := coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-trade-key', p ->> 'key');
  if k is null or length(k) < 20 then raise exception 'missing x-trade-key' using errcode = '28000'; end if;
  select * into ag from trading_agent where api_key = k;
  uid := ag.user_id;
  if uid is null or not public.spts_is_admin(uid) then raise exception 'invalid x-trade-key' using errcode = '28000'; end if;

  -- Status: weer online na een offline-melding → laten weten
  update trading_agent set last_seen = now(), offline_notified = false,
    info = case when p ? 'info' then p -> 'info' else info end
  where user_id = uid;
  if ag.offline_notified and coalesce((ag.settings ->> 'offline')::boolean, true) then
    insert into trading_alert_events (user_id, kind, title, body)
    values (uid, 'online', '✅ Prijs-agent weer online', 'Prijsalerts werken weer.');
  end if;

  if coalesce((p ->> 'test')::boolean, false) then
    insert into trading_alert_events (user_id, kind, title, body)
    values (uid, 'test', '🔔 Testmelding van de prijs-agent', 'Alerts komen op deze telefoon binnen.');
  end if;

  -- Prijzen: opslaan + live uitzenden
  if jsonb_typeof(p -> 'prices') = 'object' then
    insert into trading_prices (user_id, data, updated_at) values (uid, p -> 'prices', now())
    on conflict (user_id) do update set data = trading_prices.data || excluded.data, updated_at = now();
    perform realtime.send(jsonb_build_object('prices', p -> 'prices'), 'prices', 'trading-live:' || uid::text, true);
  end if;

  -- Candles (gesloten + de lopende); max 3000 per aanroep
  if jsonb_typeof(p -> 'candles') = 'array' then
    insert into trading_candles (user_id, symbol, tf, t, o, h, l, c)
    select uid, x ->> 's', x ->> 'tf', to_timestamp((x ->> 't')::double precision),
           (x ->> 'o')::double precision, (x ->> 'h')::double precision, (x ->> 'l')::double precision, (x ->> 'c')::double precision
    from (select x from jsonb_array_elements(p -> 'candles') x limit 3000) q
    where x ->> 'tf' in ('M15','M30','H1','H4','D','W','M')
    on conflict (user_id, symbol, tf, t) do update set o = excluded.o, h = excluded.h, l = excluded.l, c = excluded.c;
    get diagnostics wrote = row_count;
    -- Bewaar ~2000 per symbool/timeframe
    for pr in select distinct x ->> 's' as s, x ->> 'tf' as tf from jsonb_array_elements(p -> 'candles') x loop
      delete from trading_candles
      where user_id = uid and symbol = pr.s and tf = pr.tf
        and t < (select t from trading_candles where user_id = uid and symbol = pr.s and tf = pr.tf order by t desc offset 2000 limit 1);
    end loop;
    if (p ->> 'live_candles')::boolean is not false then
      perform realtime.send(jsonb_build_object('candles', p -> 'candles'), 'candles', 'trading-live:' || uid::text, true)
      where jsonb_array_length(p -> 'candles') <= 100;
    end if;
  end if;

  -- Gevuurde alerts: één keer afsluiten en melden
  if jsonb_typeof(p -> 'fired') = 'array' then
    for f in select * from jsonb_array_elements(p -> 'fired') loop
      update trading_alerts set active = false, fired_at = now(), fired_price = (f ->> 'price')::double precision
      where id = (f ->> 'id')::uuid and user_id = uid and active
      returning * into al;
      if found then
        nl := coalesce(to_timestamp((f ->> 't')::double precision), now());
        win := public.trading_window(uid);
        hm := to_char(nl at time zone 'Europe/Amsterdam', 'HH24:MI');
        red := public.trading_next_red(nl);
        lbl := case when al.symbol = 'DXY' then 'DXY' else al.symbol end
          || ' ' || case when al.kind = 'close_beyond' then al.tf || '-close ' || case al.direction when 'above' then 'boven' else 'onder' end
                         else case al.direction when 'above' then 'omhoog door' when 'below' then 'omlaag door' else 'kruist' end end
          || ' ' || public.trading_fmt(al.level);
        insert into trading_alert_events (user_id, kind, title, body, alert_id)
        values (uid, 'price', '🔔 ' || lbl,
          coalesce(public.trading_fmt((f ->> 'price')::double precision), '?') || ' · ' || hm || ' NL'
            || case when extract(isodow from nl at time zone 'Europe/Amsterdam') <= 5 and hm >= win[1] and hm <= win[2] then ' · in venster' else ' · buiten venster' end
            || coalesce(' · volgende rood nieuws: ' || red, '')
            || coalesce(E'\n' || nullif(al.note, ''), '')
            || E'\nCheck het model: sweep → close terug → displacement → MSS → FVG. Geen instap vóór rood nieuws.',
          al.id);
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'ok', true, 'candles', wrote, 'server_time', extract(epoch from now()),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'symbol', symbol, 'kind', kind, 'level', level, 'direction', direction, 'tf', tf,
                                                        'created', extract(epoch from created_at)))
                        from trading_alerts where user_id = uid and active), '[]'::jsonb));
end $$;
revoke all on function public.trading_tick(jsonb) from public;
grant execute on function public.trading_tick(jsonb) to anon, authenticated;

-- ── Melding → meteen web-push (Netlify trading-alerts) ─────────────────────
create or replace function public.trading_events_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.call_netlify('trading-alerts');
  return null;
end $$;
drop trigger if exists trading_events_push on public.trading_alert_events;
create trigger trading_events_push after insert on public.trading_alert_events
  for each statement execute function public.trading_events_push();

-- ── Tijd-, nieuws-, inactiviteits- en offline-check (pg_cron, elke minuut) ─
create or replace function public.trading_check() returns int
language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
  nl timestamp := now() at time zone 'Europe/Amsterdam';
  today text := to_char(now() at time zone 'Europe/Amsterdam', 'YYYY-MM-DD');
  hm text := to_char(now() at time zone 'Europe/Amsterdam', 'HH24:MI');
  wd boolean := extract(isodow from now() at time zone 'Europe/Amsterdam') <= 5;
  win text[];
  red text;
  ev record;
  keys jsonb;
  last_close date;
  days_left int;
  deadline date;
  online boolean;
begin
  for r in select a.* from trading_agent a where public.spts_is_admin(a.user_id) loop
    online := r.last_seen is not null and r.last_seen > now() - interval '2 minutes';

    -- Agent offline (alleen werkdagen 09:00–18:00; één keer tot hij weer tickt)
    if coalesce((r.settings ->> 'offline')::boolean, true) and wd and hm >= '09:00' and hm < '18:00'
       and r.last_seen is not null and not online and not r.offline_notified then
      update trading_agent set offline_notified = true where user_id = r.user_id;
      insert into trading_alert_events (user_id, kind, title, body)
      values (r.user_id, 'offline', '🔌 Prijs-agent offline — alerts werken niet',
        'Laatste prijs om ' || to_char(r.last_seen at time zone 'Europe/Amsterdam', 'HH24:MI')
        || case when r.last_seen < now() - interval '12 hours' then ' (' || to_char(r.last_seen at time zone 'Europe/Amsterdam', 'DD-MM') || ')' else '' end
        || '. Zet je pc aan en start MT5 (demo) + de agent.');
      n := n + 1;
    end if;

    -- Begin handelsvenster (werkdag, eerste kwartier)
    win := public.trading_window(r.user_id);
    if coalesce((r.settings ->> 'window')::boolean, true) and wd and hm >= win[1]
       and hm < to_char(('2000-01-01 ' || win[1])::timestamp + interval '15 minutes', 'HH24:MI')
       and coalesce(r.sent ->> 'window', '') <> today then
      update trading_agent set sent = sent || jsonb_build_object('window', today) where user_id = r.user_id;
      red := public.trading_next_red(now() - interval '1 minute');
      insert into trading_alert_events (user_id, kind, title, body)
      values (r.user_id, 'window', '⏰ Handelsvenster open (' || win[1] || '–' || win[2] || ')',
        case when online then 'Prijs-agent online' else 'Let op: prijs-agent offline, prijsalerts werken niet' end
        || ' · ' || (select count(*) from trading_alerts where user_id = r.user_id and active) || ' actieve alerts'
        || coalesce(E'\nVolgende rood nieuws: ' || red, ''));
      n := n + 1;
    end if;

    -- Rood nieuws over 15 minuten (alle events op hetzelfde moment in één melding)
    if coalesce((r.settings ->> 'news')::boolean, true) then
      keys := coalesce(r.sent -> 'news', '[]'::jsonb);
      for ev in
        select at, string_agg(distinct cur, '/') as curs,
               string_agg(case when title ilike 'non-farm employment change%' then 'NFP' else title end, ' + ' order by title) as titles
        from (
          select (e ->> 'date')::timestamptz as at, e ->> 'country' as cur, e ->> 'title' as title
          from app_cache c, jsonb_array_elements(case when jsonb_typeof(c.data) = 'array' then c.data else '[]'::jsonb end) e
          where c.key = 'ff_week' and e ->> 'impact' = 'High' and e ->> 'country' in ('USD', 'EUR', 'GBP')
        ) x
        where at > now() and at <= now() + interval '15 minutes 30 seconds'
        group by at
      loop
        continue when keys ? (extract(epoch from ev.at)::bigint)::text;
        keys := (case when jsonb_array_length(keys) >= 40 then keys - 0 else keys end) || to_jsonb((extract(epoch from ev.at)::bigint)::text);
        insert into trading_alert_events (user_id, kind, title, body)
        values (r.user_id, 'news', '⚠️ Rood nieuws om ' || to_char(ev.at at time zone 'Europe/Amsterdam', 'HH24:MI') || ': ' || ev.titles,
          ev.curs || ' · over ' || greatest(1, round(extract(epoch from ev.at - now()) / 60))::int || ' min. Geen nieuwe instap vóór het nieuws; erna pas na een M15-close.');
        n := n + 1;
      end loop;
      update trading_agent set sent = sent || jsonb_build_object('news', keys) where user_id = r.user_id and keys is distinct from coalesce(r.sent -> 'news', '[]'::jsonb);
    end if;

    -- Inactiviteit (Funding Pips: elke 30 kalenderdagen een trade volledig sluiten), dagelijks om 09:00 vanaf 10 dagen
    if coalesce((r.settings ->> 'inactivity')::boolean, true) and hm >= '09:00' and hm < '09:15'
       and coalesce(r.sent ->> 'inactivity', '') <> today then
      update trading_agent set sent = sent || jsonb_build_object('inactivity', today) where user_id = r.user_id;
      select max(coalesce(t.close_date, t.date)) into last_close
      from trades t join trading_accounts a on a.id = t.account_id and a.active
      where t.user_id = r.user_id and t.status = 'closed';
      if last_close is not null then
        deadline := last_close + coalesce((select (rules ->> 'inactivity_days')::int from trading_accounts where user_id = r.user_id and active order by created_at limit 1), 30);
        days_left := deadline - today::date;
        if days_left <= 10 then
          insert into trading_alert_events (user_id, kind, title, body)
          values (r.user_id, 'inactivity',
            case when days_left < 0 then '⛔ Inactiviteitsgrens voorbij' else '⏳ Nog ' || days_left || ' dagen tot je inactiviteitsgrens' end,
            'Sluit vóór ' || to_char(deadline, 'DD-MM') || ' één trade volledig af (laatste gesloten trade: ' || to_char(last_close, 'DD-MM') || '). Volgens je plan, forceer geen slechte setup.');
          n := n + 1;
        end if;
      end if;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.trading_check() from public, anon, authenticated;

select cron.unschedule(jobname) from cron.job where jobname = 'trading-check';
select cron.schedule('trading-check', '* * * * *', $$
  select public.trading_check();
  -- Vangnet: meldingen die de trigger niet wist te versturen (bv. Netlify even weg)
  select public.call_netlify('trading-alerts')
  where exists (select 1 from public.trading_alert_events where sent_at is null and created_at < now() - interval '1 minute' and created_at > now() - interval '30 minutes');
  -- Nieuwscache (Forex Factory) 1× per dag verversen, zodat nieuwsmeldingen ook komen als je de app niet opent
  select public.call_netlify('market-news')
  where extract(minute from now()) = 7
    and coalesce((select fetched_at from public.app_cache where key = 'ff_week'), 'epoch'::timestamptz) < now() - interval '12 hours';
$$);

-- ── Seed: Fachri's DXY-levels (half nov 2026) als horizontale lijnen, zonder alerts ──
insert into public.trading_drawings (user_id, symbol, kind, data, color)
select u.id, 'DXY', 'hline', jsonb_build_object('price', lvl, 'seed', true), '#a78bfa'
from auth.users u
cross join unnest(array[104.205, 104.137, 104.079, 103.892, 103.538, 103.360, 103.126, 102.945, 102.606, 102.411, 102.358, 102.318, 102.091, 101.535, 101.427]::double precision[]) lvl
where public.spts_is_admin(u.id)
  and not exists (select 1 from public.trading_drawings d where d.user_id = u.id and d.symbol = 'DXY' and (d.data ->> 'seed')::boolean);
