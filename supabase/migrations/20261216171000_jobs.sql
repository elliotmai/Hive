-- Job Search (src/hive/Jobs.jsx, netlify/lib/jobs.mjs): a personal app. It
-- reads the person's own job-alert emails and company job boards, scores roles
-- against what they said they want, pings their phone, and tracks every
-- application and its status history. Everything here is one person's own:
-- nobody else in the household, no household screen and no Hive Brain tool
-- reads it.
--
-- The schema is not exposed to Supabase's Data API. Hive's server reaches it
-- as the person (hive_actor taking their claims, netlify/lib/actions/person.mjs),
-- so row security decides exactly as if they asked themselves.
create schema if not exists jobs;
grant usage on schema jobs to authenticated, service_role;

-- profile: what the person is looking for. One row each.
create table jobs.profile (
  user_id         uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  locations       text[] not null default '{}' check (cardinality(locations) <= 20),
  remote          text not null default 'any' check (remote in ('any', 'remote', 'hybrid', 'onsite')),
  titles          text[] not null default '{}' check (cardinality(titles) <= 30),
  fields          text[] not null default '{}' check (cardinality(fields) <= 30),
  companies_want  text[] not null default '{}' check (cardinality(companies_want) <= 60),
  companies_avoid text[] not null default '{}' check (cardinality(companies_avoid) <= 60),
  salary_min      integer check (salary_min is null or salary_min between 0 and 5000000),
  resume_text     text not null default '' check (length(resume_text) <= 30000),
  about           text not null default '' check (length(about) <= 2000),
  -- off: nothing is prepared. ask: ping, and prepare on a yes. auto: prepare
  -- every match at or above min_score and queue it (the person opted in).
  apply_mode      text not null default 'ask' check (apply_mode in ('off', 'ask', 'auto')),
  min_score       integer not null default 70 check (min_score between 0 and 100),
  scan_daily      boolean not null default true,
  updated_at      timestamptz not null default now()
);
alter table jobs.profile enable row level security;
create policy "my profile" on jobs.profile for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
grant select, insert, delete, update on jobs.profile to authenticated;
grant all on jobs.profile to service_role;

-- listings: roles found in email or on company job boards, with a 0-100 fit.
create table jobs.listings (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  dedupe_key  text not null check (length(dedupe_key) between 3 and 300),
  source      text not null check (source in ('email', 'greenhouse', 'lever', 'ashby', 'manual')),
  url         text check (url is null or (url ~ '^https://' and length(url) <= 2000)),
  title       text not null check (length(title) between 1 and 200),
  company     text not null check (length(company) between 1 and 120),
  location    text check (length(location) <= 200),
  salary_text text check (length(salary_text) <= 120),
  summary     text check (length(summary) <= 1200),
  posted_on   date,
  score       integer check (score between 0 and 100),
  reason      text check (length(reason) <= 400),
  status      text not null default 'new' check (status in ('new', 'interested', 'skipped')),
  found_at    timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index listings_mine on jobs.listings (user_id, status, score desc nulls last, found_at desc);
alter table jobs.listings enable row level security;
create policy "my listings" on jobs.listings for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
grant select, insert, delete, update (score, reason, status, summary, salary_text, url) on jobs.listings to authenticated;
grant all on jobs.listings to service_role;

-- applications: one per role the person is going for, from "preparing" to an offer.
create table jobs.applications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  listing_id  uuid references jobs.listings (id) on delete set null,
  company     text not null check (length(company) between 1 and 120),
  title       text not null check (length(title) between 1 and 200),
  url         text check (url is null or (url ~ '^https://' and length(url) <= 2000)),
  status      text not null default 'preparing' check (status in
    ('preparing', 'ready', 'applied', 'received', 'screening', 'interview', 'offer', 'accepted', 'rejected', 'withdrawn')),
  auto        boolean not null default false,
  packet      jsonb,
  notes       text not null default '' check (length(notes) <= 4000),
  applied_on  date,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index applications_mine on jobs.applications (user_id, status, updated_at desc);
alter table jobs.applications enable row level security;
create policy "my applications" on jobs.applications for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
grant select, insert, delete, update on jobs.applications to authenticated;
grant all on jobs.applications to service_role;

-- events: the status history. `ref` is an email id (never its text) so a
-- re-scan never records the same update twice.
create table jobs.events (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  application_id uuid not null references jobs.applications (id) on delete cascade,
  status         text not null,
  note           text check (length(note) <= 300),
  source         text not null default 'you' check (source in ('you', 'email', 'portal', 'hive')),
  ref            text check (length(ref) <= 100),
  happened_on    date not null default current_date,
  created_at     timestamptz not null default now()
);
create unique index events_ref on jobs.events (user_id, ref) where ref is not null;
create index events_app on jobs.events (application_id, happened_on desc, created_at desc);
alter table jobs.events enable row level security;
create policy "my events" on jobs.events for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
grant select, insert, delete on jobs.events to authenticated;
grant all on jobs.events to service_role;

-- vault: portal logins. The password is sealed (AES-256-GCM, key only Hive's
-- server derives from HIVE_SIGNING_KEY), never sent back to the page, and
-- never logged. The page can add, replace and delete; only the server reads.
create table jobs.vault (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  company       text not null check (length(company) between 1 and 120),
  portal_url    text check (portal_url is null or (portal_url ~ '^https://' and length(portal_url) <= 2000)),
  username      text not null check (length(username) between 1 and 320),
  secret_cipher text not null check (length(secret_cipher) <= 4000),
  created_at    timestamptz not null default now()
);
alter table jobs.vault enable row level security;
create policy "my vault" on jobs.vault for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
-- The page never reaches the database (the schema is not in the Data API); the
-- server reads it as the person and never puts secret_cipher in a response.
grant select, insert, delete on jobs.vault to authenticated;
grant all on jobs.vault to service_role;

-- scans: each look at email and boards. Counts only.
create table jobs.scans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  status      text not null default 'running' check (status in ('running', 'done', 'failed')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  result      jsonb,
  error       text check (length(error) <= 500)
);
create index jobs_scans_mine on jobs.scans (user_id, started_at desc);
alter table jobs.scans enable row level security;
create policy "my scans" on jobs.scans for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
grant select, insert, delete, update (status, finished_at, result, error) on jobs.scans to authenticated;
grant all on jobs.scans to service_role;

-- Who is due a daily scan: people who turned scanning on and have a profile
-- with something to look for, whose last scan is over 20 hours old. Only
-- Hive's server login calls it; it hands back ids only.
create or replace function jobs.due_people()
returns setof uuid
language sql
security definer
set search_path = ''
as $$
  select p.user_id
  from jobs.profile p
  where p.scan_daily
    and (cardinality(p.titles) > 0 or cardinality(p.fields) > 0 or cardinality(p.companies_want) > 0)
    and coalesce((select max(s.started_at) from jobs.scans s where s.user_id = p.user_id), '-infinity') < now() - interval '20 hours'
$$;
revoke all on function jobs.due_people() from public, anon, authenticated;
grant usage on schema jobs to hive_actor;
grant execute on function jobs.due_people() to hive_actor;

-- Old scans go after 60 days (the latest of each person's stays); skipped
-- listings after 90 days.
select cron.schedule('jobs-trim', '47 4 * * *',
  $$delete from jobs.scans s where s.started_at < now() - interval '60 days'
      and s.id <> (select id from jobs.scans l where l.user_id = s.user_id order by started_at desc limit 1);
    delete from jobs.listings where status = 'skipped' and found_at < now() - interval '90 days'$$);
