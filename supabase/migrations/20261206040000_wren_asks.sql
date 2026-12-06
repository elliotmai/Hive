/*
 * Wren's asks. Wants that need Eli become requests on an Asks page; he can answer, say he did it, or ignore it.
 *  - workshop_log learns two kinds: ask (Wren logs a new request) and reply (the household answers one).
 *  - brain.workshop_reply: the signed-in person's answer to an ask (text, and whether they did the thing). A screen only looks.
 *  - brain.key_workshop_replies: Wren reads the replies since a time through the connector (wren_replies).
 * Widening a check and adding two functions; existing rows and signatures are unchanged.
 */
alter table brain.workshop_log drop constraint workshop_log_kind_check;
alter table brain.workshop_log add constraint workshop_log_kind_check
  check (kind in ('thought', 'action', 'study', 'journal', 'note', 'system', 'decision', 'sleep', 'want', 'look', 'script', 'ask', 'reply'));

create or replace function brain.key_workshop_log(key_hash text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me   uuid := brain.key_user(key_hash);
  hid  uuid := brain.home_of(me);
  e    jsonb;
  n    integer := 0;
  skip integer := 0;
  got  integer;
  k    text;
  txt  text;
  ts   timestamptz;
begin
  if hid is null then raise exception 'join a household first' using errcode = 'invalid_parameter_value'; end if;
  if jsonb_typeof(p -> 'entries') is distinct from 'array' or jsonb_array_length(p -> 'entries') not between 1 and 50 then
    raise exception 'entries must be a list of 1 to 50' using errcode = 'invalid_parameter_value';
  end if;
  for e in select * from jsonb_array_elements(p -> 'entries') loop
    k := coalesce(e ->> 'kind', 'note');
    if k not in ('thought', 'action', 'study', 'journal', 'note', 'system', 'decision', 'sleep', 'want', 'look', 'script', 'ask') then
      raise exception 'kind must be thought, action, study, journal, note, system, decision, sleep, want, look, script or ask' using errcode = 'invalid_parameter_value';
    end if;
    txt := brain.clip_body(e ->> 'text', 4000);
    if txt is null then raise exception 'each entry needs text' using errcode = 'invalid_parameter_value'; end if;
    ts := coalesce(nullif(e ->> 'at', '')::timestamptz, now());
    if ts > now() + interval '5 minutes' then ts := now(); end if;
    insert into brain.workshop_log (household_id, owner_id, at, kind, text, cost, ref, dedupe, detail)
    values (hid, me, ts, k, txt, nullif(e ->> 'cost', '')::numeric, brain.clip(e ->> 'ref', 200), brain.clip(e ->> 'dedupe', 120),
            case when jsonb_typeof(e -> 'detail') = 'object' then e -> 'detail' else '{}' end)
    on conflict (household_id, dedupe) where dedupe is not null do nothing;
    get diagnostics got = row_count;
    n := n + got; skip := skip + (1 - got);
  end loop;
  return jsonb_build_object('saved', n, 'skipped', skip);
end $$;

create function brain.workshop_reply(ref_ text, body_ text, did_ boolean default false) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); hid uuid := brain.home_of(auth.uid()); txt text;
begin
  if me is null or hid is null then raise exception 'sign in first' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from core.household_members m where m.household_id = hid and m.user_id = me and m.role <> 'screen') then
    raise exception 'a screen only looks' using errcode = 'insufficient_privilege';
  end if;
  txt := brain.clip_body(coalesce(nullif(btrim(body_), ''), case when coalesce(did_, false) then 'I did it.' end), 2000);
  if txt is null or ref_ is null or char_length(ref_) not between 1 and 120 then
    raise exception 'say something or mark it done' using errcode = 'invalid_parameter_value';
  end if;
  insert into brain.workshop_log (household_id, owner_id, kind, text, ref, detail)
  values (hid, me, 'reply', txt, ref_, jsonb_build_object('did', coalesce(did_, false)));
end $$;

create function brain.key_workshop_replies(key_hash text, since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare hid uuid := brain.home_of(brain.key_user(key_hash));
begin
  return coalesce((select jsonb_agg(jsonb_build_object('at', r.at, 'ref', r.ref, 'text', r.text, 'did', coalesce((r.detail ->> 'did')::boolean, false)) order by r.at)
                   from (select * from brain.workshop_log l where l.household_id = hid and l.kind = 'reply' and l.at > coalesce(since, 'epoch') order by l.at limit 50) r), '[]'::jsonb);
end $$;

revoke execute on function brain.workshop_reply(text, text, boolean), brain.key_workshop_replies(text, timestamptz) from public, anon, authenticated;
grant execute on function brain.workshop_reply(text, text, boolean) to authenticated;
grant execute on function brain.key_workshop_replies(text, timestamptz) to service_role;
