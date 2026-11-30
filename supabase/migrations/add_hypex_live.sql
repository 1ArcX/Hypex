-- Hypex Live: privé Realtime-kanaal per gebruiker (`hypex-live:<user_id>`).
-- De connector (service role) zendt uit via de Broadcast REST API; de app luistert alleen naar zijn eigen kanaal.
-- Draai dit één keer in de Supabase SQL-editor.

drop policy if exists "hypex live: eigen kanaal" on realtime.messages;
create policy "hypex live: eigen kanaal"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() = 'hypex-live:' || auth.uid()::text
  );
