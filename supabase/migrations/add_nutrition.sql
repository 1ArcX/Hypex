-- Hypex Voeding (fase 4): profiel + doelen, producten, vaste maaltijden, eetlog, gewicht.
-- Veilig om opnieuw te draaien.

create extension if not exists pg_trgm;

create table if not exists public.nutrition_profile (
  user_id uuid primary key references auth.users(id) on delete cascade,
  sex text check (sex in ('m', 'v')),
  birth_year int,
  height_cm numeric,
  weight_kg numeric,
  activity text not null default 'gemiddeld' check (activity in ('laag', 'licht', 'gemiddeld', 'hoog')),
  goal text not null default 'bulk' check (goal in ('bulk', 'lean_bulk', 'houden', 'cut')),
  kcal int, protein_g int, carbs_g int, fat_g int,
  custom boolean not null default false,          -- doelen met de hand aangepast (niet meer automatisch herberekenen)
  remind_on boolean not null default true,
  remind_times text[] not null default array['13:00', '17:30', '21:00'],
  last_reminded jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Producten per 100 g (gedeeld: user_id null, bv. NEVO / Open Food Facts; eigen: user_id gezet)
create table if not exists public.foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  source text not null default 'eigen' check (source in ('nevo', 'off', 'eigen')),
  barcode text,
  name text not null,
  brand text,
  kcal numeric not null default 0, protein numeric not null default 0, carbs numeric not null default 0, fat numeric not null default 0, fiber numeric,
  serving_g numeric, serving_label text,
  created_at timestamptz not null default now()
);
create index if not exists foods_name_trgm on public.foods using gin (name gin_trgm_ops);
create unique index if not exists foods_barcode_idx on public.foods(barcode) where barcode is not null;

create table if not exists public.meal_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  slot text check (slot in ('ontbijt', 'lunch', 'diner', 'snack')),
  items jsonb not null default '[]'::jsonb,   -- [{ name, grams, food_id?, per100: { kcal, protein, carbs, fat } }]
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.food_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  time text,
  slot text check (slot in ('ontbijt', 'lunch', 'diner', 'snack')),
  name text not null,
  template_id uuid references public.meal_templates(id) on delete set null,
  food_id uuid references public.foods(id) on delete set null,
  grams numeric,
  items jsonb,                                -- werkelijke hoeveelheden van deze keer
  kcal numeric not null default 0, protein numeric not null default 0, carbs numeric not null default 0, fat numeric not null default 0,
  estimated boolean not null default false,   -- macro's geschat (door Atlas of zonder product)
  source text not null default 'app' check (source in ('app', 'atlas', 'scan', 'import')),
  created_at timestamptz not null default now()
);
create index if not exists food_logs_user_day_idx on public.food_logs(user_id, day);

create table if not exists public.weight_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  kg numeric not null,
  created_at timestamptz not null default now(),
  unique (user_id, day)
);

do $$
declare t text;
begin
  foreach t in array array['nutrition_profile', 'meal_templates', 'food_logs', 'weight_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;
-- Producten: gedeelde lezen, eigen lezen/schrijven; gedeelde (Open Food Facts) mag elke ingelogde toevoegen
alter table public.foods enable row level security;
drop policy if exists "read foods" on public.foods;
create policy "read foods" on public.foods for select to authenticated using (user_id is null or user_id = auth.uid());
drop policy if exists "own foods" on public.foods;
create policy "own foods" on public.foods for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "add shared off" on public.foods;
create policy "add shared off" on public.foods for insert to authenticated with check (user_id is null and source = 'off');

-- Bestaande maaltijden uit life_logs overzetten (alleen eiwit was bekend)
insert into public.food_logs (user_id, day, name, protein, estimated, source, created_at)
select l.user_id, l.day, l.text, coalesce(l.protein_g, 0), true, 'import', l.created_at
from public.life_logs l
where l.kind = 'meal'
  and not exists (select 1 from public.food_logs f where f.user_id = l.user_id and f.day = l.day and f.name = l.text);

-- Fachri's shake als vaste maaltijd (waarden per 100 g, NEVO-achtig)
insert into public.meal_templates (user_id, name, slot, items)
select u.id, 'Shake', 'ontbijt', '[
  {"name":"Banaan","grams":100,"per100":{"kcal":89,"protein":1.1,"carbs":20.3,"fat":0.3}},
  {"name":"Pindakaas","grams":50,"per100":{"kcal":620,"protein":25,"carbs":12,"fat":50}},
  {"name":"Volle kwark","grams":100,"per100":{"kcal":117,"protein":8.6,"carbs":3.6,"fat":7.5}},
  {"name":"Volle melk","grams":200,"per100":{"kcal":61,"protein":3.3,"carbs":4.6,"fat":3.4}},
  {"name":"Honing","grams":3,"per100":{"kcal":304,"protein":0.3,"carbs":82,"fat":0}},
  {"name":"Proteïnepoeder (whey)","grams":30,"per100":{"kcal":380,"protein":75,"carbs":8,"fat":6}},
  {"name":"Creatine","grams":5,"per100":{"kcal":0,"protein":0,"carbs":0,"fat":0}},
  {"name":"Havermout","grams":50,"per100":{"kcal":370,"protein":13.5,"carbs":59,"fat":7}}
]'::jsonb
from auth.users u
where u.email = 'zhafirfachri@gmail.com'
  and not exists (select 1 from public.meal_templates m where m.user_id = u.id and lower(m.name) = 'shake');

insert into public.nutrition_profile (user_id)
select id from auth.users where email = 'zhafirfachri@gmail.com'
on conflict (user_id) do nothing;
