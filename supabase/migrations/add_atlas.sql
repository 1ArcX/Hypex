-- Atlas (Hypex Motivation, fase 1): geheugen van de assistent + uitsteltelling op taken.

create table if not exists public.atlas_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('goal', 'fact', 'pattern', 'session')),
  area text,
  text text not null,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists atlas_memory_user_idx on public.atlas_memory(user_id, kind);

alter table public.atlas_memory enable row level security;
drop policy if exists "own rows" on public.atlas_memory;
create policy "own rows" on public.atlas_memory
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Hoe vaak een taak naar later is verschoven (app, slepen, "Naar morgen", connector: één trigger)
alter table public.tasks add column if not exists postpone_count integer not null default 0;

create or replace function public.tasks_count_postpone() returns trigger language plpgsql as $$
begin
  if coalesce(new.completed, false) = false and coalesce(old.completed, false) = false
     and new.recurrence is null and old.date is not null
     and (new.date is null or new.date > old.date) then
    new.postpone_count := coalesce(old.postpone_count, 0) + 1;
  end if;
  return new;
end $$;

drop trigger if exists tasks_count_postpone on public.tasks;
create trigger tasks_count_postpone before update of date on public.tasks
  for each row execute function public.tasks_count_postpone();

-- Doelen uit "Hypex Motivation" (alleen als er nog geen doelen zijn)
insert into public.atlas_memory (user_id, kind, area, text, pinned)
select u.id, 'goal', g.area, g.text, g.pinned
from auth.users u
cross join (values
  ('leven', 'Een Porsche — grootste motivatie. Komt van trading, beleggen en online business, niet van salaris.', true),
  ('leven', 'Naar Amerika: er wonen en er op vakantie gaan.', false),
  ('leven', 'De wereld ontdekken.', false),
  ('geld', 'Rijk worden via trading (vooral), beleggen en misschien dropshipping.', false),
  ('school', 'Zelf een smart bril bouwen met een doorzichtige HUD met widgets (ook Hypex-widgets), als project tijdens Embedded Systems.', false),
  ('sport', 'Een goede fysiek opbouwen: regelmatig trainen.', false)
) as g(area, text, pinned)
where u.email = 'zhafirfachri@gmail.com'
  and not exists (select 1 from public.atlas_memory m where m.user_id = u.id and m.kind = 'goal');
