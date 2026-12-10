-- Beveiliging aanscherpen (Supabase Security Advisor, dec 2026). Opnieuw draaien mag.
-- Draai dit in Supabase → SQL Editor. Onderaan staat een controle-overzicht: dat hoort leeg te zijn.

-- 1) Elke tabel in public zonder RLS dichtzetten voor niet-ingelogden (anon).
--    Tabellen met een user_id-kolom: alleen eigen rijen. Zonder user_id: alleen ingelogden
--    (zo blijft de app werken; strakker maken kan daarna per tabel).
do $$
declare r record;
begin
  for r in
    select c.relname as t,
           exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = c.relname and column_name = 'user_id') as has_user
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  loop
    execute format('alter table public.%I enable row level security', r.t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = r.t) then
      if r.has_user then
        execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', r.t);
      else
        execute format('create policy "signed in" on public.%I for all to authenticated using (true) with check (true)', r.t);
      end if;
    end if;
    raise notice 'RLS aangezet op %', r.t;
  end loop;
end $$;

-- 2) app_cache: andere ingelogde gebruikers mochten alles lezen, ook persoonlijke items
--    (atlas_briefing:<uid>, atlas_situation:<uid>, atlas_quote:<uid>). Nu: gedeelde sleutels + je eigen.
drop policy if exists "read signed in" on public.app_cache;
drop policy if exists "read shared or own" on public.app_cache;
create policy "read shared or own" on public.app_cache for select to authenticated
  using (key not like '%:%' or key like '%:' || auth.uid()::text);

-- 3) Trigger-functie met vaste search_path (lint: function_search_path_mutable)
alter function public.tasks_count_postpone() set search_path = public;

-- 4) pg_trgm uit het public-schema (lint: extension_in_public); indexen blijven werken
create schema if not exists extensions;
do $$ begin
  if exists (select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace
             where e.extname = 'pg_trgm' and n.nspname = 'public') then
    alter extension pg_trgm set schema extensions;
  end if;
end $$;

-- 5) Alle overige functies in public met vaste search_path
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    left join pg_depend d on d.objid = p.oid and d.deptype = 'e'
    where n.nspname = 'public' and d.objid is null
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
  loop
    execute format('alter function %s set search_path = public', f.sig);
    raise notice 'search_path vastgezet: %', f.sig;
  end loop;
end $$;

-- Controle: wat er nog openstaat (hoort leeg te zijn)
select 'tabel zonder RLS' as probleem, c.relname as naam
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
union all
select 'view zonder security_invoker', c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'v'
  and not coalesce(c.reloptions::text like '%security_invoker=true%', false)
union all
select 'extensie in public', e.extname
from pg_extension e join pg_namespace n on n.oid = e.extnamespace
where n.nspname = 'public'
union all
select 'policy voor iedereen (anon)', tablename || ': ' || policyname
from pg_policies where schemaname = 'public' and 'anon' = any(roles);
