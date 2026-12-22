-- Flight Watch: the fares each search found, kept so a chance can list its offers
-- (airline, flight, times, stops, price) and show a price history from real checks.
-- One row per offer; `batch` is one search run, so the latest batch is the current
-- list and each batch's cheapest is one point of history. Kept 120 days. Owner-only
-- row security, the same shape as the other flights tables.
create table flights.offers (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  dedupe    text not null check (length(dedupe) <= 200),     -- the chance this search was for (flights.sightings.dedupe)
  batch     text not null check (length(batch) <= 40),       -- one search run
  seen_at   timestamptz not null default now(),
  price     numeric(8, 0) not null check (price >= 0),
  airline   text not null default '' check (length(airline) <= 60),
  number    text not null default '' check (length(number) <= 20),
  origin    text not null default '' check (length(origin) <= 8),
  dest      text not null default '' check (length(dest) <= 8),
  depart_at text not null default '' check (length(depart_at) <= 20),
  arrive_at text not null default '' check (length(arrive_at) <= 20),
  stops     smallint not null default 0 check (stops between 0 and 8)
);
create index flights_offers_user on flights.offers (user_id, dedupe, seen_at desc);

alter table flights.offers enable row level security;
create policy "mine" on flights.offers for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
grant select, insert, delete on flights.offers to authenticated;
grant all on flights.offers to service_role;
