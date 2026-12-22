-- Almanac: one row per place per day with sunrise, sunset, moon phase and the
-- weather (observed, then forecast until the day has passed). Filled every night
-- by netlify/functions/almanac-daily.mjs and kept forever, so the Calendar can
-- go back through any day. Everyone signed in can read it (it is public weather
-- and sky data); only the server's service role writes.
create table if not exists public.almanac_days (
  place      text not null check (length(place) between 1 and 40),   -- 'grapevine-tx'
  day        date not null,
  place_name text not null,
  lat        real not null,
  lon        real not null,
  sunrise    smallint not null check (sunrise between 0 and 1439),   -- minutes after local midnight
  sunset     smallint not null check (sunset between 0 and 1439),
  moon_phase real not null check (moon_phase >= 0 and moon_phase < 1), -- 0 new, .25 first quarter, .5 full
  moon_lit   real not null check (moon_lit between 0 and 1),
  temp_hi    smallint,
  temp_lo    smallint,
  conditions text,                                                   -- 'Overcast', 'Light rain' ...
  hourly     jsonb,                                                  -- 24 x [tempF, cloud 0-4, T/S/R/D/F/B|null, intensity 0-3, 1 if forecast]
  observed   boolean not null default false,                         -- true once the whole day is real observations
  updated_at timestamptz not null default now(),
  primary key (place, day)
);
alter table public.almanac_days enable row level security;
drop policy if exists almanac_days_read on public.almanac_days;
create policy almanac_days_read on public.almanac_days for select to authenticated using (true);
grant select on public.almanac_days to authenticated;
grant select, insert, update on public.almanac_days to service_role;
