-- Phone reminders on a task or a whole project (netlify/lib/taskReminders.mjs,
-- run every two minutes by notify-run). remind_at is the moment to buzz;
-- reminded_at is set when it was sent, and cleared when the time is changed,
-- so a new time rings again.
alter table tasks.items
  add column remind_at timestamptz,
  add column reminded_at timestamptz;
alter table tasks.projects
  add column remind_at timestamptz,
  add column reminded_at timestamptz;
create index tasks_items_remind on tasks.items (remind_at) where remind_at is not null and reminded_at is null and not done and not deleted;
create index tasks_projects_remind on tasks.projects (remind_at) where remind_at is not null and reminded_at is null and not archived;

/*
 * Take the reminders that are due (marked sent as they are taken, so two runs
 * never both send one). Ones more than two days late are marked without being
 * sent. Returns { tasks: [...], projects: [...] }; a project comes with how
 * many open tasks it has.
 */
create function core.tasks_take_reminders(max_ integer) returns jsonb
language plpgsql set search_path = '' as $$
declare t jsonb; p jsonb;
begin
  with due as (
    select id from tasks.items
    where remind_at <= now() and reminded_at is null and not done and not deleted
    order by remind_at limit greatest(1, least(max_, 200)) for update skip locked
  ), took as (
    update tasks.items i set reminded_at = now() from due where i.id = due.id
    returning i.id, i.title, i.user_id, i.household_id, i.assignee_id, i.project_id, i.remind_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', took.id, 'title', took.title, 'user_id', took.user_id, 'household_id', took.household_id,
    'assignee_id', took.assignee_id, 'project', (select name from tasks.projects where id = took.project_id),
    'late', took.remind_at < now() - interval '2 days') order by took.remind_at), '[]'::jsonb) into t from took;
  with due as (
    select id from tasks.projects
    where remind_at <= now() and reminded_at is null and not archived
    order by remind_at limit greatest(1, least(max_, 200)) for update skip locked
  ), took as (
    update tasks.projects x set reminded_at = now() from due where x.id = due.id
    returning x.id, x.name, x.user_id, x.household_id, x.remind_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', took.id, 'name', took.name, 'user_id', took.user_id, 'household_id', took.household_id,
    'open', (select count(*) from tasks.items i where i.project_id = took.id and not i.done and not i.deleted),
    'late', took.remind_at < now() - interval '2 days') order by took.remind_at), '[]'::jsonb) into p from took;
  return jsonb_build_object('tasks', t, 'projects', p);
end $$;
revoke execute on function core.tasks_take_reminders(integer) from public, anon, authenticated;
grant execute on function core.tasks_take_reminders(integer) to service_role;
