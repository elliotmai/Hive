-- Task boards: a task stays in the backlog until an agent claims it.
--
-- Eli, 2026-12-23: "items shouldn't move from backlog to to do until they're
-- claimed." So "to do" now means claimed and not started, and always has a name
-- on it. Nobody moves a task there by hand:
--
--   backlog -> to do   an agent claims it (board_take: the top one, or a named one)
--   to do -> doing     that agent starts it (board_move start, or a note on what it is doing)
--
-- The person sets the order of the backlog, and a task they ask for now goes to
-- the top. An agent has at most three claimed and one in hand. Setting a task
-- down returns it to the top of the backlog.

update brain.board_tasks set col = 'backlog', moved_at = now() where col = 'todo' and agent is null;
alter table brain.board_tasks drop constraint held_while_open;
alter table brain.board_tasks add constraint held_while_open check (col not in ('todo', 'doing', 'testing') or agent is not null);
alter table brain.board_tasks add constraint backlog_is_free check (col <> 'backlog' or agent is null);

/*
 * One step on a board, as the key's person. p.do says which:
 *   board    make or change a board: { board, name, prefix, repo, paused }
 *   add      { board, title, details, kind, by, start }      start (with the person's words) puts it first in the backlog
 *   take     { board, agent, agent_link, ref? }              claim it: the top of the backlog, or that one, to to do with their name on it
 *   start    { ref, agent, note? }                           to do -> doing
 *   note     { ref, agent, note }                            what they are doing now (starts a claimed task)
 *   test     { ref, agent, note }                            doing -> testing
 *   fix      { ref, agent, note }                            testing -> doing
 *   ready    { ref, agent, checked, link }                   testing -> for you
 *   release  { ref, agent, note }                            set it down, back to the top of the backlog
 *   approve  { ref, words, by }                              the person said yes
 *   put_back { ref, words, by }                              the person said no
 *   live     { ref, agent, link }                            approved -> live
 *   place    { ref, col: backlog, before?, words?, by }        its order, or out of an agent's hands
 *   edit     { ref, title, details, kind, by }   comment { ref, by, words }   delete { ref, by }
 * Returns the task as it now stands. A broken rule raises with a sentence that says what to do.
 */
create or replace function brain.key_board_do(key_hash text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me   uuid := brain.key_user(key_hash);
  hid  uuid := brain.home_of(me);
  act  text := lower(coalesce(p ->> 'do', ''));
  who  text := left(nullif(btrim(coalesce(p ->> 'agent', '')), ''), 60);
  by_  text := left(coalesce(nullif(btrim(coalesce(p ->> 'by', '')), ''), who, 'You'), 60);
  nt   text := left(btrim(coalesce(p ->> 'note', '')), 300);
  wd   text := left(nullif(btrim(coalesce(p ->> 'words', '')), ''), 300);
  bk   text := lower(btrim(coalesce(p ->> 'board', '')));
  rf   text := upper(btrim(coalesce(p ->> 'ref', '')));
  b    brain.boards;
  t    brain.board_tasks;
  held brain.board_tasks;
  hb   brain.boards;
  said text;
  r    double precision;
  bad  constant text := 'invalid_parameter_value';
begin
  if hid is null then raise exception 'join a household first' using errcode = bad; end if;

  if act = 'board' then
    if bk !~ '^[a-z0-9][a-z0-9-]{0,39}$' then raise exception 'board must be a short lowercase name, like galaxyfarm' using errcode = bad; end if;
    if exists (select 1 from brain.boards x where x.household_id = hid and x.key <> bk and x.prefix = coalesce(nullif(upper(btrim(p ->> 'prefix')), ''), upper(left(regexp_replace(bk, '[^a-z]', '', 'g') || 'xx', 3)))) then
      raise exception 'another board already uses those letters; give a different prefix' using errcode = bad;
    end if;
    insert into brain.boards (household_id, owner_id, key, name, prefix, repo)
    values (hid, me, bk, left(coalesce(nullif(btrim(p ->> 'name'), ''), initcap(replace(bk, '-', ' '))), 60),
            coalesce(nullif(upper(btrim(p ->> 'prefix')), ''), upper(left(regexp_replace(bk, '[^a-z]', '', 'g') || 'xx', 3))), nullif(p ->> 'repo', ''))
    on conflict (household_id, key) do update set name = case when p ? 'name' then excluded.name else brain.boards.name end,
      repo = case when p ? 'repo' then excluded.repo else brain.boards.repo end, updated_at = now()
    returning * into b;
    if p ? 'paused' then update brain.boards set paused = (p ->> 'paused')::boolean where id = b.id returning * into b; end if;
    return to_jsonb(b) - 'household_id' - 'owner_id';
  end if;

  if rf <> '' then
    select x.* into b from brain.boards x where x.household_id = hid and x.prefix = split_part(rf, '-', 1);
    if b.id is not null and split_part(rf, '-', 2) ~ '^[0-9]{1,9}$' then
      select x.* into t from brain.board_tasks x where x.board_id = b.id and x.number = split_part(rf, '-', 2)::integer for update;
    end if;
    if t.id is null then raise exception 'there is no task %; board_list shows them', rf using errcode = bad; end if;
  else
    select x.* into b from brain.boards x where x.household_id = hid and (x.key = bk or lower(x.repo) = bk);
    if b.id is null then raise exception 'there is no board called %; board_list shows them', coalesce(nullif(bk, ''), '(none given)') using errcode = bad; end if;
    if act not in ('add', 'take') then raise exception '% needs the task''s ref, like %-12', act, b.prefix using errcode = bad; end if;
  end if;

  if act in ('take', 'start', 'note', 'test', 'fix', 'ready', 'release') and who is null then
    raise exception 'say which agent you are (agent): your thread''s title is a good name' using errcode = bad;
  end if;
  if act in ('start', 'note', 'test', 'fix', 'ready', 'release') then
    if t.col not in ('todo', 'doing', 'testing') then raise exception '% is in %, so nobody is working on it; take it first', rf, replace(t.col, '_', ' ') using errcode = bad; end if;
    if lower(t.agent) <> lower(who) then raise exception '% belongs to % right now; take another task', rf, t.agent using errcode = bad; end if;
    if t.col = 'todo' and act in ('test', 'fix', 'ready') then raise exception '% is claimed but not started. Start it first, or note what you are doing', rf using errcode = bad; end if;
  end if;
  -- Saying what you are doing on a task you claimed starts it.
  if act = 'note' and t.col = 'todo' and nt <> '' then act := 'start'; end if;

  case act
  when 'add' then
    if coalesce((p ->> 'start')::boolean, false) and wd is null then raise exception 'only the person puts work first: give their words (words), or leave start out and it waits its turn in the backlog' using errcode = bad; end if;
    if nullif(btrim(coalesce(p ->> 'title', '')), '') is null then raise exception 'a task needs a title' using errcode = bad; end if;
    -- The same open task twice is a retry, or two agents noticing one thing.
    select x.* into t from brain.board_tasks x where x.board_id = b.id and x.col <> 'live' and lower(x.title) = lower(left(btrim(p ->> 'title'), 160)) limit 1;
    if t.id is not null then return brain.board_task_json(b, t) || '{"already": true}'; end if;
    update brain.boards set last_number = last_number + 1, updated_at = now() where id = b.id returning * into b;
    insert into brain.board_tasks (board_id, household_id, owner_id, number, title, details, kind, col, added_by, rank)
    values (b.id, hid, me, b.last_number, left(btrim(p ->> 'title'), 160), left(coalesce(p ->> 'details', ''), 4000), coalesce(nullif(p ->> 'kind', ''), 'new'),
            'backlog', by_,
            case when coalesce((p ->> 'start')::boolean, false) then coalesce((select min(x.rank) from brain.board_tasks x where x.board_id = b.id), 0) - 1
              else coalesce((select max(x.rank) from brain.board_tasks x where x.board_id = b.id), 0) + 1 end)
    returning * into t;
    said := by_ || ' added it' || case when coalesce((p ->> 'start')::boolean, false) then ' first in the backlog: ' || wd else '' end;

  when 'take' then
    if b.paused then raise exception '% is paused, so its board hands out no work', b.name using errcode = bad; end if;
    if t.id is not null and t.col in ('todo', 'doing', 'testing') and lower(t.agent) = lower(who) and t.owner_id = me then return brain.board_task_json(b, t) || '{"already": true}'; end if;
    -- One claim at a time per agent, so two calls at once cannot slip past the limit.
    perform pg_advisory_xact_lock(hashtextextended(me::text || lower(who), 0));
    -- Asking the board again before starting is a retry, not a second claim. Name a task to line up another.
    if t.id is null then
      select x.* into t from brain.board_tasks x where x.board_id = b.id and x.owner_id = me and lower(x.agent) = lower(who) and x.col = 'todo' order by x.moved_at limit 1;
      if t.id is not null then return brain.board_task_json(b, t) || '{"already": true}'; end if;
    end if;
    if (select count(*) from brain.board_tasks x where x.owner_id = me and lower(x.agent) = lower(who) and x.col = 'todo') >= 3 then
      raise exception '% already has three tasks lined up. Start or release one first', who using errcode = bad;
    end if;
    if t.id is null then
      select x.* into t from brain.board_tasks x where x.board_id = b.id and x.col = 'backlog' order by x.rank limit 1 for update skip locked;
      if t.id is null then return jsonb_build_object('none', true, 'board', b.key, 'name', b.name, 'backlog', 0); end if;
      said := who || ' claimed it';
    elsif t.col in ('todo', 'doing', 'testing') then
      if t.updated_at > now() - interval '24 hours' then raise exception '% belongs to % right now; take another task', rf, t.agent using errcode = bad; end if;
      said := t.agent || ' went quiet for a day, so ' || who || ' claimed it';
    elsif t.col = 'backlog' then
      said := who || ' claimed it';
    else
      raise exception '% is already in %', rf, replace(t.col, '_', ' ') using errcode = bad;
    end if;
    update brain.board_tasks set col = 'todo', owner_id = me, agent = who, agent_link = nullif(p ->> 'agent_link', ''), note = nt,
      moved_at = now(), updated_at = now() where id = t.id returning * into t;

  when 'start' then
    if t.col <> 'todo' then return brain.board_task_json(b, t) || '{"already": true}'; end if;
    if b.paused then raise exception '% is paused, so nothing new starts on it', b.name using errcode = bad; end if;
    select x.* into held from brain.board_tasks x where x.owner_id = me and lower(x.agent) = lower(who) and x.col in ('doing', 'testing');
    if held.id is not null then
      select x.* into hb from brain.boards x where x.id = held.board_id;
      raise exception '% still has % (%). Finish it or release it first', who, brain.board_ref(hb, held), held.title using errcode = bad;
    end if;
    update brain.board_tasks set col = 'doing', note = case when nt <> '' then nt else note end, started_at = coalesce(started_at, now()), moved_at = now(), updated_at = now() where id = t.id returning * into t;
    said := who || ' started it';

  when 'note' then
    if nt = '' then raise exception 'note needs a few words on what you are doing now' using errcode = bad; end if;
    update brain.board_tasks set note = nt, updated_at = now() where id = t.id returning * into t;

  when 'test' then
    if t.col <> 'doing' then return brain.board_task_json(b, t) || '{"already": true}'; end if;
    update brain.board_tasks set col = 'testing', note = nt, moved_at = now(), updated_at = now() where id = t.id returning * into t;
    said := who || ' is trying it out' || case when nt <> '' then ': ' || nt else '' end;

  when 'fix' then
    if t.col <> 'testing' then raise exception '% is not being tested', rf using errcode = bad; end if;
    if nt = '' then raise exception 'say what the test found (note)' using errcode = bad; end if;
    update brain.board_tasks set col = 'doing', note = nt, sent_back = sent_back + 1, moved_at = now(), updated_at = now() where id = t.id returning * into t;
    said := 'The test found something: ' || nt;

  when 'ready' then
    if t.col <> 'testing' then raise exception '% has not been tested yet. Move it to testing (test), try it, then say it is ready', rf using errcode = bad; end if;
    if char_length(btrim(coalesce(p ->> 'checked', ''))) < 12 then raise exception 'say what you checked and how it went (checked)' using errcode = bad; end if;
    update brain.board_tasks set col = 'for_you', checked = left(btrim(p ->> 'checked'), 1000), link = coalesce(nullif(p ->> 'link', ''), link), note = '',
      approved_at = null, approved_words = null, ready_at = now(), moved_at = now(), updated_at = now() where id = t.id returning * into t;
    said := who || ' finished it. Checked: ' || t.checked;

  when 'release' then
    update brain.board_tasks set col = 'backlog', agent = null, agent_link = null, note = '', moved_at = now(), updated_at = now(),
      rank = coalesce((select min(x.rank) from brain.board_tasks x where x.board_id = b.id), 0) - 1 where id = t.id returning * into t;
    said := who || ' set it down' || case when nt <> '' then ': ' || nt else '' end;

  when 'approve' then
    if t.col <> 'for_you' then raise exception '% is in %, so there is nothing to approve yet', rf, replace(t.col, '_', ' ') using errcode = bad; end if;
    if wd is null then raise exception 'approve needs the person''s own words (words). Never approve for them' using errcode = bad; end if;
    update brain.board_tasks set approved_at = now(), approved_words = wd, updated_at = now() where id = t.id returning * into t;
    said := 'Approved: ' || wd;

  when 'put_back' then
    if t.col <> 'for_you' then raise exception '% is not waiting for an answer', rf using errcode = bad; end if;
    update brain.board_tasks set col = 'backlog', agent = null, agent_link = null, approved_at = null, approved_words = null, ready_at = null, checked = '', sent_back = sent_back + 1,
      moved_at = now(), updated_at = now(), rank = coalesce((select min(x.rank) from brain.board_tasks x where x.board_id = b.id), 0) - 1 where id = t.id returning * into t;
    said := 'Put back' || coalesce(': ' || wd, '');

  when 'live' then
    if t.col <> 'for_you' or t.approved_at is null then raise exception '% is not approved yet, so it cannot go live', rf using errcode = bad; end if;
    update brain.board_tasks set col = 'live', live_at = now(), link = coalesce(nullif(p ->> 'link', ''), link), moved_at = now(), updated_at = now() where id = t.id returning * into t;
    said := 'Went live';

  when 'place' then
    if t.col not in ('backlog', 'todo') then raise exception '% is in %, so it cannot be moved by hand', rf, replace(t.col, '_', ' ') using errcode = bad; end if;
    if coalesce(p ->> 'col', t.col) not in ('backlog', 'todo') then raise exception 'a task is only placed in the backlog; the rest follows the work' using errcode = bad; end if;
    if t.col = 'backlog' and p ->> 'col' = 'todo' then raise exception '% moves to to do when an agent claims it (board_take). To have it done sooner, place it before another task', rf using errcode = bad; end if;
    if nullif(p ->> 'before', '') is not null then
      select x.rank into r from brain.board_tasks x where x.board_id = b.id and x.number = nullif(regexp_replace(p ->> 'before', '^.*-', ''), '')::integer;
      r := (r + coalesce((select max(x.rank) from brain.board_tasks x where x.board_id = b.id and x.rank < r and x.id <> t.id), r - 2)) / 2;
    end if;
    if r is null then r := coalesce((select max(x.rank) from brain.board_tasks x where x.board_id = b.id), 0) + 1; end if;
    said := case when t.col <> coalesce(p ->> 'col', t.col) then by_ || ' moved it back to the backlog' || coalesce(': ' || wd, '') end;
    update brain.board_tasks set col = coalesce(p ->> 'col', col), rank = r, agent = case when said is null then agent end, agent_link = case when said is null then agent_link end,
      note = case when said is null then note else '' end, moved_at = case when said is null then moved_at else now() end, updated_at = now() where id = t.id returning * into t;

  when 'edit' then
    update brain.board_tasks set title = coalesce(left(nullif(btrim(p ->> 'title'), ''), 160), title), details = coalesce(left(p ->> 'details', 4000), details),
      kind = coalesce(nullif(p ->> 'kind', ''), kind), updated_at = now() where id = t.id returning * into t;
    said := by_ || ' changed it';

  when 'comment' then
    if wd is null then raise exception 'a comment needs words' using errcode = bad; end if;
    said := wd;

  when 'delete' then
    if t.col not in ('backlog', 'todo') then raise exception 'only a task nobody has worked on can be deleted' using errcode = bad; end if;
    delete from brain.board_tasks where id = t.id;
    return jsonb_build_object('ref', rf, 'deleted', true);

  else raise exception 'unknown step %', act using errcode = bad;
  end case;

  if said is not null then insert into brain.board_log (task_id, who, what) values (t.id, case when act in ('approve', 'put_back') then 'You' else by_ end, left(said, 1200)); end if;
  return brain.board_task_json(b, t, true);
end $$;
