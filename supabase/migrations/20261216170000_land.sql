-- Hive Land (src/hive/Land.jsx, netlify/lib/hiveLand.mjs): look for land and
-- homes against what you want, and see how far each is from the places that
-- matter (work, a job you are chasing). Every row is its owner's alone (row
-- security, nothing shared). Same shape as folks: the schema is not exposed to
-- the Data API; Hive's server reaches it as the person (hive_actor taking
-- their claims). What you want is DATA (land.searches.criteria), never code.
create schema if not exists land;
grant usage on schema land to authenticated, service_role, hive_actor;

-- A saved wish list: rules like "at least 40 acres (must)" or "a barn (important)".
create table land.searches (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (length(name) between 1 and 80),
  criteria   jsonb not null default '[]'::jsonb check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) <= 40),
  archived   boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index land_searches_user on land.searches (user_id, archived, created_at);

-- Places to be near: a workplace, a job you are applying for, family.
create table land.anchors (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  label      text not null check (length(label) between 1 and 80),
  kind       text not null default 'work' check (kind in ('work', 'job', 'family', 'other')),
  address    text not null default '' check (length(address) <= 300),
  lat        double precision check (lat is null or lat between -90 and 90),
  lng        double precision check (lng is null or lng between -180 and 180),
  -- Where it came from when the job search app supplied it (its own id, as text).
  job_ref    text check (job_ref is null or length(job_ref) <= 120),
  created_at timestamptz not null default now()
);
create index land_anchors_user on land.anchors (user_id, created_at);
create unique index land_anchors_job_ref on land.anchors (user_id, job_ref) where job_ref is not null;

-- A property. Unknown stays null (the page says "ask"), never a guess.
create table land.listings (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null default '' check (length(title) <= 200),
  url         text not null default '' check (length(url) <= 600),
  photo_url   text not null default '' check (length(photo_url) <= 600),
  address     text not null default '' check (length(address) <= 300),
  county      text not null default '' check (length(county) <= 80),
  state       text not null default '' check (length(state) <= 40),
  lat         double precision check (lat is null or lat between -90 and 90),
  lng         double precision check (lng is null or lng between -180 and 180),
  price       numeric(12, 0) check (price is null or price >= 0),
  acres       numeric(10, 2) check (acres is null or acres >= 0),
  field_acres numeric(10, 2) check (field_acres is null or field_acres >= 0),
  beds        smallint check (beds is null or beds between 0 and 30),
  baths       numeric(3, 1) check (baths is null or baths between 0 and 30),
  sqft        integer check (sqft is null or sqft between 0 and 100000),
  year_built  smallint check (year_built is null or year_built between 1600 and 2200),
  barns       smallint check (barns is null or barns between 0 and 50),
  -- 1 falling apart, 2 needs a lot, 3 fixer, 4 sound, 5 move in.
  condition   smallint check (condition is null or condition between 1 and 5),
  neighbors   smallint check (neighbors is null or neighbors between 0 and 500), -- homes within a mile
  has_water   boolean,   -- pond, creek, well that serves stock
  fenced      boolean,
  hoa         boolean,
  flood       boolean,   -- any part in a flood hazard zone
  restricted  boolean,   -- deed or zoning limits on livestock or farming
  restrictions text not null default '' check (length(restrictions) <= 1000),
  notes       text not null default '' check (length(notes) <= 4000),
  status      text not null default 'new' check (status in ('new', 'saved', 'toured', 'offer', 'passed')),
  source      text not null default 'manual' check (source in ('manual', 'paste', 'link', 'email', 'job')),
  -- Straight-line and road minutes to each anchor: { "<anchor id>": { "miles": 12.4, "minutes": 22, "how": "road" | "estimate" } }
  drive       jsonb not null default '{}'::jsonb check (jsonb_typeof(drive) = 'object'),
  -- Facts Hive worked out from public maps (not told by you or the seller): 'neighbors', 'flood', 'lat', 'drive'.
  guessed     text[] not null default '{}',
  enriched_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index land_listings_user on land.listings (user_id, status, created_at desc);
create unique index land_listings_url on land.listings (user_id, url) where url <> '';

do $$
declare t text;
begin
  foreach t in array array['searches', 'anchors', 'listings'] loop
    execute format('alter table land.%I enable row level security', t);
    execute format($p$create policy "mine" on land.%I for all to authenticated
      using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
      with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)$p$, t);
  end loop;
end $$;

grant select, insert, update, delete on land.searches, land.anchors, land.listings to authenticated;
grant all on land.searches, land.anchors, land.listings to service_role;
