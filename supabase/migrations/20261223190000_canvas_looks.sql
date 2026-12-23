/*
 * Live Canvas: how each app looks from a distance. Its computer leaves up to four small pictures of
 * its screens and what its team put on its bench, so home and the factory show them while it sleeps.
 */
create table canvas.pictures (
  app_id uuid not null references canvas.apps (id) on delete cascade,
  n      smallint not null check (n between 0 and 3),
  page   text not null check (char_length(page) <= 200),
  name   text not null check (char_length(name) <= 60),
  size   text not null check (size in ('phone', 'tablet', 'laptop')),
  jpg    text not null check (char_length(jpg) <= 80000),
  at     timestamptz not null default now(),
  primary key (app_id, n)
);
alter table canvas.pictures enable row level security;
alter table canvas.apps add column decor jsonb check (decor is null or pg_column_size(decor) <= 8000);

/* The signed-in person's own apps: pictures and bench, and the apps they put away. Read only. */
create function core.canvas_looks() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) or core.is_screen() then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'looks', coalesce((select jsonb_object_agg(a.id, jsonb_build_object('decor', a.decor, 'pictures', coalesce((
        select jsonb_agg(jsonb_build_object('page', x.page, 'name', x.name, 'size', x.size, 'jpg', x.jpg, 'at', x.at) order by x.n) from canvas.pictures x where x.app_id = a.id), '[]')))
      from canvas.apps a where a.owner_id = me and a.archived_at is null), '{}'),
    'away', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) order by a.archived_at desc) from canvas.apps a where a.owner_id = me and a.archived_at is not null), '[]'));
end $$;

/* One app's computer leaves its own pictures and bench. */
create function core.canvas_keep(token_hash text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  a canvas.apps;
begin
  select x.* into a from canvas.apps x where x.token_hash = canvas_keep.token_hash and x.archived_at is null for update;
  if a.id is null then raise exception 'This app is not on the canvas any more.' using errcode = 'insufficient_privilege'; end if;
  if jsonb_typeof(p -> 'decor') = 'object' then update canvas.apps x set decor = p -> 'decor' where x.id = a.id; end if;
  if jsonb_typeof(p -> 'pics') = 'array' and jsonb_array_length(p -> 'pics') > 0 then
    delete from canvas.pictures x where x.app_id = a.id;
    insert into canvas.pictures (app_id, n, page, name, size, jpg)
    select a.id, t.o - 1, t.v ->> 'page', t.v ->> 'name', t.v ->> 'size', t.v ->> 'jpg' from jsonb_array_elements(p -> 'pics') with ordinality t (v, o) where t.o <= 4;
  end if;
  return '{"ok": true}';
end $$;

revoke all on function core.canvas_looks() from public, anon;
revoke all on function core.canvas_keep(text, jsonb) from public;
grant execute on function core.canvas_looks() to authenticated;
grant execute on function core.canvas_keep(text, jsonb) to anon, authenticated;

/* The factory floor also gets each board's own numbers: last week, first tries and hours, for the big screen. */
create or replace function core.canvas_floor() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me  uuid := auth.uid();
  a   canvas.apps;
  b   jsonb;
  out jsonb := '[]';
begin
  if me is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) or core.is_screen() then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  for a in select x.* from canvas.apps x where x.owner_id = me and x.archived_at is null order by x.created_at desc loop
    b := brain.key_boards(a.board_key, a.board) -> 0;
    out := out || jsonb_build_array(canvas.app_json(a) || jsonb_build_object('tasks', coalesce(b -> 'tasks', '[]'), 'days', coalesce(b #> '{numbers,days}', '[]'), 'numbers', coalesce(b -> 'numbers', '{}')));
  end loop;
  return jsonb_build_object('apps', out);
end $$;
