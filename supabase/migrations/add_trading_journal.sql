-- Hypex Trading: extra journal-velden + import van de challenge-geschiedenis (Funding Pips 5K 2-Step, fase 1, nov 2026).
-- Veilig om opnieuw te draaien: kolommen "if not exists", import per import_ref maar één keer.
-- De balans van het account verandert NIET: $5.094,75 bevat deze trades al.

alter table public.trades add column if not exists close_date date;          -- leeg = zelfde dag als date
alter table public.trades add column if not exists close_time text;          -- HH:MM NL-tijd
alter table public.trades add column if not exists "exit" numeric;           -- uitstapprijs
alter table public.trades add column if not exists planned boolean;          -- vooraf gepland (outlook/level genoteerd)
alter table public.trades add column if not exists tags text[];              -- bv. unplanned, monday, cpi, plan
alter table public.trades add column if not exists close_back boolean;       -- close back in de range na de sweep
alter table public.trades add column if not exists displacement boolean;
alter table public.trades add column if not exists r_approx boolean;         -- R is een schatting
alter table public.trades add column if not exists positions int;            -- sessie met meerdere posities (bv. 9 scalps)
alter table public.trades add column if not exists import_ref text;
create unique index if not exists trades_import_ref_idx on public.trades(user_id, import_ref) where import_ref is not null;

with u as (
  select u.id as user_id, (select a.id from public.trading_accounts a where a.user_id = u.id and a.active order by a.created_at limit 1) as account_id
  from auth.users u where u.email = 'zhafirfachri@gmail.com'
)
insert into public.trades (user_id, account_id, import_ref, date, instrument, direction, entry_time, close_time, "window", timeframe, monday,
  "trigger", mss, entry, stop, target, "exit", stop_pips, rr, risk_pct, lots, positions,
  result_r, r_approx, pnl, commission, exit_reason, management, planned, rules_followed, rules_broken, tags, feeling, lesson, status, after_note, created_at)
select u.user_id, u.account_id, v.* from u, (values
  ('C1', date '2026-11-04', 'EURUSD', null, '11:37', '12:45', 'london', 'onder M15', false,
   null, null, null::numeric, null::numeric, null::numeric, null::numeric, null::numeric, null::numeric, null::numeric, null::numeric, 9,
   null::numeric, false, -131.00, null::numeric, 'handmatig', '9 trades van 0,5–2 lots, geen stops gezet (tijden ongeveer, MT5-server = NL+1)', false, false,
   array['ongepland', 'onder M15', 'geen stop', 'revenge', 'buiten venster', 'meer dan 1 trade per dag'], array['unplanned', 'sessie'], 'na een verlies (revenge)',
   'Ongeplande revenge-scalps onder M15 zonder stops: precies wat je regels verbieden.', 'closed', null, timestamptz '2026-11-04 12:45+01'),
  ('C2', date '2026-11-09', 'EURUSD', 'long', null, '14:54', 'us', null, true,
   null, null, 1.11876, 1.1183, 1.11996, 1.11996, 4.6, 2.61, null, 0.50, null,
   2.4, true, 57.50, null, 'target', 'TP geraakt (sluittijd ongeveer)', true, false,
   array['maandag intraday (cursusregel: niet doen)', 'stop onder 10 pips'], array['monday'], null,
   'Regels deels gevolgd: maandag intraday en een stop van ~4,7 pips.', 'closed', null, timestamptz '2026-11-09 14:54+01'),
  ('C3a', date '2026-11-10', 'EURUSD', 'short', null, '17:23', 'us', null, false,
   'na 14:30 US CPI', null, 1.11700, 1.11750, null, 1.11500, 5, null, null, 0.25, null,
   1.8, true, 48.75, null, 'handmatig', 'Stop verplaatst naar 1.11620 (boven FVG / H1-high); handmatig gesloten op DXY-draw 102.318 (sluittijd ongeveer)', true, true,
   null, array['cpi'], null, 'CPI-dag: gewacht tot na het nieuws, exit op de DXY-draw.', 'closed', null, timestamptz '2026-11-10 17:23+01'),
  ('C3b', date '2026-11-10', 'EURUSD', 'short', null, '19:30', 'us', null, false,
   'na 14:30 US CPI', null, 1.11690, 1.11750, 1.11300, 1.11585, 6, 6.5, null, 0.25, null,
   0.8, true, 25.00, null, 'stop (getraild, in winst)', 'Runner: TP 1.11300 niet gehaald, stop getraild naar account-break-even (sluittijd ongeveer)', true, true,
   null, array['cpi', 'runner'], null, null, 'closed', null, timestamptz '2026-11-10 19:30+01'),
  ('C4', date '2026-11-11', 'EURUSD', 'short', null, '14:54', 'us', null, false,
   'DXY-alert 102,6 geraakt', null, 1.11188, 1.11262, 1.11057, 1.11057, 7.4, 1.77, 1, 0.75, null,
   1.7, true, 98.25, 3.75, 'target', 'Instap ~14:15–14:30, TP ~14:54 (tijden ongeveer); lots op 1% berekend', true, true,
   null, null, null, 'Exit op de dichtstbijzijnde EURUSD-draw; DXY had zijn draw nog niet bereikt.', 'closed', null, timestamptz '2026-11-11 14:54+01'),
  ('S1', date '2026-11-12', 'GBPUSD', 'short', null, null, null, null, false,
   null, false, 1.32213, 1.32263, null, null, 5, null, null, null, null,
   null, false, null, null, null, null, true, true,
   null, null, null, 'Goed overgeslagen: geen bevestiging (geen MSS).', 'skipped', 'Prijs liep op naar ~1.3238: je was gestopt.', timestamptz '2026-11-12 16:00+01'),
  ('P1', date '2026-11-16', 'EURUSD', 'short', null, null, null, null, true,
   'Sell Stop', null, 1.09902, 1.10212, 1.09273, null, 31, 2.03, 1, 0.16, null,
   null, false, null, null, null, 'Plan van 15/16 nov: Sell Stop, RR 2,03, 0,16 lot op 1%', true, null,
   null, array['plan'], null, 'EURGBP daalde → euro zwakker → EURUSD gekozen boven GBPUSD.', 'skipped', 'Niet genomen; geen trades in de week van 16 nov.', timestamptz '2026-11-16 09:00+01')
) as v(import_ref, date, instrument, direction, entry_time, close_time, "window", timeframe, monday,
  "trigger", mss, entry, stop, target, "exit", stop_pips, rr, risk_pct, lots, positions,
  result_r, r_approx, pnl, commission, exit_reason, management, planned, rules_followed, rules_broken, tags, feeling, lesson, status, after_note, created_at)
where u.account_id is not null
on conflict (user_id, import_ref) where import_ref is not null do nothing;
