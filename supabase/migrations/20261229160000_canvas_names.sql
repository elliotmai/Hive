-- Live Canvas: a renamed app renames its board, an app takes the board that waits for it,
-- and a board whose name is taken counts on (-2) instead of getting a piece of an id.
do $$
declare
  d text;
  was text[] := array[
    'select b.key into bk from brain.boards b where b.household_id = hid and lower(b.repo) = lower(p ->> ''repo'');',
    'then bk := bk || ''-'' || left(a.id::text, 4); end if;',
    '    update canvas.apps set
      name = coalesce('];
  now_ text[] := array[
    'select b.key into bk from brain.boards b where b.household_id = hid and lower(b.repo) = lower(p ->> ''repo'');
      -- A board with this name that has no repository yet, and that no other app uses, is this app''s.
      if bk is null then
        update brain.boards b set repo = p ->> ''repo'', updated_at = now()
        where b.household_id = hid and b.repo is null and b.key = btrim(left(regexp_replace(lower(split_part(p ->> ''repo'', ''/'', 2)), ''[^a-z0-9]+'', ''-'', ''g''), 30), ''-'')
          and not exists (select 1 from canvas.apps x where x.board = b.key and brain.home_of(x.owner_id) = hid)
        returning b.key into bk;
      end if;',
    'then
        n := 2;
        while exists (select 1 from brain.boards b where b.household_id = hid and b.key = bk || ''-'' || n) loop n := n + 1; end loop;
        bk := bk || ''-'' || n;
        n := 0;
      end if;',
    '    if nullif(btrim(p ->> ''name''), '''') is distinct from a.name and nullif(btrim(p ->> ''name''), '''') is not null then
      update brain.boards b set name = left(btrim(p ->> ''name''), 60), updated_at = now() where b.household_id = brain.home_of(me) and b.key = a.board;
    end if;
    update canvas.apps set
      name = coalesce('];
begin
  d := pg_get_functiondef('core.canvas_do(jsonb)'::regprocedure);
  for i in 1 .. 3 loop
    if position(was[i] in d) = 0 then raise exception 'canvas_do is not as expected (%)', i; end if;
    d := replace(d, was[i], now_[i]);
  end loop;
  execute d;
end $$;
