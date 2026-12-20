-- Hive Flight Watch (src/hive/Flights.jsx, netlify/lib/hiveFlights*.mjs): watches
-- flights on the airlines you choose between places you choose, looks for things
-- worth flying to (an airshow, a game), checks every traveler's Google Calendar,
-- pings the phone, and, once you approve, builds a Wander trip. It never books or
-- buys anything. Every row is its owner's alone (row security, nothing shared);
-- the schema is not exposed to the Data API: Hive's server reaches it as the
-- person (hive_actor taking their claims), the same shape as land.
create schema if not exists flights;
grant usage on schema flights to authenticated, service_role, hive_actor;

-- One thing to watch: where from, where to (or "anything worth a trip"), which airlines.
create table flights.watches (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (length(name) between 1 and 80),
  from_airports text[] not null default '{}' check (cardinality(from_airports) <= 6),
  to_airports   text[] not null default '{}' check (cardinality(to_airports) <= 12),
  airlines    text[] not null default '{}' check (cardinality(airlines) <= 12),   -- IATA codes: AA, WN, DL ...
  who         text[] not null default '{}' check (cardinality(who) <= 8),        -- first names who would fly; empty = just you
  interests   text not null default '' check (length(interests) <= 300),         -- "airshows, rodeos, football games"; empty = no event search
  max_price   integer check (max_price is null or max_price between 1 and 100000),
  min_nights  smallint not null default 1 check (min_nights between 0 and 30),
  max_nights  smallint not null default 4 check (max_nights between 0 and 60),
  days_ahead  smallint not null default 60 check (days_ahead between 3 and 330),
  watch       boolean not null default true,      -- look every morning
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index flights_watches_user on flights.watches (user_id, archived, created_at);

-- A chance Hive found: a fare on a watched route, or an event worth flying to.
-- Times are the local wall-clock where each leg departs; 'planned' legs are the
-- times Hive suggests (the real flight is picked on the airline or Google Flights).
create table flights.sightings (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  watch_id    uuid references flights.watches (id) on delete set null,
  kind        text not null default 'fare' check (kind in ('fare', 'event')),
  dedupe      text not null check (length(dedupe) <= 200),
  title       text not null check (length(title) between 1 and 200),
  place       text not null default '' check (length(place) <= 120),
  origin      text not null default '' check (length(origin) <= 8),
  dest        text not null default '' check (length(dest) <= 8),
  depart_at   text not null check (depart_at ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'),
  return_at   text not null check (return_at ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'),
  legs        jsonb not null default '[]'::jsonb check (jsonb_typeof(legs) = 'array' and jsonb_array_length(legs) <= 8),
  price       numeric(8, 0) check (price is null or price >= 0),
  airline     text not null default '' check (length(airline) <= 60),
  link        text not null default '' check (length(link) <= 800),
  event       jsonb check (event is null or jsonb_typeof(event) = 'object'),   -- { name, url, starts, ends, why }
  who         text[] not null default '{}',
  fit         jsonb not null default '{}'::jsonb check (jsonb_typeof(fit) = 'object'), -- { status: free|busy|unknown, conflicts, note }
  status      text not null default 'new' check (status in ('new', 'saved', 'dismissed', 'approved')),
  wander_trip_id text check (wander_trip_id is null or length(wander_trip_id) <= 80),
  notified_at timestamptz,
  found_at    timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index flights_sightings_user on flights.sightings (user_id, status, depart_at);
create unique index flights_sightings_dedupe on flights.sightings (user_id, dedupe);

-- Each morning look. Counts only.
create table flights.scans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  status      text not null default 'running' check (status in ('running', 'done', 'failed')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  result      jsonb,
  error       text check (length(error) <= 500)
);
create index flights_scans_user on flights.scans (user_id, started_at desc);

do $$
declare t text;
begin
  foreach t in array array['watches', 'sightings', 'scans'] loop
    execute format('alter table flights.%I enable row level security', t);
    execute format($p$create policy "mine" on flights.%I for all to authenticated
      using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
      with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)$p$, t);
  end loop;
end $$;
grant select, insert, update, delete on flights.watches, flights.sightings, flights.scans to authenticated;
grant all on flights.watches, flights.sightings, flights.scans to service_role;

-- Who is due a morning look: people with a watch on whose last look is over 20 hours old.
create or replace function flights.due_people()
returns setof uuid
language sql
security definer
set search_path = ''
as $$
  select distinct w.user_id
  from flights.watches w
  where w.watch and not w.archived
    and coalesce((select max(c.started_at) from flights.scans c where c.user_id = w.user_id), '-infinity') < now() - interval '20 hours'
$$;
revoke all on function flights.due_people() from public, anon, authenticated;
grant execute on function flights.due_people() to hive_actor;

-- Searches used this month, so the paid-source budget can be kept (counts only).
create table flights.usage (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  month   text not null check (month ~ '^\d{4}-\d{2}$'),
  searches integer not null default 0 check (searches >= 0),
  primary key (user_id, month)
);
alter table flights.usage enable row level security;
create policy "mine" on flights.usage for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update on flights.usage to authenticated;
grant all on flights.usage to service_role;
