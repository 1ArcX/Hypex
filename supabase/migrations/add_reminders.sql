-- Herinneringen via Hypex (Atlas set_reminder): pushmelding op een tijdstip, eventueel bij een taak.
-- pg_cron checkt elke minuut in SQL; Netlify (reminders) wordt alleen aangeroepen als er echt een herinnering af moet.

create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  text text not null,
  at timestamptz not null,
  task_id uuid references public.tasks(id) on delete set null,
  page text,                      -- welke pagina opent bij tikken (dashboard, taken, agenda, recap, focus, geld, notities)
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists reminders_due_idx on public.reminders(at) where sent_at is null;
alter table public.reminders enable row level security;
drop policy if exists "own rows" on public.reminders;
create policy "own rows" on public.reminders
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

select cron.unschedule(jobname) from cron.job where jobname = 'reminders-due';
select cron.schedule('reminders-due', '* * * * *', $$
  select public.call_netlify('reminders')
  where exists (select 1 from public.reminders where sent_at is null and at <= now())
$$);
