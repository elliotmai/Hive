-- Wander -> Google Calendar sync that runs on Hive's server, so a trip's changes
-- (including a trip-mate's) reach the calendar even when Wander is closed.
-- Per person: the switch ("auto"), per-trip choices ("trips": a calendar, or
-- {off: true} for a trip taken off on purpose), and what the server last put
-- where ("synced", with a fingerprint so unchanged trips are skipped).

create table wander.calendar_sync (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  settings   jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table wander.calendar_sync enable row level security;

create policy calendar_sync_read on wander.calendar_sync for select to authenticated
  using (user_id = auth.uid());
create policy calendar_sync_insert on wander.calendar_sync for insert to authenticated
  with check (user_id = auth.uid());
create policy calendar_sync_update on wander.calendar_sync for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update on wander.calendar_sync to authenticated;

-- The scheduled sync asks who to run for, as Hive's server login (hive_actor,
-- before it takes anyone's claims). Ids only.
create function wander.calendar_sync_people() returns table (user_id uuid)
language sql security definer set search_path = '' as $$
  select s.user_id from wander.calendar_sync s
  where (s.settings -> 'auto') is not null and jsonb_typeof(s.settings -> 'auto') = 'object'
     or exists (select 1 from jsonb_each(coalesce(s.settings -> 'trips', '{}'::jsonb)) t where coalesce((t.value ->> 'off')::boolean, false) = false)
     or exists (select 1 from jsonb_each(coalesce(s.settings -> 'synced', '{}'::jsonb)))
$$;
revoke all on function wander.calendar_sync_people() from public, anon, authenticated;
grant execute on function wander.calendar_sync_people() to hive_actor;
