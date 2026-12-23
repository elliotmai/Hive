/*
 * Live Canvas: a person's apps, their locked keys and what each app has spent on AI.
 *
 * Nothing here is readable directly. The person goes through core.canvas_do as themselves; the
 * computer that runs one app goes through core.canvas_engine with that app's own token (only its
 * hash is kept). Keys arrive already locked by the canvas site; this database cannot open them.
 */
create schema if not exists canvas;
revoke all on schema canvas from public, anon, authenticated;

create table canvas.apps (
  id          uuid primary key,
  owner_id    uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  about       text not null default '' check (char_length(about) <= 2000),
  repo        text check (repo ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
  board       text not null,
  token_hash  text not null unique,
  board_key   text not null unique,
  limit_usd   numeric(10, 2) not null default 10 check (limit_usd between 0 and 1000),
  spent_usd   numeric(12, 6) not null default 0,
  for_you     integer not null default 0,
  seen_at     timestamptz,
  push_until  timestamptz,
  archived_at timestamptz,
  created_at  timestamptz not null default now()
);
create index canvas_apps_owner on canvas.apps (owner_id) where archived_at is null;

create table canvas.keys (
  owner_id   uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('ai', 'github')),
  sealed     text not null check (char_length(sealed) <= 2000),
  hint       text not null check (char_length(hint) <= 8),
  created_at timestamptz not null default now(),
  primary key (owner_id, kind)
);
alter table canvas.apps enable row level security;
alter table canvas.keys enable row level security;

create function canvas.app_json(a canvas.apps) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'owner', a.owner_id, 'name', a.name, 'about', a.about, 'repo', a.repo, 'board', a.board, 'limit', a.limit_usd, 'spent', round(a.spent_usd, 2),
    'for_you', a.for_you, 'awake', coalesce(a.seen_at > now() - interval '2 minutes', false), 'created_at', a.created_at)
$$;

/* What the signed-in person does: list, add, change, set_key, drop_key, key. */
create function core.canvas_do(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me  uuid := auth.uid();
  act text := p ->> 'do';
  a   canvas.apps;
  hid uuid;
  pre text;
  bk  text;
  n   integer := 0;
begin
  if me is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) or core.is_screen() then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;

  if act = 'list' then
    return jsonb_build_object(
      'apps', coalesce((select jsonb_agg(canvas.app_json(x) order by x.created_at desc) from canvas.apps x where x.owner_id = me and x.archived_at is null), '[]'),
      'account', coalesce((select jsonb_object_agg(k.kind, k.hint) from canvas.keys k where k.owner_id = me), '{}'));

  elsif act = 'add' then
    hid := brain.home_of(me);
    if hid is null then raise exception 'Join a household in Hive first.' using errcode = 'invalid_parameter_value'; end if;
    if (select count(*) from canvas.apps x where x.owner_id = me and x.archived_at is null) >= 50 then raise exception 'That is 50 apps. Put one away first.' using errcode = 'invalid_parameter_value'; end if;
    if p ->> 'repo' is not null then
      select x.* into a from canvas.apps x where x.owner_id = me and lower(x.repo) = lower(p ->> 'repo');
      if found then
        update canvas.apps set archived_at = null where id = a.id returning * into a;
        return canvas.app_json(a);
      end if;
      select b.key into bk from brain.boards b where b.household_id = hid and lower(b.repo) = lower(p ->> 'repo');
    end if;
    insert into canvas.apps (id, owner_id, name, about, repo, board, token_hash, board_key)
    values ((p ->> 'id')::uuid, me, left(btrim(p ->> 'name'), 60), left(coalesce(p ->> 'about', ''), 2000), p ->> 'repo', '', p ->> 'hash', encode(extensions.gen_random_bytes(32), 'hex'))
    returning * into a;
    -- The app takes part in the household's boards through a key of its own that nobody holds.
    insert into core.api_tokens (hash, user_id, app, label) values (a.board_key, me, 'brain', left('Live Canvas: ' || a.name, 60));
    if bk is null then
      bk := btrim(left(regexp_replace(lower(coalesce(split_part(a.repo, '/', 2), a.name)), '[^a-z0-9]+', '-', 'g'), 30), '-');
      if bk = '' then bk := 'app'; end if;
      if exists (select 1 from brain.boards b where b.household_id = hid and b.key = bk) then bk := bk || '-' || left(a.id::text, 4); end if;
      -- Two or three letters from the name; more tries when another board has them.
      pre := upper(left(regexp_replace(bk, '[^a-z]', '', 'g') || 'xx', 3));
      while exists (select 1 from brain.boards b where b.household_id = hid and b.prefix = pre) loop
        pre := upper(left(regexp_replace(bk, '[^a-z]', '', 'g') || 'xx', 2)) || chr(65 + n);
        n := n + 1;
        if n > 26 then raise exception 'No free letters for this board. Try another name.' using errcode = 'invalid_parameter_value'; end if;
      end loop;
      perform brain.key_board_do(a.board_key, jsonb_build_object('do', 'board', 'board', bk, 'name', a.name, 'prefix', pre, 'repo', a.repo));
    end if;
    update canvas.apps set board = bk where id = a.id returning * into a;
    return canvas.app_json(a);

  elsif act = 'set_key' then
    insert into canvas.keys (owner_id, kind, sealed, hint) values (me, p ->> 'kind', p ->> 'sealed', p ->> 'hint')
    on conflict (owner_id, kind) do update set sealed = excluded.sealed, hint = excluded.hint, created_at = now();
    return '{"ok": true}';
  elsif act = 'drop_key' then
    delete from canvas.keys k where k.owner_id = me and k.kind = p ->> 'kind';
    return '{"ok": true}';
  elsif act = 'key' then
    return jsonb_build_object('sealed', (select k.sealed from canvas.keys k where k.owner_id = me and k.kind = p ->> 'kind'));
  end if;

  select x.* into a from canvas.apps x where x.id = (p ->> 'id')::uuid and x.owner_id = me for update;
  if a.id is null then raise exception 'There is no such app.' using errcode = 'no_data_found'; end if;
  if act = 'get' then return canvas.app_json(a); end if;
  if act = 'change' then
    update canvas.apps set
      name = coalesce(left(nullif(btrim(p ->> 'name'), ''), 60), name),
      limit_usd = coalesce((p ->> 'limit')::numeric, limit_usd),
      repo = coalesce(p ->> 'repo', repo),
      token_hash = coalesce(p ->> 'hash', token_hash),
      archived_at = case when p ? 'archived' then case when (p ->> 'archived')::boolean then now() end else archived_at end,
      -- Saving code to GitHub is only open for a while after the person presses the button.
      push_until = case when p ? 'push' then now() + interval '20 minutes' else push_until end
    where id = a.id returning * into a;
    if p ? 'repo' then perform brain.key_board_do(a.board_key, jsonb_build_object('do', 'board', 'board', a.board, 'repo', a.repo, 'prefix', (select b.prefix from brain.boards b where b.household_id = brain.home_of(me) and b.key = a.board))); end if;
    return canvas.app_json(a);
  end if;
  raise exception 'Unknown step.' using errcode = 'invalid_parameter_value';
end $$;

/* What one app's computer does: app, spend, seen, board. */
create function core.canvas_engine(token_hash text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  a   canvas.apps;
  act text := p ->> 'do';
  b   jsonb := coalesce(p -> 'board', '{}');
begin
  select x.* into a from canvas.apps x where x.token_hash = canvas_engine.token_hash and x.archived_at is null;
  if a.id is null then raise exception 'This app is not on the canvas any more.' using errcode = 'insufficient_privilege'; end if;
  if act = 'app' then
    return canvas.app_json(a) || jsonb_build_object('may_push', coalesce(a.push_until > now(), false),
      'keys', coalesce((select jsonb_object_agg(k.kind, k.sealed) from canvas.keys k where k.owner_id = a.owner_id), '{}'));
  elsif act = 'spend' then
    update canvas.apps x set spent_usd = x.spent_usd + greatest(0, (p ->> 'usd')::numeric) where x.id = a.id returning x.* into a;
    return jsonb_build_object('spent', a.spent_usd, 'limit', a.limit_usd);
  elsif act = 'seen' then
    update canvas.apps x set seen_at = now(), for_you = greatest(0, coalesce((p ->> 'for_you')::integer, x.for_you)) where x.id = a.id;
    return '{"ok": true}';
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

revoke all on function canvas.app_json(canvas.apps) from public, anon, authenticated;
revoke all on function core.canvas_do(jsonb) from public, anon;
revoke all on function core.canvas_engine(text, jsonb) from public;
grant execute on function core.canvas_do(jsonb) to authenticated;
grant execute on function core.canvas_engine(text, jsonb) to anon, authenticated;
