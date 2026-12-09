-- SPTS: bediening vanuit Dash + pushmeldingen (alleen admin). Mag opnieuw gedraaid worden.
-- Vereist add_spts.sql en add_cron_scheduler.sql (call_netlify).
--
-- Opdrachten: Dash zet een rij in spts_commands; de volgende heartbeat van dat account krijgt hem mee
-- (status pending -> sent) en het script meldt de uitkomst in de heartbeat daarna (acks -> done/failed).
-- Geen Netlify-aanroep nodig.
--
-- Meldingen: de heartbeat herkent "main quest klaar" en "training aan maar stats groeien niet";
-- pg_cron herkent "offline". Ze komen in spts_alerts; alleen als daar iets onverzonden staat roept
-- pg_cron de Netlify-functie spts-alerts aan (web-push).

-- ── Opdrachten ──────────────────────────────────────────────────────────────
create table if not exists public.spts_commands (
  id bigserial primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  roblox_user_id bigint not null,
  cmd text not null,
  args jsonb not null default '{}'::jsonb,
  status text not null default 'pending',   -- pending | sent | done | failed | expired
  result text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  done_at timestamptz
);
create index if not exists spts_commands_pending_idx on public.spts_commands(owner, roblox_user_id) where status = 'pending';
alter table public.spts_commands enable row level security;
drop policy if exists "admin read" on public.spts_commands;
drop policy if exists "admin insert" on public.spts_commands;
drop policy if exists "admin delete" on public.spts_commands;
create policy "admin read" on public.spts_commands for select using (owner = auth.uid() and public.spts_is_admin(auth.uid()));
create policy "admin insert" on public.spts_commands for insert with check (
  owner = auth.uid() and public.spts_is_admin(auth.uid()) and status = 'pending'
  and cmd in ('toggle', 'claim_quests', 'hop', 'rejoin', 'stop_all', 'ping'));
create policy "admin delete" on public.spts_commands for delete using (owner = auth.uid() and public.spts_is_admin(auth.uid()));

-- ── Meldingen ───────────────────────────────────────────────────────────────
create table if not exists public.spts_alerts (
  id bigserial primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  roblox_user_id bigint not null,
  kind text not null,                       -- quest | idle | offline
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists spts_alerts_unsent_idx on public.spts_alerts(created_at) where sent_at is null;
alter table public.spts_alerts enable row level security;
drop policy if exists "admin read" on public.spts_alerts;
drop policy if exists "admin delete" on public.spts_alerts;
create policy "admin read" on public.spts_alerts for select using (owner = auth.uid() and public.spts_is_admin(auth.uid()));
create policy "admin delete" on public.spts_alerts for delete using (owner = auth.uid() and public.spts_is_admin(auth.uid()));

-- Instellingen (per gebruiker) en per account: stil + bijgehouden toestand
alter table public.spts_keys add column if not exists alerts jsonb not null
  default '{"quest": true, "idle": true, "offline": true, "idle_min": 5, "offline_min": 10}'::jsonb;
alter table public.spts_accounts add column if not exists alerts_muted boolean not null default false;
alter table public.spts_accounts add column if not exists alert_state jsonb not null default '{}'::jsonb;

drop policy if exists "admin update alerts" on public.spts_keys;
create policy "admin update alerts" on public.spts_keys for update
  using (user_id = auth.uid() and public.spts_is_admin(auth.uid()))
  with check (user_id = auth.uid() and public.spts_is_admin(auth.uid()));
drop policy if exists "admin update" on public.spts_accounts;
create policy "admin update" on public.spts_accounts for update
  using (owner = auth.uid() and public.spts_is_admin(auth.uid()))
  with check (owner = auth.uid() and public.spts_is_admin(auth.uid()));
-- Vanuit de app alleen alerts / alerts_muted wijzigen (niet de sleutel of de live-data)
revoke update on public.spts_keys from authenticated;
grant update (alerts) on public.spts_keys to authenticated;
revoke update on public.spts_accounts from authenticated;
grant update (alerts_muted) on public.spts_accounts to authenticated;

-- Getal uit JSON: nummer of tekst ("296Qa" valt terug op null)
create or replace function public.spts_num(j jsonb) returns double precision
language plpgsql immutable as $$
begin
  if j is null or jsonb_typeof(j) not in ('number', 'string') then return null; end if;
  return (j #>> '{}')::double precision;
exception when others then return null;
end $$;

-- ── Heartbeat (uitbreiding van add_spts.sql) ────────────────────────────────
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
  -- meldingen
  cfg jsonb;
  acc record;
  s jsonb;
  tot double precision;
  mode text;
  who text;
  mq jsonb;
  mq_no int;
  cmds jsonb;
  a jsonb;
begin
  k := coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-spts-key', p ->> 'key');
  if k is null or length(k) < 20 then raise exception 'missing x-spts-key' using errcode = '28000'; end if;
  select user_id, alerts into uid, cfg from spts_keys where api_key = k;
  if uid is null or not public.spts_is_admin(uid) then raise exception 'invalid x-spts-key' using errcode = '28000'; end if;
  if octet_length(p::text) > 65536 then raise exception 'payload too large (max 64 KB)' using errcode = '22023'; end if;

  begin rid := (p ->> 'userId')::bigint; exception when others then rid := null; end;
  if rid is null or rid <= 0 then raise exception 'userId (number) required' using errcode = '22023'; end if;

  -- Toestand voor meldingen bijwerken (vóór de upsert, zodat het één write blijft)
  select alert_state, alerts_muted, username, display_name into acc from spts_accounts where owner = uid and roblox_user_id = rid;
  s := coalesce(acc.alert_state, '{}'::jsonb) - 'off';            -- weer online
  who := coalesce(p ->> 'displayName', p ->> 'username', acc.display_name, acc.username, rid::text);
  mode := coalesce(p #>> '{live,activity,mode}', 'idle');
  tot := coalesce(spts_num(p #> '{live,stats,FS}'), 0) + coalesce(spts_num(p #> '{live,stats,BT}'), 0)
       + coalesce(spts_num(p #> '{live,stats,PP}'), 0) + coalesce(spts_num(p #> '{live,stats,MS}'), 0)
       + coalesce(spts_num(p #> '{live,stats,JF}'), 0);
  if (s ->> 'tot') is null or tot > (s ->> 'tot')::double precision or mode not in ('train', 'heal-swap', 'meditate', 'quest') then
    s := (s || jsonb_build_object('tot', tot, 'chg', extract(epoch from now()))) - 'idle';
  elsif not coalesce((s ->> 'idle')::boolean, false)
        and extract(epoch from now()) - coalesce((s ->> 'chg')::double precision, extract(epoch from now()))
            > 60 * coalesce((cfg ->> 'idle_min')::numeric, 5) then
    s := s || '{"idle": true}'::jsonb;
    if coalesce((cfg ->> 'idle')::boolean, true) and not coalesce(acc.alerts_muted, false) then
      insert into spts_alerts (owner, roblox_user_id, kind, title, body)
      values (uid, rid, 'idle', who || ' groeit niet',
              'Training staat aan (' || coalesce(p #>> '{live,activity,text}', mode) || ') maar de stats stijgen al '
              || coalesce((cfg ->> 'idle_min'), '5') || ' min niet.');
    end if;
  end if;

  -- Main quest: alle doelen gehaald → één melding per questnummer
  mq := p #> '{detail,mainQuest}';
  if jsonb_typeof(mq -> 'goals') = 'array' and jsonb_array_length(mq -> 'goals') > 0 then
    begin mq_no := (mq ->> 'number')::int; exception when others then mq_no := null; end;
    if mq_no is not null and coalesce((s ->> 'mq')::int, -1) <> mq_no
       and not exists (select 1 from jsonb_array_elements(mq -> 'goals') g
                       where not coalesce((g ->> 'done')::boolean, false)
                         and coalesce(spts_num(g -> 'current'), 0) < coalesce(spts_num(g -> 'target'), 0)) then
      s := s || jsonb_build_object('mq', mq_no);
      if coalesce((cfg ->> 'quest')::boolean, true) and not coalesce(acc.alerts_muted, false) then
        insert into spts_alerts (owner, roblox_user_id, kind, title, body)
        values (uid, rid, 'quest', who || ': Main Quest #' || mq_no || ' klaar',
                'Alle doelen gehaald.' || case when p #>> '{live,activity,mode}' = 'quest' then ' Auto Main Quest levert hem zo in.' else ' Lever hem in bij Sath.' end);
      end if;
    end if;
  end if;

  insert into spts_accounts as acct (owner, roblox_user_id, username, display_name, is_main, job_id, place_id, server_players, max_players, live, last_seen, alert_state)
  values (uid, rid, p ->> 'username', p ->> 'displayName', (p ->> 'isMain')::boolean, p ->> 'jobId', (p ->> 'placeId')::bigint,
          (p ->> 'serverPlayers')::int, (p ->> 'maxPlayers')::int, coalesce(p -> 'live', '{}'::jsonb), now(), s)
  on conflict (owner, roblox_user_id) do update set
    username = coalesce(excluded.username, acct.username),
    display_name = coalesce(excluded.display_name, acct.display_name),
    is_main = coalesce(excluded.is_main, acct.is_main),
    job_id = excluded.job_id,
    place_id = coalesce(excluded.place_id, acct.place_id),
    server_players = excluded.server_players,
    max_players = coalesce(excluded.max_players, acct.max_players),
    live = excluded.live,
    last_seen = now(),
    alert_state = excluded.alert_state;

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
        where cal.updated_at < now() - interval '30 seconds' or abs(cal.base_rate - excluded.base_rate) > cal.base_rate * 0.02;
      wrote := wrote + 1;
    end loop;
  end if;

  -- Uitkomsten van eerder verstuurde opdrachten
  if jsonb_typeof(p -> 'acks') = 'array' then
    for a in select * from jsonb_array_elements(p -> 'acks') loop
      continue when jsonb_typeof(a) <> 'object' or (a ->> 'id') is null;
      update spts_commands set
        status = case when coalesce((a ->> 'ok')::boolean, false) then 'done' else 'failed' end,
        result = left(a ->> 'msg', 300), done_at = now()
      where owner = uid and roblox_user_id = rid and id = (a ->> 'id')::bigint and status in ('pending', 'sent');
    end loop;
  end if;

  -- Nieuwe opdrachten meegeven (ouder dan 5 min = verlopen)
  update spts_commands set status = 'expired', done_at = now()
  where owner = uid and roblox_user_id = rid and status = 'pending' and created_at < now() - interval '5 minutes';
  with sent as (
    update spts_commands set status = 'sent', sent_at = now()
    where id in (select id from spts_commands where owner = uid and roblox_user_id = rid and status = 'pending' order by id limit 10)
    returning id, cmd, args
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'cmd', cmd, 'args', args) order by id), '[]'::jsonb) into cmds from sent;

  update spts_keys set last_used_at = now() where user_id = uid and (last_used_at is null or last_used_at < now() - interval '1 minute');
  return jsonb_build_object('ok', true, 'serverTime', now(), 'calibrated', wrote, 'calibrationRejected', rejected, 'commands', cmds);
end $$;

revoke all on function public.spts_heartbeat(jsonb) from public;
grant execute on function public.spts_heartbeat(jsonb) to anon, authenticated;

-- ── Offline-check (pg_cron, elke minuut) ────────────────────────────────────
-- Alleen accounts die het laatste uur nog online waren; één melding tot het account weer een heartbeat stuurt.
create or replace function public.spts_check_offline() returns int
language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select a.owner, a.roblox_user_id, coalesce(a.display_name, a.username, a.roblox_user_id::text) as who,
           a.last_seen, a.alerts_muted, k.alerts as cfg
    from spts_accounts a join spts_keys k on k.user_id = a.owner
    where a.last_seen < now() - make_interval(mins => coalesce((k.alerts ->> 'offline_min')::int, 10))
      and a.last_seen > now() - interval '1 hour'
      and not coalesce((a.alert_state ->> 'off')::boolean, false)
  loop
    update spts_accounts set alert_state = alert_state || '{"off": true}'::jsonb
    where owner = r.owner and roblox_user_id = r.roblox_user_id;
    if coalesce((r.cfg ->> 'offline')::boolean, true) and not r.alerts_muted then
      insert into spts_alerts (owner, roblox_user_id, kind, title, body)
      values (r.owner, r.roblox_user_id, 'offline', r.who || ' is offline',
              'Geen heartbeat meer sinds ' || to_char(r.last_seen at time zone 'Europe/Amsterdam', 'HH24:MI') || '.');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.spts_check_offline() from public, anon, authenticated;

select cron.unschedule(jobname) from cron.job where jobname = 'spts-alerts';
select cron.schedule('spts-alerts', '* * * * *', $$
  select public.spts_check_offline();
  select public.call_netlify('spts-alerts')
  where exists (select 1 from public.spts_alerts where sent_at is null);
$$);

-- Realtime voor de bedieningskaart en de meldingenlijst
do $$
begin
  begin alter publication supabase_realtime add table public.spts_commands; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.spts_alerts; exception when duplicate_object then null; end;
end $$;
