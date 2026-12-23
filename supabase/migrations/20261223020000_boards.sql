-- Task boards: every app has one, and every Claude session or agent that works
-- on the app takes its work from it (backlog, to do, doing, testing, for you, live).
--
-- Agents reach it through the Hive Brain connector (board_list, board_add,
-- board_take, board_move; netlify/lib/brainBoards.mjs). The rules live here, in
-- brain.key_board_do, and not in the prompt, so an agent cannot skip one:
--
--   * a task has one agent at a time, and an agent has one task at a time;
--   * only "to do" can be taken, from the top, unless a task is named;
--   * a task is tried out (testing) before it reaches the person, and says what was checked;
--   * only the person moves work from the backlog to to do, and their words are kept;
--   * nothing goes live before the person approved it, in their own words or in Hive;
--   * a paused board hands out nothing.
--
-- It sits in the brain schema, which Hive already exposes, so screens read it
-- with their own sign-in and row-level security decides. Changes ping
-- 'brain:<household>' like every other brain table.

create table brain.boards (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references core.households (id) on delete cascade,
  owner_id     uuid not null references auth.users (id) on delete cascade,
  key          text not null check (key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name         text not null check (char_length(name) between 1 and 60),
  -- What task numbers start with, like GF-12.
  prefix       text not null check (prefix ~ '^[A-Z]{2,5}$'),
  repo         text check (char_length(repo) <= 120),
  paused       boolean not null default false,
  last_number  integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (household_id, key),
  unique (household_id, prefix)
);

create table brain.board_tasks (
  id           uuid primary key default gen_random_uuid(),
  board_id     uuid not null references brain.boards (id) on delete cascade,
  household_id uuid not null references core.households (id) on delete cascade,
  owner_id     uuid not null references auth.users (id) on delete cascade,
  number       integer not null,
  title        text not null check (char_length(title) between 1 and 160),
  details      text not null default '' check (char_length(details) <= 4000),
  kind         text not null default 'new' check (kind in ('new', 'fix', 'care')),
  col          text not null default 'backlog' check (col in ('backlog', 'todo', 'doing', 'testing', 'for_you', 'live')),
  -- Order inside a column, smallest on top.
  rank         double precision not null default 0,
  added_by     text not null default 'You' check (char_length(added_by) <= 60),
  -- Who holds it now (or finished it), and the thread or session they work in.
  agent        text check (char_length(agent) <= 60),
  agent_link   text check (agent_link is null or (agent_link ~ '^https://[^ ]+$' and char_length(agent_link) <= 400)),
  -- What they are doing this minute.
  note         text not null default '' check (char_length(note) <= 300),
  -- What was checked before it reached the person.
  checked      text not null default '' check (char_length(checked) <= 1000),
  -- Where the result is: a pull request, a page, a deploy.
  link         text check (link is null or (link ~ '^https://[^ ]+$' and char_length(link) <= 400)),
  sent_back    integer not null default 0,
  approved_at  timestamptz,
  approved_words text check (char_length(approved_words) <= 300),
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  ready_at     timestamptz,
  live_at      timestamptz,
  moved_at     timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (board_id, number),
  constraint held_while_open check (col not in ('doing', 'testing') or agent is not null),
  constraint checked_before_you check (col <> 'for_you' or checked <> ''),
  constraint approved_before_live check (col <> 'live' or approved_at is not null)
);
create index board_tasks_col on brain.board_tasks (board_id, col, rank);
-- One agent, one task: the database refuses the second one even if two calls race.
create unique index board_tasks_one_each on brain.board_tasks (owner_id, lower(agent)) where col in ('doing', 'testing');

create table brain.board_log (
  id       bigint generated always as identity primary key,
  task_id  uuid not null references brain.board_tasks (id) on delete cascade,
  at       timestamptz not null default now(),
  who      text not null check (char_length(who) <= 60),
  what     text not null check (char_length(what) <= 1200)
);
create index board_log_task on brain.board_log (task_id, id desc);

alter table brain.boards enable row level security;
alter table brain.board_tasks enable row level security;
alter table brain.board_log enable row level security;
create policy "see my household's boards" on brain.boards for select to authenticated using (core.is_member(household_id));
create policy "see my household's tasks" on brain.board_tasks for select to authenticated
  using (core.is_member(household_id));
create policy "see my household's task history" on brain.board_log for select to authenticated
  using (exists (select 1 from brain.board_tasks t where t.id = task_id and core.is_member(t.household_id)));
grant select on brain.boards, brain.board_tasks, brain.board_log to authenticated;
grant all on brain.boards, brain.board_tasks, brain.board_log to service_role;

create trigger ping_insert after insert on brain.board_tasks referencing new table as changed for each statement execute function brain.ping_owned();
create trigger ping_update after update on brain.board_tasks referencing new table as changed for each statement execute function brain.ping_owned();
create trigger ping_delete after delete on brain.board_tasks referencing old table as changed for each statement execute function brain.ping_owned();

create function brain.board_ref(b brain.boards, t brain.board_tasks) returns text
language sql immutable set search_path = '' as $$ select b.prefix || '-' || t.number $$;

create function brain.board_task_json(b brain.boards, t brain.board_tasks, with_log boolean default false) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ref', brain.board_ref(b, t), 'board', b.key, 'title', t.title, 'details', t.details, 'kind', t.kind,
    'col', t.col, 'added_by', t.added_by, 'agent', t.agent, 'agent_link', t.agent_link, 'note', t.note, 'checked', t.checked,
    'link', t.link, 'sent_back', t.sent_back, 'approved', t.approved_at is not null,
    'created_at', t.created_at, 'started_at', t.started_at, 'ready_at', t.ready_at, 'live_at', t.live_at, 'moved_at', t.moved_at, 'updated_at', t.updated_at)
    || case when with_log then jsonb_build_object('log', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'who', l.who, 'what', l.what) order by l.id desc)
         from (select * from brain.board_log l where l.task_id = t.id order by l.id desc limit 30) l), '[]')) else '{}' end
$$;

/*
 * Boards for the key's household: every open task, the last 12 that went live,
 * and the numbers behind the big screen. `only` narrows it to one board (its
 * key, or its repo) and adds each task's history.
 */
create function brain.key_boards(key_hash text, only_board text default null, tz text default 'America/Chicago') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me  uuid := brain.key_user(key_hash);
  hid uuid := brain.home_of(me);
  one text := nullif(lower(btrim(coalesce(only_board, ''))), '');
  today date := (now() at time zone tz)::date;
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'key', b.key, 'name', b.name, 'prefix', b.prefix, 'repo', b.repo, 'paused', b.paused,
      'tasks', coalesce((select jsonb_agg(brain.board_task_json(b, t, one is not null)
                  order by array_position(array['backlog','todo','doing','testing','for_you','live'], t.col), case when t.col = 'live' then -extract(epoch from t.live_at) else t.rank end)
                from brain.board_tasks t where t.board_id = b.id and (t.col <> 'live' or t.id in (
                  select x.id from brain.board_tasks x where x.board_id = b.id and x.col = 'live' order by x.live_at desc limit 12))), '[]'),
      'numbers', (select jsonb_build_object(
          'days', (select jsonb_agg((select count(*) from brain.board_tasks t where t.board_id = b.id and (t.live_at at time zone tz)::date = today - d) order by d desc) from generate_series(0, 6) d),
          'last_week', count(*) filter (where (t.live_at at time zone tz)::date between today - 13 and today - 7),
          'live', count(*) filter (where t.col = 'live'),
          'ready', count(*) filter (where t.ready_at is not null),
          'first_time', count(*) filter (where t.ready_at is not null and t.sent_back = 0),
          'hours', round((avg(extract(epoch from t.ready_at - t.started_at)) filter (where t.ready_at is not null and t.started_at is not null) / 3600)::numeric, 2))
        from brain.board_tasks t where t.board_id = b.id)
    ) order by b.name)
    from brain.boards b where b.household_id = hid and (one is null or b.key = one or lower(b.repo) = one)), '[]');
end $$;

/*
 * One step on a board, as the key's person. p.do says which:
 *   board    make or change a board: { board, name, prefix, repo, paused }
 *   add      { board, title, details, kind, by, start }      start (with the person's words) puts it in to do
 *   take     { board, agent, agent_link, ref? }              top of to do, or that one
 *   note     { ref, agent, note }                            what they are doing now
 *   test     { ref, agent, note }                            doing -> testing
 *   fix      { ref, agent, note }                            testing -> doing
 *   ready    { ref, agent, checked, link }                   testing -> for you
 *   release  { ref, agent, note }                            set it down, back to the top of to do
 *   approve  { ref, words, by }                              the person said yes
 *   put_back { ref, words, by }                              the person said no
 *   live     { ref, agent, link }                            approved -> live
 *   place    { ref, col: backlog|todo, before?, words?, by } order and planning
 *   edit     { ref, title, details, kind, by }   comment { ref, by, words }   delete { ref, by }
 * Returns the task as it now stands. A broken rule raises with a sentence that says what to do.
 */
create function brain.key_board_do(key_hash text, p jsonb) returns jsonb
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

  if act in ('take', 'note', 'test', 'fix', 'ready', 'release') and who is null then
    raise exception 'say which agent you are (agent): your thread''s title is a good name' using errcode = bad;
  end if;
  if act in ('note', 'test', 'fix', 'ready', 'release') then
    if t.col not in ('doing', 'testing') then raise exception '% is in %, so nobody is working on it; take it first', rf, replace(t.col, '_', ' ') using errcode = bad; end if;
    if lower(t.agent) <> lower(who) then raise exception '% belongs to % right now; take another task', rf, t.agent using errcode = bad; end if;
  end if;

  case act
  when 'add' then
    if coalesce((p ->> 'start')::boolean, false) and wd is null then raise exception 'only the person puts work in to do: give their words (words), or leave start out and it waits in the backlog' using errcode = bad; end if;
    if nullif(btrim(coalesce(p ->> 'title', '')), '') is null then raise exception 'a task needs a title' using errcode = bad; end if;
    -- The same open task twice is a retry, or two agents noticing one thing.
    select x.* into t from brain.board_tasks x where x.board_id = b.id and x.col <> 'live' and lower(x.title) = lower(left(btrim(p ->> 'title'), 160)) limit 1;
    if t.id is not null then return brain.board_task_json(b, t) || '{"already": true}'; end if;
    update brain.boards set last_number = last_number + 1, updated_at = now() where id = b.id returning * into b;
    insert into brain.board_tasks (board_id, household_id, owner_id, number, title, details, kind, col, added_by, rank)
    values (b.id, hid, me, b.last_number, left(btrim(p ->> 'title'), 160), left(coalesce(p ->> 'details', ''), 4000), coalesce(nullif(p ->> 'kind', ''), 'new'),
            case when coalesce((p ->> 'start')::boolean, false) then 'todo' else 'backlog' end, by_,
            coalesce((select max(x.rank) from brain.board_tasks x where x.board_id = b.id), 0) + 1)
    returning * into t;
    said := by_ || ' added it' || case when t.col = 'todo' then ' to to do: ' || wd else '' end;

  when 'take' then
    if b.paused then raise exception '% is paused, so its board hands out no work', b.name using errcode = bad; end if;
    select x.* into held from brain.board_tasks x where x.owner_id = me and lower(x.agent) = lower(who) and x.col in ('doing', 'testing');
    if held.id is not null then
      select x.* into hb from brain.boards x where x.id = held.board_id;
      if held.id = t.id then return brain.board_task_json(b, held) || '{"already": true}'; end if;
      raise exception '% still has % (%). Finish it or release it first', who, brain.board_ref(hb, held), held.title using errcode = bad;
    end if;
    if t.id is null then
      select x.* into t from brain.board_tasks x where x.board_id = b.id and x.col = 'todo' order by x.rank limit 1 for update skip locked;
      if t.id is null then return jsonb_build_object('none', true, 'board', b.key, 'name', b.name, 'backlog', (select count(*) from brain.board_tasks x where x.board_id = b.id and x.col = 'backlog')); end if;
    elsif t.col in ('doing', 'testing') then
      -- A day with no word means its agent is gone.
      if t.updated_at > now() - interval '24 hours' then raise exception '% belongs to %, who is on it now; take another task', rf, t.agent using errcode = bad; end if;
      insert into brain.board_log (task_id, who, what) values (t.id, who, t.agent || ' went quiet for a day, so ' || who || ' took over');
    elsif t.col = 'backlog' then
      raise exception '% is in the backlog. The person has to move it to to do first (board_answer place, with their words)', rf using errcode = bad;
    elsif t.col <> 'todo' then
      raise exception '% is already in %', rf, replace(t.col, '_', ' ') using errcode = bad;
    end if;
    -- The key's person owns what their agent holds, so "one agent, one task" is counted per person.
    update brain.board_tasks set col = 'doing', owner_id = me, agent = who, agent_link = nullif(p ->> 'agent_link', ''), note = nt,
      started_at = coalesce(started_at, now()), moved_at = now(), updated_at = now() where id = t.id returning * into t;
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
    update brain.board_tasks set col = 'todo', agent = null, agent_link = null, note = '', moved_at = now(), updated_at = now(),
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
    if coalesce(p ->> 'col', t.col) not in ('backlog', 'todo') then raise exception 'a task is only placed in backlog or todo; the rest follows the work' using errcode = bad; end if;
    if t.col = 'backlog' and p ->> 'col' = 'todo' and wd is null then raise exception 'only the person puts work in to do: give their words (words)' using errcode = bad; end if;
    if nullif(p ->> 'before', '') is not null then
      select x.rank into r from brain.board_tasks x where x.board_id = b.id and x.number = nullif(regexp_replace(p ->> 'before', '^.*-', ''), '')::integer;
      r := (r + coalesce((select max(x.rank) from brain.board_tasks x where x.board_id = b.id and x.rank < r and x.id <> t.id), r - 2)) / 2;
    end if;
    if r is null then r := coalesce((select max(x.rank) from brain.board_tasks x where x.board_id = b.id), 0) + 1; end if;
    said := case when t.col <> coalesce(p ->> 'col', t.col) then by_ || ' moved it to ' || case p ->> 'col' when 'todo' then 'to do' else 'the backlog' end || coalesce(': ' || wd, '') end;
    update brain.board_tasks set col = coalesce(p ->> 'col', col), rank = r, moved_at = case when said is null then moved_at else now() end, updated_at = now() where id = t.id returning * into t;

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

revoke execute on function brain.board_ref(brain.boards, brain.board_tasks), brain.board_task_json(brain.boards, brain.board_tasks, boolean),
  brain.key_boards(text, text, text), brain.key_board_do(text, jsonb) from public, anon, authenticated;
grant execute on function brain.board_ref(brain.boards, brain.board_tasks), brain.board_task_json(brain.boards, brain.board_tasks, boolean),
  brain.key_boards(text, text, text), brain.key_board_do(text, jsonb) to service_role;
