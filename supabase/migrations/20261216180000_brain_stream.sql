/*
 * The brain's live stream: what each Claude session is doing step by step.
 *
 * Every tool a session runs, every line it says between tools and (where
 * Claude Code writes it down) its reasoning arrive here, a few seconds after
 * they happen, so Eli can watch any thread work from Brain's Live view.
 *
 * Kept apart from brain.events on purpose: events are the few things that
 * decide whose move it is (and Brain reads two weeks of them at once); the
 * stream is hundreds of rows an hour per busy session. Owner only (never the
 * household's, never the TV), cleaned of secrets and emails on the way in,
 * and deleted after three days.
 */

create table brain.stream (
  id        bigint generated always as identity primary key,
  node_id   uuid not null references brain.nodes (id) on delete cascade,
  owner_id  uuid not null references auth.users (id) on delete cascade,
  at        timestamptz not null default now(),
  -- prompt: what the person asked. thought: reasoning. text: what Claude said
  -- between tools. tool: a tool call, in a few words.
  kind      text not null check (kind in ('prompt', 'thought', 'text', 'tool')),
  tool      text check (char_length(tool) <= 80),
  body      text not null check (char_length(body) between 1 and 4000),
  -- The transcript entry it came from, so a retried report adds nothing twice.
  uid       text check (char_length(uid) <= 120),
  unique (node_id, uid)
);
create index stream_node on brain.stream (node_id, id desc);
create index stream_at on brain.stream (at);

alter table brain.stream enable row level security;
create policy "stream owner" on brain.stream for select to authenticated using (owner_id = auth.uid());
revoke all on brain.stream from anon, authenticated;
grant select on brain.stream to authenticated;
grant all on brain.stream to service_role;

/*
 * Add a batch of steps to a session. p = { session: 'session:<id>',
 * items: [{ at?, kind, tool?, body, uid? }] }, at most 60 items. The session
 * must already have reported (its SessionStart does); an unknown one adds
 * nothing. Returns { ok, added }.
 */
create function brain.report_stream(key_hash text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid;
  nid  uuid;
  item jsonb;
  n    integer := 0;
  b    text;
  t    timestamptz;
begin
  select t2.user_id into me from core.api_tokens t2
  where t2.hash = key_hash and t2.app = 'brain' and t2.revoked_at is null;
  if me is null then
    raise exception 'unknown or revoked brain key' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' or coalesce(p ->> 'session', '') = '' then
    raise exception 'session and items are required' using errcode = 'invalid_parameter_value';
  end if;

  select nd.id into nid from brain.nodes nd
  where nd.owner_id = me and nd.key = left(p ->> 'session', 300) and nd.kind in ('session', 'chat', 'thread')
  order by nd.last_seen_at desc limit 1;
  if nid is null then return jsonb_build_object('ok', true, 'added', 0); end if;

  for item in select value from jsonb_array_elements(p -> 'items') with ordinality where ordinality <= 60 loop
    continue when item ->> 'kind' not in ('prompt', 'thought', 'text', 'tool');
    b := brain.clip(item ->> 'body', 4000);
    continue when b is null;
    t := case when (item ->> 'at') ~ '^\d{4}-\d\d-\d\dT' then least((item ->> 'at')::timestamptz, now()) else now() end;
    insert into brain.stream (node_id, owner_id, at, kind, tool, body, uid)
    values (nid, me, greatest(t, now() - interval '1 day'), item ->> 'kind', brain.clip(item ->> 'tool', 80), b, left(item ->> 'uid', 120))
    on conflict (node_id, uid) do nothing;
    if found then n := n + 1; end if;
  end loop;
  -- A session streaming is a session working: keep it from being marked idle
  -- (at most every two minutes, so a busy stream doesn't ping every screen).
  if n > 0 then
    update brain.nodes set last_seen_at = now()
    where id = nid and status = 'working' and last_seen_at < now() - interval '2 minutes';
  end if;
  return jsonb_build_object('ok', true, 'added', n);
end $$;

revoke execute on function brain.report_stream(text, jsonb) from public, anon, authenticated;
grant execute on function brain.report_stream(text, jsonb) to service_role;

/* The stream is a few days long; older steps are not worth the disk. */
create function brain.trim_stream() returns integer
language sql security definer set search_path = '' as $$
  with gone as (delete from brain.stream where at < now() - interval '3 days' returning 1)
  select count(*)::integer from gone
$$;
revoke execute on function brain.trim_stream() from public, anon, authenticated;
grant execute on function brain.trim_stream() to service_role;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('brain-trim-stream', '17 * * * *', 'select brain.trim_stream()');
  end if;
end $$;

/*
 * A step arriving pings its owner's own channel, so Brain's Live view shows
 * it within a second (the same idea as 20261203070000_brain_pings.sql):
 * 'brain-stream:<user>', event 'stream', empty. Only that person may hear it.
 */
create function brain.ping_stream() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  for u in select distinct owner_id from changed loop
    perform realtime.send('{}'::jsonb, 'stream', 'brain-stream:' || u, true);
  end loop;
  return null;
exception when others then raise warning 'stream ping: %', sqlerrm; return null;
end $$;
revoke all on function brain.ping_stream() from public, anon, authenticated;
create trigger ping_insert after insert on brain.stream referencing new table as changed for each statement execute function brain.ping_stream();

create or replace function core.can_hear_brain(topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when topic ~ '^brain:[0-9a-f-]{36}$' then core.is_member(split_part(topic, ':', 2)::uuid)
    when topic ~ '^brain-msg:[0-9a-f-]{36}$' then split_part(topic, ':', 2) = auth.uid()::text
    when topic ~ '^brain-stream:[0-9a-f-]{36}$' then split_part(topic, ':', 2) = auth.uid()::text
    else false
  end;
$$;
