-- Beveiliging: oude tabellen (van vóór de migraties) hadden geen Row Level Security.
-- Met de publieke anon-key kon iedereen ze lezen/bewerken (Supabase-melding rls_disabled_in_public).
-- Dit zet RLS aan, verwijdert alle bestaande policies op deze tabellen en maakt nette nieuwe.
-- Netlify-functies gebruiken de service-key en worden niet geraakt.

do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('expenses', 'budget_config', 'push_subscriptions', 'pomodoro_sessions', 'profiles', 'subject_links')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

alter table public.expenses enable row level security;
alter table public.budget_config enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.pomodoro_sessions enable row level security;
alter table public.profiles enable row level security;
alter table public.subject_links enable row level security;

-- Alleen je eigen rijen
create policy "own rows" on public.expenses
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.budget_config
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.push_subscriptions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.pomodoro_sessions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Profielen: je eigen profiel; de admin ziet en bewerkt alle profielen (Admin Paneel)
create policy "own profile" on public.profiles
  for all to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "admin profiles" on public.profiles
  for all to authenticated
  using ((auth.jwt() ->> 'email') = 'zhafirfachri@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'zhafirfachri@gmail.com');

-- Vak-links (School, gedeeld tussen gebruikers): alleen ingelogd
create policy "signed in" on public.subject_links
  for all to authenticated using (true) with check (true);
