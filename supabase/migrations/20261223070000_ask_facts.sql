-- Ask Hive: the per-person facts the assistant keeps (and the person can see
-- and delete), and a content-free log of each ask for the daily cap and for
-- measuring how the bars are used (netlify/lib/ask.mjs). No typed text is kept.

create table brain.ask_facts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  fact       text not null check (length(fact) between 1 and 300),
  created_at timestamptz not null default now()
);
create index ask_facts_user on brain.ask_facts (user_id, created_at);

alter table brain.ask_facts enable row level security;
create policy "my facts" on brain.ask_facts for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
grant select, insert, delete on brain.ask_facts to authenticated;
grant all on brain.ask_facts to service_role;

create table brain.ask_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  app        text not null check (app ~ '^[a-z]{1,30}$'),
  tools      text[] not null default '{}',
  drafts     int not null default 0,
  ok         boolean not null default true,
  ms         int,
  created_at timestamptz not null default now()
);
create index ask_log_user_day on brain.ask_log (user_id, created_at desc);

alter table brain.ask_log enable row level security;
create policy "my asks" on brain.ask_log for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
grant select, insert on brain.ask_log to authenticated;
grant all on brain.ask_log to service_role;

select cron.schedule('brain-ask-log-trim', '23 4 * * *',
  $$delete from brain.ask_log where created_at < now() - interval '90 days'$$);
