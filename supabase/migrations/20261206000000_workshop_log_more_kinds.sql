/*
 * Wren's activity log learns five more kinds for its richer inner life:
 * decision (the typed move it chose and why), sleep (the nightly sort of the day),
 * want (a long-running goal it holds, moved or settled), look (a picture it looked at),
 * script (a chore script it saved or ran in its sandbox). Widening a check only;
 * existing rows and the function's signature are unchanged.
 */
alter table brain.workshop_log drop constraint workshop_log_kind_check;
alter table brain.workshop_log add constraint workshop_log_kind_check
  check (kind in ('thought', 'action', 'study', 'journal', 'note', 'system', 'decision', 'sleep', 'want', 'look', 'script'));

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
    if k not in ('thought', 'action', 'study', 'journal', 'note', 'system', 'decision', 'sleep', 'want', 'look', 'script') then
      raise exception 'kind must be thought, action, study, journal, note, system, decision, sleep, want, look or script' using errcode = 'invalid_parameter_value';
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
