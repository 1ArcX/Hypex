-- Hypex Trading (Hypex Motivation, fase 3): account(s), journal, weekly outlooks, Porsche-geldstromen, nieuws-cache.
-- Geen namen of accountnummers: accounts hebben alleen een label.

create table if not exists public.trading_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null,
  kind text not null default 'challenge' check (kind in ('challenge', 'funded', 'eigen')),
  phase text not null default '1',
  start_balance numeric not null,
  balance numeric not null,
  balance_date date,
  phase_started date,
  rules jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.trading_accounts(id) on delete set null,
  date date not null,
  instrument text not null,
  direction text check (direction in ('long', 'short')),
  entry_time text,
  "window" text,
  model text,
  timeframe text,
  monday boolean not null default false,
  bias_week text, bias_day text, "trigger" text,
  sweep boolean, mss boolean, fvg boolean,
  entry numeric, stop numeric, target numeric, stop_pips numeric, rr numeric, risk_pct numeric, lots numeric,
  result_r numeric, pnl numeric, commission numeric, exit_reason text, management text,
  rules_followed boolean, rules_broken text[], feeling text, lesson text, shot_before text, shot_after text,
  status text not null default 'open' check (status in ('open', 'closed', 'skipped')),
  after_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists trades_user_date_idx on public.trades(user_id, date);

create table if not exists public.trading_outlooks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week date not null,
  dxy_close text, primary_draw text, secondary_draw text, pair text,
  scenarios jsonb not null default '[]'::jsonb,
  news_notes text, review text, score numeric,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week)
);

create table if not exists public.money_streams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source text not null check (source in ('trading_payout', 'business', 'beleggen')),
  amount_eur numeric not null,
  date date not null default current_date,
  note text,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['trading_accounts', 'trades', 'trading_outlooks', 'money_streams'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- Gedeelde cache (nieuws van Forex Factory): lezen voor ingelogde gebruikers, schrijven alleen met de service-key
create table if not exists public.app_cache (
  key text primary key,
  data jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.app_cache enable row level security;
drop policy if exists "read signed in" on public.app_cache;
create policy "read signed in" on public.app_cache for select to authenticated using (true);

-- Startaccount: 5K 2-Step challenge, fase 1
insert into public.trading_accounts (user_id, label, kind, phase, start_balance, balance, balance_date, rules)
select u.id, '5K challenge', 'challenge', '1', 5000, 5094.75, '2026-11-19',
  '{"target_pct":8,"phase2_target_pct":5,"daily_loss_pct":5,"max_loss_pct":10,"min_days":3,"inactivity_days":30,"risk_pct":1,"max_trades_day":1,"window":"14:30-17:30"}'::jsonb
from auth.users u
where u.email = 'zhafirfachri@gmail.com'
  and not exists (select 1 from public.trading_accounts a where a.user_id = u.id);

-- Porsche-meter: doel (model + bedrag) in de budgetinstellingen
alter table public.budget_config add column if not exists porsche jsonb;
update public.budget_config set porsche = '{"model":"911 GT3","target":250000}'::jsonb
where porsche is null and user_id = (select id from auth.users where email = 'zhafirfachri@gmail.com');
