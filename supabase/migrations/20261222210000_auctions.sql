-- Hive Auction Watch (src/hive/Auctions.jsx, netlify/lib/hiveAuctions.mjs): watch auction sites
-- (Nellis first) for things you describe in plain words. Every row is its owner's alone (row
-- security). Same shape as land and flights: the schema is not exposed to the Data API; Hive's
-- server reaches it as the person (hive_actor taking their claims). What you want is DATA
-- (auctions.watches.want), never code. Nothing here ever bids.
create schema if not exists auctions;
grant usage on schema auctions to authenticated, service_role, hive_actor;

-- Something you want, in your own words ("a small touchscreen to drive an ESP32 project").
create table auctions.watches (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  want       text not null check (length(want) between 2 and 300),
  -- Which sites to look at. Empty means every site Hive can read.
  sites      text[] not null default '{}' check (cardinality(sites) <= 8),
  -- Narrowing the person set, per site: { "nellis": { "cond": ["New"], "within": 24, "loc": "TX", "price": 150 } }
  filters    jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object' and length(filters::text) <= 4000),
  -- Search words Claude derived from `want` (so each look is cheap). Redone when `want` changes.
  queries    text[] not null default '{}' check (cardinality(queries) <= 8),
  queries_for text,
  watch      boolean not null default true,
  archived   boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index auctions_watches_user on auctions.watches (user_id, archived, created_at);

-- A lot Hive has seen. Facts as the site gave them; unknown stays null.
create table auctions.lots (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  site       text not null check (site in ('nellis', 'bigiron', 'ritchie')),
  ext_id     text not null check (length(ext_id) between 1 and 80),
  title      text not null default '' check (length(title) <= 300),
  url        text not null default '' check (length(url) <= 600),
  photo_url  text not null default '' check (length(photo_url) <= 600),
  -- Nellis shows retail price only (no current bid in its search); equipment sites show a bid.
  price      numeric(12, 2) check (price is null or price >= 0),
  price_kind text not null default 'retail' check (price_kind in ('retail', 'bid')),
  place      text not null default '' check (length(place) <= 120),
  cond       text not null default '' check (length(cond) <= 40),
  specs      text[] not null default '{}' check (cardinality(specs) <= 12),
  closes_at  timestamptz,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now()
);
create unique index auctions_lots_one on auctions.lots (user_id, site, ext_id);
create index auctions_lots_closes on auctions.lots (user_id, closes_at);

-- A lot Claude judged against a watch: how well it fits and why, in one line.
create table auctions.matches (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  watch_id    uuid not null references auctions.watches (id) on delete cascade,
  lot_id      uuid not null references auctions.lots (id) on delete cascade,
  score       smallint not null check (score between 0 and 100),
  why         text not null default '' check (length(why) <= 300),
  dismissed   boolean not null default false,
  notified_at timestamptz,
  created_at  timestamptz not null default now()
);
create unique index auctions_matches_one on auctions.matches (watch_id, lot_id);
create index auctions_matches_user on auctions.matches (user_id, dismissed, score desc);

-- Each look. Counts only.
create table auctions.scans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  status      text not null default 'running' check (status in ('running', 'done', 'failed')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  result      jsonb,
  error       text check (length(error) <= 500)
);
create index auctions_scans_user on auctions.scans (user_id, started_at desc);

do $$
declare t text;
begin
  foreach t in array array['watches', 'lots', 'matches', 'scans'] loop
    execute format('alter table auctions.%I enable row level security', t);
    execute format($p$create policy "mine" on auctions.%I for all to authenticated
      using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
      with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)$p$, t);
  end loop;
end $$;
grant select, insert, update, delete on auctions.watches, auctions.lots, auctions.matches, auctions.scans to authenticated;
grant all on auctions.watches, auctions.lots, auctions.matches, auctions.scans to service_role;

-- Who is due a look: people with a watch on whose last look is over 14 minutes old (a look runs every 15).
create or replace function auctions.due_people()
returns setof uuid
language sql
security definer
set search_path = ''
as $$
  select distinct w.user_id
  from auctions.watches w
  where w.watch and not w.archived
    and coalesce((select max(c.started_at) from auctions.scans c where c.user_id = w.user_id), '-infinity') < now() - interval '14 minutes'
$$;
revoke all on function auctions.due_people() from public, anon, authenticated;
grant execute on function auctions.due_people() to hive_actor;
