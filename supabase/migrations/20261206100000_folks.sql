-- Hive Folks (src/hive/Folks.jsx, netlify/lib/hiveFolks.mjs): a private memory
-- of the people who matter to you: their dates, what they told you, what to
-- give them. Every row is its own owner's alone (row security, no sharing yet).
-- Same care as notes.items: the schema is not exposed to the Data API, and
-- Hive's server reaches it as the person (hive_actor taking their claims).
-- Gift ideas are `secret` from day one so a later sharing step can never show
-- one to the person it is about; nothing is shared in this version.
create schema if not exists folks;
grant usage on schema folks to authenticated, service_role, hive_actor;

create table folks.people (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name             text not null check (length(name) between 1 and 120),
  relationship     text not null default '' check (length(relationship) <= 60),
  -- Gentle reach-out rhythm: remind me when it has been this long since we talked. Null = never remind.
  reach_every_days integer check (reach_every_days is null or reach_every_days between 7 and 730),
  last_talked      date,
  archived         boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index folks_people_user on folks.people (user_id, archived, lower(name));

create table folks.dates (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id  uuid not null references folks.people (id) on delete cascade,
  kind       text not null default 'birthday' check (kind in ('birthday', 'anniversary', 'other')),
  label      text not null default '' check (length(label) <= 60),
  month      smallint not null check (month between 1 and 12),
  day        smallint not null check (day between 1 and 31),
  year       smallint check (year is null or year between 1900 and 2200),
  created_at timestamptz not null default now()
);
create index folks_dates_person on folks.dates (person_id);
create index folks_dates_user on folks.dates (user_id, month, day);

create table folks.notes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id  uuid not null references folks.people (id) on delete cascade,
  kind       text not null default 'told' check (kind in ('told', 'likes', 'dislikes', 'size', 'allergy', 'address')),
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index folks_notes_person on folks.notes (person_id, created_at desc);

create table folks.gifts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id  uuid not null references folks.people (id) on delete cascade,
  title      text not null check (length(title) between 1 and 200),
  link       text not null default '' check (length(link) <= 500),
  price      numeric(10, 2) check (price is null or price >= 0),
  -- idea -> bought -> given. `year` is the year it was given; `reaction` is how it landed.
  status     text not null default 'idea' check (status in ('idea', 'bought', 'given')),
  year       smallint check (year is null or year between 1900 and 2200),
  reaction   text not null default '' check (length(reaction) <= 500),
  secret     boolean not null default true,
  created_at timestamptz not null default now()
);
create index folks_gifts_person on folks.gifts (person_id, status, created_at desc);

-- A reminder already sent, so a repeated run never texts twice.
create table folks.pings (
  user_id uuid not null references auth.users (id) on delete cascade,
  key     text not null check (length(key) <= 120),
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- Row security: your own rows only, and a child row may only hang off one of YOUR people.
do $$
declare t text;
begin
  foreach t in array array['people', 'dates', 'notes', 'gifts', 'pings'] loop
    execute format('alter table folks.%I enable row level security', t);
  end loop;
end $$;

create policy "my people" on folks.people for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
create policy "my dates" on folks.dates for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
    and exists (select 1 from folks.people p where p.id = person_id and p.user_id = auth.uid()));
create policy "my notes" on folks.notes for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
    and exists (select 1 from folks.people p where p.id = person_id and p.user_id = auth.uid()));
create policy "my gifts" on folks.gifts for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
    and exists (select 1 from folks.people p where p.id = person_id and p.user_id = auth.uid()));
create policy "my pings" on folks.pings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on folks.people, folks.dates, folks.notes, folks.gifts, folks.pings to authenticated;
grant all on folks.people, folks.dates, folks.notes, folks.gifts, folks.pings to service_role;

-- Who has people to remind about: only Hive's server login calls it (hive_actor,
-- before it takes anyone's claims), and it hands back account ids only.
create or replace function folks.due_people()
returns setof uuid
language sql
security definer
set search_path = ''
as $$
  select distinct p.user_id from folks.people p where not p.archived
$$;
revoke all on function folks.due_people() from public, anon, authenticated;
grant execute on function folks.due_people() to hive_actor;
