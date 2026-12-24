/*
 * Live Canvas: what the teams learned from their own mistakes.
 *
 * After fixing something that failed a check or was turned down, an agent writes one short lesson
 * about how to build or test. The teams of all of the person's apps read the newest ones before each
 * task, and the person can read them and take any of them away.
 */
create table canvas.lessons (
  id       uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  app_id   uuid references canvas.apps (id) on delete set null,
  lesson   text not null check (length(lesson) between 10 and 200),
  at       timestamptz not null default now()
);
create index canvas_lessons_owner on canvas.lessons (owner_id, at desc);
create index canvas_lessons_app on canvas.lessons (app_id);
alter table canvas.lessons enable row level security;

/* The newest lessons of one person, at most `many`. */
create function canvas.lessons_of(who uuid, many integer) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'lesson', x.lesson, 'app', x.name, 'at', x.at) order by x.at desc), '[]')
  from (select l.id, l.lesson, a.name, l.at from canvas.lessons l left join canvas.apps a on a.id = l.app_id where l.owner_id = who order by l.at desc limit many) x
$$;

/* An app's computer reads the lessons (list) or adds one (add). It cannot take any away. */
create function core.canvas_learn(token_hash text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  a canvas.apps;
  t text := btrim(regexp_replace(coalesce(p ->> 'lesson', ''), '\s+', ' ', 'g'));
begin
  select x.* into a from canvas.apps x where x.token_hash = canvas_learn.token_hash and x.archived_at is null;
  if a.id is null then raise exception 'This app is not on the canvas any more.' using errcode = 'insufficient_privilege'; end if;
  if p ->> 'do' = 'add' then
    if length(t) not between 10 and 200 then raise exception 'A lesson is one short sentence.' using errcode = 'invalid_parameter_value'; end if;
    perform pg_advisory_xact_lock(hashtextextended(a.owner_id::text, 9));
    -- The same lesson again only makes it the newest.
    delete from canvas.lessons l where l.owner_id = a.owner_id and lower(l.lesson) = lower(t);
    insert into canvas.lessons (owner_id, app_id, lesson, at) values (a.owner_id, a.id, t, clock_timestamp());
    delete from canvas.lessons l where l.id in (select y.id from canvas.lessons y where y.owner_id = a.owner_id order by y.at desc offset 40);
  end if;
  return canvas.lessons_of(a.owner_id, 10);
end $$;

/* The person reads all of them (list) or takes one away (forget). */
create function core.canvas_lessons(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) or core.is_screen() then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  if p ->> 'do' = 'forget' then delete from canvas.lessons l where l.owner_id = me and l.id::text = p ->> 'id'; end if;
  return canvas.lessons_of(me, 40);
end $$;

revoke all on function canvas.lessons_of(uuid, integer) from public, anon, authenticated;
revoke all on function core.canvas_learn(text, jsonb) from public;
revoke all on function core.canvas_lessons(jsonb) from public, anon;
grant execute on function core.canvas_learn(text, jsonb) to anon, authenticated;
grant execute on function core.canvas_lessons(jsonb) to authenticated;
