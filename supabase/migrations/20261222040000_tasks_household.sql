-- Household Tasks: projects, statuses, a shared backlog, and an owner that is a
-- person or the whole household (src/hive/TaskBoard.jsx, netlify/lib/hiveTasks.mjs).
--
-- A task is PRIVATE (household_id null: only its user_id sees it, as before) or
-- a HOUSEHOLD task (household_id set: every member of that household can see,
-- change and delete it). On a household task, assignee_id is who does it; null
-- means the household as a whole (nobody has taken it yet). Status is one of
-- backlog / to do / doing / done; done stays in step with status = 'done' so
-- Google Tasks sync and the swipe deck keep working. Private tasks on a Google
-- account never become household tasks (moving one makes a copy).
create table tasks.projects (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  household_id uuid references core.households (id) on delete cascade, -- null = private to user_id
  name         text not null check (length(name) between 1 and 60),
  color        text not null default '#b5473a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  icon         text not null default 'folder' check (length(icon) between 1 and 24),
  archived     boolean not null default false,
  sort         integer not null default 0,
  created_at   timestamptz not null default now()
);
create unique index tasks_projects_household_name on tasks.projects (household_id, lower(name)) where household_id is not null;
create index tasks_projects_user on tasks.projects (user_id) where household_id is null;
alter table tasks.projects enable row level security;
create policy "projects i can see" on tasks.projects for all to authenticated
  using (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
    and ((household_id is null and user_id = auth.uid()) or (household_id is not null and core.is_member(household_id))))
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
    and ((household_id is null and user_id = auth.uid()) or (household_id is not null and core.is_member(household_id))));
grant select, insert, update, delete on tasks.projects to authenticated;
grant all on tasks.projects to service_role;

alter table tasks.items
  add column status       text not null default 'todo' check (status in ('backlog', 'todo', 'doing', 'done')),
  add column project_id   uuid references tasks.projects (id) on delete set null,
  add column household_id uuid references core.households (id) on delete cascade,
  add column assignee_id  uuid references auth.users (id) on delete set null,
  add column deleted_at   timestamptz;
update tasks.items set status = 'done' where done;
create index tasks_items_household on tasks.items (household_id, status) where household_id is not null;
create index tasks_items_project on tasks.items (project_id) where project_id is not null;

drop policy "my tasks" on tasks.items;
create policy "tasks i can see" on tasks.items for all to authenticated
  using (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
    and (user_id = auth.uid() or (household_id is not null and core.is_member(household_id))))
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
    and ((household_id is null and user_id = auth.uid()) or (household_id is not null and core.is_member(household_id))));

-- What happened to a task (moved, given to someone), shown on its sheet.
create table tasks.events (
  id      uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks.items (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind    text not null check (length(kind) between 1 and 24),
  detail  text not null default '' check (length(detail) <= 200),
  at      timestamptz not null default now()
);
create index tasks_events_task on tasks.events (task_id, at desc);
alter table tasks.events enable row level security;
create policy "events of tasks i can see" on tasks.events for select to authenticated
  using (exists (select 1 from tasks.items i where i.id = task_id));
create policy "i log my own events" on tasks.events for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from tasks.items i where i.id = task_id));
grant select, insert on tasks.events to authenticated;
grant all on tasks.events to service_role;
