-- Work history lines for Job Search: one generalized accomplishment per row,
-- synced from the person's own notes. Only the generalized text is kept (never
-- the original), deduped by a hash of the original line. Same rule as the rest
-- of schema jobs: one person's own, row security as them, never in Hive Brain.
create table jobs.work_history (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  bucket     text not null default '' check (length(bucket) <= 60),
  line       text not null check (length(line) between 1 and 600),
  line_hash  text not null check (length(line_hash) = 64),
  created_at timestamptz not null default now(),
  unique (user_id, line_hash)
);
create index work_history_mine on jobs.work_history (user_id, created_at desc);
alter table jobs.work_history enable row level security;
create policy "my work history" on jobs.work_history for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
grant select, insert, delete on jobs.work_history to authenticated;
grant all on jobs.work_history to service_role;
