-- Wren tidies its bench when it sleeps: duplicate ideas are merged and stale or finished ones are retired, never deleted.
-- A retired card keeps its text, gets the reason it was retired and, when it was folded into another card, that card's key.
-- Undo one card: workshop_post it with status 'brainstorming' (the reason fields clear themselves).

alter table brain.workshop add column if not exists retired_why text check (retired_why is null or char_length(retired_why) <= 600);
alter table brain.workshop add column if not exists merged_into text check (merged_into is null or char_length(merged_into) <= 80);
alter table brain.workshop drop constraint if exists workshop_status_check;
alter table brain.workshop add constraint workshop_status_check
  check (status in ('brainstorming', 'prototyping', 'parked', 'shipped', 'retired'));

create or replace function brain.key_workshop_post(key_hash text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me   uuid := brain.key_user(key_hash);
  hid  uuid := brain.home_of(me);
  k    text := lower(btrim(coalesce(p ->> 'key', '')));
  ttl  text := nullif(btrim(coalesce(p ->> 'title', '')), '');
  st   text := nullif(p ->> 'status', '');
  rwhy text := left(nullif(btrim(coalesce(p ->> 'retired_why', '')), ''), 600);
  minto text := left(nullif(lower(btrim(coalesce(p ->> 'merged_into', ''))), ''), 80);
  row_ brain.workshop;
  was  brain.workshop;
  new_status text;
  new_why text;
  new_into text;
begin
  if hid is null then raise exception 'join a household first' using errcode = 'invalid_parameter_value'; end if;
  if k !~ '^[a-z0-9][a-z0-9._-]{0,79}$' then
    raise exception 'key must be short lowercase words, like tv-night-mode' using errcode = 'invalid_parameter_value';
  end if;
  if st is not null and st not in ('brainstorming', 'prototyping', 'parked', 'shipped', 'retired') then
    raise exception 'status must be brainstorming, prototyping, parked, shipped or retired' using errcode = 'invalid_parameter_value';
  end if;
  if p ? 'link' and nullif(p ->> 'link', '') is not null and (p ->> 'link') !~ '^https://[^ ]+$' then
    raise exception 'link must be an https address' using errcode = 'invalid_parameter_value';
  end if;

  select * into was from brain.workshop w where w.household_id = hid and w.key = k;
  if was.id is null then
    if ttl is null then raise exception 'a new idea needs a title' using errcode = 'invalid_parameter_value'; end if;
    insert into brain.workshop (household_id, owner_id, key, title, pitch, status, link, by_whom, retired_why, merged_into)
    values (hid, me, k, left(ttl, 120), left(coalesce(p ->> 'pitch', ''), 400), coalesce(st, 'brainstorming'),
            nullif(p ->> 'link', ''), left(nullif(btrim(coalesce(p ->> 'by', '')), ''), 80),
            case when coalesce(st, 'brainstorming') = 'retired' then rwhy end, case when coalesce(st, 'brainstorming') = 'retired' then minto end)
    returning * into row_;
    return jsonb_build_object('id', row_.id, 'key', k, 'created', true, 'saved', true);
  end if;

  new_status := coalesce(st, was.status);
  -- Leaving retired clears why it was retired; staying retired keeps the reason unless a new one is given.
  new_why  := case when new_status <> 'retired' then null when p ? 'retired_why' then rwhy else was.retired_why end;
  new_into := case when new_status <> 'retired' then null when p ? 'merged_into' then minto else was.merged_into end;

  update brain.workshop w set
    title = coalesce(left(ttl, 120), w.title),
    pitch = case when p ? 'pitch' then left(coalesce(p ->> 'pitch', ''), 400) else w.pitch end,
    status = new_status,
    link = case when p ? 'link' then nullif(p ->> 'link', '') else w.link end,
    by_whom = case when p ? 'by' then left(nullif(btrim(coalesce(p ->> 'by', '')), ''), 80) else w.by_whom end,
    retired_why = new_why,
    merged_into = new_into
  where w.id = was.id
    and (w.title, w.pitch, w.status, w.link, w.by_whom, w.retired_why, w.merged_into) is distinct from (
      coalesce(left(ttl, 120), w.title),
      case when p ? 'pitch' then left(coalesce(p ->> 'pitch', ''), 400) else w.pitch end,
      new_status,
      case when p ? 'link' then nullif(p ->> 'link', '') else w.link end,
      case when p ? 'by' then left(nullif(btrim(coalesce(p ->> 'by', '')), ''), 80) else w.by_whom end,
      new_why, new_into)
  returning * into row_;
  if row_.id is null then
    return jsonb_build_object('id', was.id, 'key', k, 'created', false, 'saved', false);
  end if;
  update brain.workshop set updated_at = now() where id = was.id;
  return jsonb_build_object('id', was.id, 'key', k, 'created', false, 'saved', true);
end $$;

-- The household's ideas for the connector: live ones newest change first, retired ones after them (so the bench stays readable
-- and Wren can still see what it let go of and not post it again).
drop function if exists brain.key_workshop(text, integer);
create function brain.key_workshop(key_hash text, max_rows integer default 40)
returns table (id uuid, key text, title text, pitch text, status text, link text, by_whom text,
               reaction text, reacted_at timestamptz, created_at timestamptz, updated_at timestamptz,
               retired_why text, merged_into text)
language plpgsql volatile security definer set search_path = '' as $$
declare
  me  uuid := brain.key_user(key_hash);
  hid uuid := brain.home_of(me);
begin
  return query
  select w.id, w.key, w.title, w.pitch, w.status, w.link, w.by_whom, w.reaction, w.reacted_at, w.created_at, w.updated_at, w.retired_why, w.merged_into
  from brain.workshop w
  where w.household_id = hid
  order by (w.status = 'retired'), w.updated_at desc
  limit least(greatest(coalesce(max_rows, 40), 1), 100);
end $$;

revoke execute on function brain.key_workshop_post(text, jsonb), brain.key_workshop(text, integer) from public, anon, authenticated;
grant execute on function brain.key_workshop_post(text, jsonb), brain.key_workshop(text, integer) to service_role;
