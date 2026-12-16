-- Land finds listings on its own (netlify/lib/hiveLandFind.mjs): listing-alert
-- emails in your Gmail and feeds you add, read every morning, scored against
-- your watched wish lists, with a phone ping on good ones. Same care as the
-- rest of land: your rows only; Hive's server reaches them as you.
alter table land.searches
  add column watch      boolean  not null default false,
  add column notify_min smallint not null default 60 check (notify_min between 0 and 100);

-- Feeds you chose to have read: RSS or Atom links a broker or site offers for a saved search.
create table land.feeds (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  url        text not null check (url ~ '^https://' and length(url) <= 600),
  label      text not null default '' check (length(label) <= 80),
  last_ok    timestamptz,
  last_error text check (length(last_error) <= 200),
  created_at timestamptz not null default now(),
  unique (user_id, url)
);
create index land_feeds_user on land.feeds (user_id, created_at);

-- Each look for listings. Counts only, never listing text.
create table land.scans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  status      text not null default 'running' check (status in ('running', 'done', 'failed')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  result      jsonb,
  error       text check (length(error) <= 500)
);
create index land_scans_user on land.scans (user_id, started_at desc);

do $$
declare t text;
begin
  foreach t in array array['feeds', 'scans'] loop
    execute format('alter table land.%I enable row level security', t);
    execute format($p$create policy "mine" on land.%I for all to authenticated
      using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
      with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)$p$, t);
  end loop;
end $$;
grant select, insert, update, delete on land.feeds, land.scans to authenticated;
grant all on land.feeds, land.scans to service_role;

-- Who is due a morning look: people with a watched wish list whose last look is over 20 hours old.
-- Only Hive's server login calls it; it hands back ids only.
create or replace function land.due_people()
returns setof uuid
language sql
security definer
set search_path = ''
as $$
  select distinct s.user_id
  from land.searches s
  where s.watch and not s.archived
    and coalesce((select max(c.started_at) from land.scans c where c.user_id = s.user_id), '-infinity') < now() - interval '20 hours'
$$;
revoke all on function land.due_people() from public, anon, authenticated;
grant execute on function land.due_people() to hive_actor;
