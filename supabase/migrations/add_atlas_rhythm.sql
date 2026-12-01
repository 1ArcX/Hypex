-- Atlas fase 2 (dagritme): ochtendbriefing/avondafsluiting als pushmelding + sport/eten loggen.

create table if not exists public.atlas_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  briefing_on boolean not null default true,
  briefing_time time not null default '07:30',
  evening_on boolean not null default true,
  evening_time time not null default '21:00',
  last_briefing date,
  last_evening date,
  updated_at timestamptz not null default now()
);
alter table public.atlas_settings enable row level security;
drop policy if exists "own row" on public.atlas_settings;
create policy "own row" on public.atlas_settings
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

insert into public.atlas_settings (user_id)
select id from auth.users where email = 'zhafirfachri@gmail.com'
on conflict (user_id) do nothing;

create table if not exists public.life_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('sport', 'meal')),
  day date not null,
  text text not null,
  minutes integer,
  protein_g integer,
  created_at timestamptz not null default now()
);
create index if not exists life_logs_user_day_idx on public.life_logs(user_id, day);
alter table public.life_logs enable row level security;
drop policy if exists "own rows" on public.life_logs;
create policy "own rows" on public.life_logs
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Elk kwartier; Netlify (atlas-rhythm) alleen aanroepen als een briefing of avondmelding echt aan de beurt is
select cron.unschedule(jobname) from cron.job where jobname = 'atlas-rhythm';
select cron.schedule('atlas-rhythm', '*/15 * * * *', $$
  select public.call_netlify('atlas-rhythm')
  where exists (
    select 1 from public.atlas_settings s
    where (s.briefing_on and s.last_briefing is distinct from (now() at time zone 'Europe/Amsterdam')::date
           and (now() at time zone 'Europe/Amsterdam')::time >= s.briefing_time)
       or (s.evening_on and s.last_evening is distinct from (now() at time zone 'Europe/Amsterdam')::date
           and (now() at time zone 'Europe/Amsterdam')::time >= s.evening_time)
  )
$$);
