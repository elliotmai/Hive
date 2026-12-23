/*
 * Live Canvas, the factory floor: every app of the signed-in person with its real board and how
 * many tasks went live on each of the last seven days. Read only, and only their own apps.
 */
create function core.canvas_floor() returns jsonb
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
    out := out || jsonb_build_array(canvas.app_json(a) || jsonb_build_object('tasks', coalesce(b -> 'tasks', '[]'), 'days', coalesce(b #> '{numbers,days}', '[]')));
  end loop;
  return jsonb_build_object('apps', out);
end $$;

revoke all on function core.canvas_floor() from public, anon;
grant execute on function core.canvas_floor() to authenticated;
