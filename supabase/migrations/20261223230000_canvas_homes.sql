/*
 * Live Canvas: limits in tokens, looking back over days, and a home on the web for every new app.
 *
 * Each app that is made on the canvas gets its own repository, its own hosting project and its own
 * address. The address shows the app in its owner's Hive, and what the app remembers is kept here
 * behind a key that only that app holds.
 */
alter table canvas.apps
  add column limit_tokens bigint not null default 20000000 check (limit_tokens between 0 and 2000000000),
  add column tokens       bigint not null default 0,
  add column tokens_month date,
  add column site         text check (site ~ '^https://[a-z0-9][a-z0-9-]*\.(flyingdoublemranch\.com|vercel\.app)$'),
  add column hosting      jsonb check (pg_column_size(hosting) <= 2000),
  add column store_hash   text unique,
  add column device_runs  integer not null default 0,
  add column device_month date;
alter table canvas.keys drop constraint keys_kind_check;
alter table canvas.keys add constraint keys_kind_check check (kind in ('ai', 'github', 'vercel', 'cloudflare'));

create function canvas.this_month() returns date language sql stable set search_path = '' as $$
  select date_trunc('month', now() at time zone 'America/Chicago')::date
$$;

create or replace function canvas.app_json(a canvas.apps) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'owner', a.owner_id, 'name', a.name, 'about', a.about, 'repo', a.repo, 'board', a.board, 'limit', a.limit_usd, 'spent', round(a.spent_usd, 2),
    'limit_tokens', a.limit_tokens, 'tokens', case when a.tokens_month = canvas.this_month() then a.tokens else 0 end, 'site', a.site,
    'for_you', a.for_you, 'awake', coalesce(a.seen_at > now() - interval '2 minutes', false), 'created_at', a.created_at)
$$;

-- ---- what a made app remembers ------------------------------------------------------------
create table canvas.records (
  n      bigint generated always as identity,
  app_id uuid not null references canvas.apps (id) on delete cascade,
  list   text not null check (list ~ '^[a-z0-9-]{1,60}$'),
  id     uuid not null default gen_random_uuid(),
  data   jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 64000),
  at     timestamptz not null default now(),
  primary key (app_id, id)
);
create index canvas_records_list on canvas.records (app_id, list, n);
alter table canvas.records enable row level security;

/* A made app reads and writes its own lists: list, add, change, remove. */
create function core.canvas_store(store_hash text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  a   canvas.apps;
  r   canvas.records;
  act text := p ->> 'do';
  bad constant text := 'invalid_parameter_value';
begin
  select x.* into a from canvas.apps x where x.store_hash = canvas_store.store_hash;
  if a.id is null then raise exception 'This app is not on the canvas any more.' using errcode = 'insufficient_privilege'; end if;
  if coalesce(p ->> 'list', '') !~ '^[a-z0-9-]{1,60}$' then raise exception 'A list name is small letters, numbers and dashes' using errcode = bad; end if;
  if act = 'list' then
    return coalesce((select jsonb_agg(x.data || jsonb_build_object('id', x.id, 'at', x.at) order by x.n) from canvas.records x where x.app_id = a.id and x.list = p ->> 'list'), '[]');
  end if;
  if act in ('add', 'change') and (jsonb_typeof(p -> 'data') is distinct from 'object' or octet_length((p -> 'data')::text) > 60000) then raise exception 'That is too much for one record' using errcode = bad; end if;
  if act = 'add' then
    -- One app at a time, so two visitors at once cannot slip past the limit.
    perform pg_advisory_xact_lock(hashtextextended(a.id::text, 7));
    if (select count(*) from canvas.records x where x.app_id = a.id) >= 5000 then raise exception 'This app is full. Remove something first' using errcode = bad; end if;
    insert into canvas.records (app_id, list, data) values (a.id, p ->> 'list', (p -> 'data') - 'id' - 'at') returning * into r;
  elsif act = 'change' then
    update canvas.records x set data = x.data || ((p -> 'data') - 'id' - 'at') where x.app_id = a.id and x.list = p ->> 'list' and x.id::text = p ->> 'id' returning x.* into r;
    if r.id is null then return 'null'; end if;
  elsif act = 'remove' then
    delete from canvas.records x where x.app_id = a.id and x.list = p ->> 'list' and x.id::text = p ->> 'id' returning x.* into r;
    return to_jsonb(r.id is not null);
  else raise exception 'Unknown step.' using errcode = bad;
  end if;
  return r.data || jsonb_build_object('id', r.id, 'at', r.at);
end $$;

-- ---- the person and the app's computer -----------------------------------------------------
do $$
declare d text;
begin
  -- The person also sets a limit in tokens.
  d := pg_get_functiondef('core.canvas_do(jsonb)'::regprocedure);
  if position('limit_usd = coalesce((p ->> ''limit'')::numeric, limit_usd),' in d) = 0 then raise exception 'canvas_do is not as expected'; end if;
  execute replace(d, 'limit_usd = coalesce((p ->> ''limit'')::numeric, limit_usd),', 'limit_usd = coalesce((p ->> ''limit'')::numeric, limit_usd), limit_tokens = coalesce((p ->> ''limit_tokens'')::bigint, limit_tokens),');
end $$;

/* What one app's computer does: app, spend, seen, board, home (its address), devices (one run on real systems). */
create or replace function core.canvas_engine(token_hash text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  a   canvas.apps;
  act text := p ->> 'do';
  b   jsonb := coalesce(p -> 'board', '{}');
  m   date := canvas.this_month();
  n   integer;
begin
  select x.* into a from canvas.apps x where x.token_hash = canvas_engine.token_hash and x.archived_at is null;
  if a.id is null then raise exception 'This app is not on the canvas any more.' using errcode = 'insufficient_privilege'; end if;
  if act = 'app' then
    return canvas.app_json(a) || jsonb_build_object('may_push', coalesce(a.push_until > now(), false), 'hosting', a.hosting,
      'keys', coalesce((select jsonb_object_agg(k.kind, k.sealed) from canvas.keys k where k.owner_id = a.owner_id), '{}'));
  elsif act = 'spend' then
    update canvas.apps x set spent_usd = x.spent_usd + greatest(0, (p ->> 'usd')::numeric),
      tokens = case when x.tokens_month = m then x.tokens else 0 end + greatest(0, coalesce((p ->> 'tokens')::bigint, 0)), tokens_month = m
    where x.id = a.id returning x.* into a;
    return jsonb_build_object('spent', a.spent_usd, 'limit', a.limit_usd, 'tokens', a.tokens, 'limit_tokens', a.limit_tokens);
  elsif act = 'seen' then
    update canvas.apps x set seen_at = now(), for_you = greatest(0, coalesce((p ->> 'for_you')::integer, x.for_you)) where x.id = a.id;
    return '{"ok": true}';
  elsif act in ('home', 'devices') and coalesce(a.push_until > now(), false) is false then
    raise exception 'That only happens after the person presses Deploy.' using errcode = 'insufficient_privilege';
  elsif act = 'home' then
    update canvas.apps x set site = coalesce(p ->> 'site', x.site), hosting = coalesce(p -> 'hosting', x.hosting), store_hash = coalesce(p ->> 'store', x.store_hash) where x.id = a.id returning x.* into a;
    return canvas.app_json(a);
  elsif act = 'devices' then
    -- The free minutes are shared by all of a person's apps.
    perform pg_advisory_xact_lock(hashtextextended(a.owner_id::text, 8));
    -- A run that never started is given back.
    if (p ->> 'back')::boolean then
      update canvas.apps x set device_runs = greatest(0, x.device_runs - 1) where x.id = a.id and x.device_month = m;
      return '{"ok": true}';
    end if;
    select coalesce(sum(x.device_runs), 0) into n from canvas.apps x where x.owner_id = a.owner_id and x.device_month = m;
    if n >= 12 then raise exception 'The free runs on real phones and computers are used up until next month.' using errcode = 'invalid_parameter_value'; end if;
    update canvas.apps x set device_runs = case when x.device_month = m then x.device_runs else 0 end + 1, device_month = m, push_until = now() + interval '45 minutes' where x.id = a.id; -- real systems take a while
    return jsonb_build_object('left', 11 - n);
  elsif act = 'board' then
    if b ->> 'do' = 'list' then return coalesce(brain.key_boards(a.board_key, a.board) -> 0, '{"tasks": []}'); end if;
    if b ->> 'do' = 'board' then raise exception 'The board itself is not changed from here.' using errcode = 'insufficient_privilege'; end if;
    -- A task's number names its board. This app only reaches its own.
    if nullif(b ->> 'ref', '') is not null and not exists (select 1 from brain.boards x where x.household_id = brain.home_of(a.owner_id) and x.key = a.board and x.prefix = upper(split_part(b ->> 'ref', '-', 1))) then
      raise exception 'That task is on another board.' using errcode = 'insufficient_privilege';
    end if;
    return brain.key_board_do(a.board_key, b || jsonb_build_object('board', a.board));
  end if;
  raise exception 'Unknown step.' using errcode = 'invalid_parameter_value';
end $$;

/* The signed-in person's made apps that have an address, for their Hive. */
create function core.canvas_home() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'about', left(a.about, 160), 'url', a.site) order by a.created_at), '[]')
  from canvas.apps a where a.owner_id = auth.uid() and a.archived_at is null and a.site is not null and not core.is_screen()
$$;

-- ---- looking back --------------------------------------------------------------------------
-- Every line in a task's history also keeps where the task stood after it, so a past day can be shown again.
alter table brain.board_log add column col text, add column agent text;
create function brain.log_where() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select t.col, t.agent into new.col, new.agent from brain.board_tasks t where t.id = new.task_id;
  return new;
end $$;
create trigger log_where before insert on brain.board_log for each row execute function brain.log_where();
update brain.board_log set col = case
  when what like 'Went live%' or what like '%so this is live' then 'live'
  when what like 'Put back%' or what like '%set it down%' or what like '%added it%' or what like '%back to the backlog%' then 'backlog'
  when what like '%claimed it' then 'todo'
  when what like '%started it' or what like 'The test found something%' or what like '%took over' then 'doing'
  when what like '%is trying it out%' then 'testing'
  when what like 'Approved:%' or what like '%finished it. Checked:%' then 'for_you' end;
create index board_log_at on brain.board_log (at);

/* The last `days` days on the person's own app boards: each task, and what happened to it. */
create function core.canvas_history(days integer default 7) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me  uuid := auth.uid();
  beg timestamptz := now() - make_interval(days => least(greatest(coalesce(days, 7), 1), 30));
begin
  if me is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) or core.is_screen() then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  return (
    with t as (
      select a.id as app, x.id, b.prefix || '-' || x.number as ref, x.title, x.kind, x.created_at
      from canvas.apps a join brain.boards b on b.household_id = brain.home_of(me) and b.key = a.board join brain.board_tasks x on x.board_id = b.id
      where a.owner_id = me and a.archived_at is null and (x.col <> 'live' or x.live_at > beg)
    ), e as (
      (select l.*, t.app, t.ref from t join brain.board_log l on l.task_id = t.id where l.at > beg order by l.id desc limit 3000)
      union all
      -- Where each task stood when the time shown begins.
      select l.*, t.app, t.ref from t cross join lateral (select y.* from brain.board_log y where y.task_id = t.id and y.at <= beg and y.col is not null order by y.id desc limit 1) l
    )
    select jsonb_build_object('from', beg,
      'tasks', coalesce((select jsonb_agg(jsonb_build_object('app', t.app, 'ref', t.ref, 'title', t.title, 'kind', t.kind)) from t), '[]'),
      'events', coalesce((select jsonb_agg(jsonb_build_object('app', e.app, 'ref', e.ref, 'at', e.at, 'who', e.who, 'what', left(e.what, 240), 'col', e.col, 'agent', e.agent) order by e.id) from e), '[]')));
end $$;

revoke all on function canvas.this_month() from public, anon, authenticated;
revoke all on function brain.log_where() from public, anon, authenticated;
revoke all on function core.canvas_store(text, jsonb) from public;
revoke all on function core.canvas_home() from public, anon;
revoke all on function core.canvas_history(integer) from public, anon;
grant execute on function core.canvas_store(text, jsonb) to anon, authenticated;
grant execute on function core.canvas_home() to authenticated;
grant execute on function core.canvas_history(integer) to authenticated;
