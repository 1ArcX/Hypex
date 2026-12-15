-- Beslissingen-log bij prijsalerts (B1, dec 2026)
-- Vereist add_trading_live.sql (trading_alerts, trading_alert_events, trading_prices) en add_trading.sql (trades).
--
-- Vuurt een prijsalert, dan maakt een trigger een rij in decisions. De melding opent /beslissing/<alert_event_id>,
-- daar legt Fachri in twee tikken vast: Neem/Pass (meteen opgeslagen met choice_at en vergrendeld) en daarna
-- zekerheid 1–5 (eigen tijdstempel confidence_at; leeg als hij die stap overslaat). Schrijven alleen via de
-- functies hieronder, elk veld één keer (geen update/delete-policy voor de app).
-- Geen keuze binnen 60 minuten → pg_cron zet choice = 'no_answer'.
-- Dit legt alleen beslissingen vast; het plaatst of wijzigt nooit trades.

-- ── Zonegegevens op alerts (getekende zone of lijn) ─────────────────────────
alter table public.trading_alerts add column if not exists zone_dir text check (zone_dir in ('long', 'short'));
alter table public.trading_alerts add column if not exists zone_tf text check (zone_tf in ('M15', 'H1', 'H4', 'D1', 'W1'));
alter table public.trading_alerts add column if not exists zone_upper double precision;
alter table public.trading_alerts add column if not exists zone_lower double precision;

-- ── Tabel ───────────────────────────────────────────────────────────────────
create table if not exists public.decisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  alert_event_id bigint not null unique,                 -- trading_alert_events.id (geen FK: de log blijft als meldingen worden opgeruimd)
  alert_id uuid,
  drawing_id uuid,                                       -- voor "zelfde idee" (zelfde tekening binnen 24 uur)
  instrument text not null,
  zone_tf text,
  zone_upper double precision,
  zone_lower double precision,
  direction text check (direction in ('long', 'short')),
  fired_at timestamptz not null,
  choice text check (choice in ('take', 'pass', 'no_answer')),   -- null = nog open
  choice_at timestamptz,                                 -- eerste tik (Neem/Pass), UTC
  response_delay_s integer,                              -- choice_at − fired_at in seconden
  confidence smallint check (confidence between 1 and 5),
  confidence_at timestamptz,                             -- tweede tik, UTC; leeg als overgeslagen
  price_at_answer jsonb,                                 -- {bid, ask, t} of {last, t}
  duplicate_of bigint,                                   -- alert_event_id van de eerste melding van dit idee
  late boolean not null default false,
  note text,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  constraint choice_complete check (
    (choice is null and choice_at is null and response_delay_s is null)
    or (choice = 'no_answer' and choice_at is null and response_delay_s is null)
    or (choice in ('take', 'pass') and choice_at is not null and response_delay_s is not null)),
  constraint confidence_complete check (
    (confidence is null and confidence_at is null)
    or (confidence is not null and confidence_at is not null and choice in ('take', 'pass')))
);
create index if not exists decisions_user_fired_idx on public.decisions(user_id, fired_at desc);
create index if not exists decisions_open_idx on public.decisions(fired_at) where choice_at is null and duplicate_of is null;

alter table public.decisions enable row level security;
drop policy if exists "own read" on public.decisions;
create policy "own read" on public.decisions for select to authenticated using (user_id = auth.uid() and public.spts_is_admin(auth.uid()));
-- Bewust geen insert/update/delete-policy: schrijven alleen via de functies hieronder.

-- ── "Te laat": trade op hetzelfde instrument geopend vóór de keuze (choice_at), binnen 2 uur na de alert ──
create or replace function public.decision_is_late(d public.decisions) returns boolean
language sql stable security definer set search_path = public as $$
  select d.choice_at is not null and exists (
    select 1 from trades t
    where t.user_id = d.user_id
      and upper(replace(t.instrument, '/', '')) = upper(d.instrument)
      and t.entry_time ~ '^\d{1,2}:\d{2}'
      and ((t.date + substring(t.entry_time from '^\d{1,2}:\d{2}')::time) at time zone 'Europe/Amsterdam') < d.choice_at
      and ((t.date + substring(t.entry_time from '^\d{1,2}:\d{2}')::time) at time zone 'Europe/Amsterdam') >= d.fired_at
      and ((t.date + substring(t.entry_time from '^\d{1,2}:\d{2}')::time) at time zone 'Europe/Amsterdam') <= d.fired_at + interval '2 hours')
$$;
revoke all on function public.decision_is_late(public.decisions) from public, anon, authenticated;

-- ── Alert gevuurd → beslissing aanmaken ─────────────────────────────────────
create or replace function public.decisions_on_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  al trading_alerts;
  fired timestamptz;
  idea uuid;
  first_ev bigint;
begin
  if new.kind <> 'price' or new.alert_id is null then return new; end if;
  select * into al from trading_alerts where id = new.alert_id;
  if not found then return new; end if;
  fired := coalesce(al.fired_at, new.created_at);
  idea := coalesce(al.drawing_id, al.id);
  -- Zelfde idee: dezelfde tekening vuurde binnen 24 uur al eerder (ook over middernacht) → koppelen aan die eerste melding
  select d.alert_event_id into first_ev from decisions d
  where d.user_id = new.user_id and coalesce(d.drawing_id, d.alert_id) = idea and d.duplicate_of is null and not d.is_test
    and d.fired_at > fired - interval '24 hours' and d.fired_at <= fired
  order by d.fired_at limit 1;
  insert into decisions (user_id, alert_event_id, alert_id, drawing_id, instrument, zone_tf, zone_upper, zone_lower, direction, fired_at, duplicate_of)
  values (new.user_id, new.id, al.id, al.drawing_id, al.symbol, al.zone_tf, al.zone_upper, al.zone_lower, al.zone_dir, fired, first_ev)
  on conflict (alert_event_id) do nothing;
  return new;
end $$;
revoke all on function public.decisions_on_event() from public, anon, authenticated;

-- Naam begint met "a": draait vóór trading_events_push (zelfde transactie; pg_net verstuurt pas na de commit)
drop trigger if exists a_decisions_on_event on public.trading_alert_events;
create trigger a_decisions_on_event after insert on public.trading_alert_events
  for each row execute function public.decisions_on_event();

-- ── Stap 1: Neem/Pass, meteen opgeslagen en vergrendeld (alleen binnen 60 min na de alert) ──
create or replace function public.trading_decide_choice(p_event bigint, p_choice text) returns public.decisions
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  d decisions;
  px jsonb;
begin
  if not public.spts_is_admin(uid) then raise exception 'Alleen voor het admin-account' using errcode = '42501'; end if;
  if p_choice is null or p_choice not in ('take', 'pass') then raise exception 'Ongeldige keuze' using errcode = '22023'; end if;
  select * into d from decisions where alert_event_id = p_event and user_id = uid;
  if not found then raise exception 'Beslissing niet gevonden' using errcode = 'P0002'; end if;
  if d.choice is not null or d.duplicate_of is not null then return d; end if; -- al vastgelegd: niets veranderen
  -- Deadline op de server: later dan 60 minuten na de alert = geweigerd en meteen als no_answer vastgelegd
  if now() > d.fired_at + interval '60 minutes' then
    update decisions set choice = 'no_answer' where id = d.id and choice is null returning * into d;
    if not found then select * into d from decisions where alert_event_id = p_event and user_id = uid; end if;
    return d;
  end if;
  select case
           when p.data -> d.instrument ->> 'b' is not null and p.data -> d.instrument ->> 'a' is not null
             then jsonb_build_object('bid', (p.data -> d.instrument ->> 'b')::double precision, 'ask', (p.data -> d.instrument ->> 'a')::double precision, 't', p.data -> d.instrument -> 't')
           when p.data -> d.instrument ->> 'b' is not null
             then jsonb_build_object('last', (p.data -> d.instrument ->> 'b')::double precision, 't', p.data -> d.instrument -> 't')
         end
    into px from trading_prices p where p.user_id = uid;
  update decisions set choice = p_choice, choice_at = now(), price_at_answer = px,
    response_delay_s = greatest(0, round(extract(epoch from now() - fired_at)))::int
  where id = d.id and choice is null
  returning * into d;
  if not found then select * into d from decisions where alert_event_id = p_event and user_id = uid; return d; end if;
  update decisions set late = public.decision_is_late(d) where id = d.id returning * into d;
  return d;
end $$;
revoke all on function public.trading_decide_choice(bigint, text) from public, anon;
grant execute on function public.trading_decide_choice(bigint, text) to authenticated;

-- ── Stap 2: zekerheid 1–5 (eigen tijdstempel, één keer) ─────────────────────
create or replace function public.trading_decide_confidence(p_event bigint, p_confidence int) returns public.decisions
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); d decisions;
begin
  if not public.spts_is_admin(uid) then raise exception 'Alleen voor het admin-account' using errcode = '42501'; end if;
  if p_confidence is null or p_confidence not between 1 and 5 then raise exception 'Ongeldige zekerheid' using errcode = '22023'; end if;
  update decisions set confidence = p_confidence, confidence_at = now()
  where alert_event_id = p_event and user_id = uid and choice in ('take', 'pass') and confidence is null
  returning * into d;
  if not found then select * into d from decisions where alert_event_id = p_event and user_id = uid; end if;
  return d;
end $$;
revoke all on function public.trading_decide_confidence(bigint, int) from public, anon;
grant execute on function public.trading_decide_confidence(bigint, int) to authenticated;

-- Notitie achteraf (los van het antwoord, één keer)
create or replace function public.trading_decision_note(p_event bigint, p_note text) returns public.decisions
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); d decisions;
begin
  if not public.spts_is_admin(uid) then raise exception 'Alleen voor het admin-account' using errcode = '42501'; end if;
  update decisions set note = left(nullif(btrim(p_note), ''), 2000)
  where alert_event_id = p_event and user_id = uid and note is null and choice is not null
  returning * into d;
  if not found then select * into d from decisions where alert_event_id = p_event and user_id = uid; end if;
  return d;
end $$;
revoke all on function public.trading_decision_note(bigint, text) from public, anon;
grant execute on function public.trading_decision_note(bigint, text) to authenticated;

-- Testbeslissing: een nep-prijsalert met melding, gemarkeerd als test (telt niet mee)
create or replace function public.trading_decision_test(p_symbol text default 'EURUSD') returns bigint
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); ev bigint; px double precision;
begin
  if not public.spts_is_admin(uid) then raise exception 'Alleen voor het admin-account' using errcode = '42501'; end if;
  select (data -> p_symbol ->> 'b')::double precision into px from trading_prices where user_id = uid;
  insert into trading_alert_events (user_id, kind, title, body)
  values (uid, 'price', '🧪 Test-alert ' || p_symbol, 'Test van de beslissingen-log' || coalesce(' · ' || public.trading_fmt(px), ''))
  returning id into ev;
  insert into decisions (user_id, alert_event_id, instrument, zone_tf, zone_upper, zone_lower, direction, fired_at, is_test)
  values (uid, ev, p_symbol, 'H1', px, px, 'long', now(), true);
  return ev;
end $$;
revoke all on function public.trading_decision_test(text) from public, anon;
grant execute on function public.trading_decision_test(text) to authenticated;

-- ── Trade in de journal opgeslagen → "te laat" opnieuw bepalen ──────────────
create or replace function public.decisions_on_trade() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select distinct user_id, instrument from (
    select new.user_id, upper(replace(new.instrument, '/', '')) as instrument where tg_op <> 'DELETE'
    union select old.user_id, upper(replace(old.instrument, '/', '')) where tg_op <> 'INSERT') x
  loop
    update decisions d set late = public.decision_is_late(d)
    where d.user_id = r.user_id and upper(d.instrument) = r.instrument and d.choice_at is not null
      and d.late is distinct from public.decision_is_late(d);
  end loop;
  return null;
end $$;
revoke all on function public.decisions_on_trade() from public, anon, authenticated;

drop trigger if exists decisions_on_trade on public.trades;
create trigger decisions_on_trade after insert or update of date, entry_time, instrument or delete on public.trades
  for each row execute function public.decisions_on_trade();

-- ── Geen keuze (choice_at leeg) → no_answer ───────────────────────────────────────────────
-- Test: select public.trading_decisions_expire(interval '1 minute');
create or replace function public.trading_decisions_expire(p_after interval default interval '60 minutes') returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update decisions set choice = 'no_answer'
  where choice_at is null and choice is null and duplicate_of is null and fired_at < now() - p_after;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.trading_decisions_expire(interval) from public, anon, authenticated;

-- Alleen SQL, geen Netlify-aanroep (telt niet mee voor de Netlify-limiet)
select cron.unschedule(jobname) from cron.job where jobname = 'trading-decisions';
select cron.schedule('trading-decisions', '* * * * *', $$ select public.trading_decisions_expire(); $$);

-- Realtime: overzicht ververst bij een nieuwe beslissing
do $$ begin
  begin alter publication supabase_realtime add table public.decisions; exception when duplicate_object then null; end;
end $$;
