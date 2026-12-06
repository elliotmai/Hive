\set ON_ERROR_STOP on
\o /dev/null
-- Claude's workshop: a brain key posts ideas for its household (retry-safe by key),
-- the household answers with a tap, screens and strangers can't.
insert into auth.users (id, email, email_confirmed_at) values
  ('d0d0d0d0-0000-0000-0000-000000000001', 'ana@workshop.test', now()),
  ('d0d0d0d0-0000-0000-0000-000000000002', 'screen@workshop.test', now()),
  ('d0d0d0d0-0000-0000-0000-000000000003', 'cy@workshop.test', now());

set role authenticated;
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000001', false);
create temp table wh as select core.create_household('Workshop home') as id;
grant select on wh to authenticated, service_role;
create temp table wkeys (who text, k text);
grant all on wkeys to authenticated, service_role;
insert into wkeys select 'ana', brain.create_key('Claude');
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000003', false);
select core.create_household('Cy''s place');
insert into wkeys select 'cy', brain.create_key('Cy');
reset role;
-- A screen is a household member with role screen.
insert into core.screens (user_id, household_id, name) values ('d0d0d0d0-0000-0000-0000-000000000002', (select id from wh), 'TV');
insert into core.household_members (household_id, user_id, role) values ((select id from wh), 'd0d0d0d0-0000-0000-0000-000000000002', 'screen');
create temp table whash (who text, hash text);
insert into whash select who, encode(extensions.digest(k, 'sha256'), 'hex') from wkeys;
grant select on whash to service_role;

set role service_role;
create temp table r1 as select brain.key_workshop_post((select hash from whash where who = 'ana'),
  '{"key":"tv-night","title":"Night mode for the TV","pitch":"Dim at night","by":"A thread"}') as j;
select 1 / (case when (select (j ->> 'created')::boolean and (j ->> 'saved')::boolean from r1) then 1 else 0 end);
-- Same post again: no twin, nothing saved.
create temp table r2 as select brain.key_workshop_post((select hash from whash where who = 'ana'),
  '{"key":"tv-night","title":"Night mode for the TV","pitch":"Dim at night","by":"A thread"}') as j;
select 1 / (case when (select not (j ->> 'created')::boolean and not (j ->> 'saved')::boolean from r2) then 1 else 0 end);
-- A change keeps the answer fields and bumps status.
select brain.key_workshop_post((select hash from whash where who = 'ana'), '{"key":"tv-night","status":"prototyping","link":"https://claude.ai/code/x"}');
select 1 / (case when (select count(*) = 1 and bool_and(status = 'prototyping' and link = 'https://claude.ai/code/x' and pitch = 'Dim at night') from brain.key_workshop((select hash from whash where who = 'ana'))) then 1 else 0 end);
-- A new idea needs a title; bad status and http links are refused.
do $$ begin
  perform brain.key_workshop_post((select hash from whash where who = 'ana'), '{"key":"no-title"}');
  raise exception 'needs title';
exception when invalid_parameter_value then null; end $$;
do $$ begin
  perform brain.key_workshop_post((select hash from whash where who = 'ana'), '{"key":"x1","title":"t","status":"done"}');
  raise exception 'bad status';
exception when invalid_parameter_value then null; end $$;
do $$ begin
  perform brain.key_workshop_post((select hash from whash where who = 'ana'), '{"key":"x2","title":"t","link":"http://nope"}');
  raise exception 'bad link';
exception when invalid_parameter_value then null; end $$;
-- Another household sees none of it.
select 1 / (case when (select count(*) = 0 from brain.key_workshop((select hash from whash where who = 'cy'))) then 1 else 0 end);
reset role;

-- The household taps; the screen and strangers can't.
set role authenticated;
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000001', false);
select brain.workshop_react((select id from brain.workshop where key = 'tv-night'), 'promote');
select 1 / (case when (select reaction = 'promote' and reacted_by = 'd0d0d0d0-0000-0000-0000-000000000001' from brain.workshop where key = 'tv-night') then 1 else 0 end);
select brain.workshop_react((select id from brain.workshop where key = 'tv-night'), null);
select 1 / (case when (select reaction is null and reacted_at is null from brain.workshop where key = 'tv-night') then 1 else 0 end);
do $$ begin perform brain.workshop_react((select id from brain.workshop where key = 'tv-night'), 'love'); raise exception 'bad answer';
exception when invalid_parameter_value then null; end $$;
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000002', false);
select 1 / (case when (select count(*) = 1 from brain.workshop) then 1 else 0 end);  -- the screen sees it
do $$ begin perform brain.workshop_react((select id from brain.workshop where key = 'tv-night'), 'like'); raise exception 'screen tapped';
exception when insufficient_privilege then null; end $$;
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000003', false);
select 1 / (case when (select count(*) = 0 from brain.workshop) then 1 else 0 end);
do $$ begin perform brain.workshop_react('00000000-0000-0000-0000-000000000000', 'like'); raise exception 'stranger tapped';
exception when insufficient_privilege then null; end $$;
reset role;

-- One tap pauses the wake-ups; the key's person can read it, a screen can't change it.
set role authenticated;
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000001', false);
select brain.workshop_pause(true);
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000002', false);
select 1 / (case when (select paused from brain.workshop_state) then 1 else 0 end);
do $$ begin perform brain.workshop_pause(false); raise exception 'screen paused';
exception when insufficient_privilege then null; end $$;
reset role;
set role service_role;
select 1 / (case when brain.key_workshop_paused((select hash from whash where who = 'ana')) and not brain.key_workshop_paused((select hash from whash where who = 'cy')) then 1 else 0 end);
reset role;

-- The activity log: a key adds entries; the same dedupe id changes nothing; bad kinds are refused.
set role service_role;
create temp table l1 as select brain.key_workshop_log((select hash from whash where who = 'ana'),
  '{"entries":[{"kind":"thought","text":"Tides have two highs","at":"2026-12-04T20:30:00Z","dedupe":"t1"},{"kind":"action","text":"Wrote a note\nwith two lines sk-ant-abcdefgh12345","cost":0.004}]}') as j;
select 1 / (case when (select (j ->> 'saved')::int = 2 and (j ->> 'skipped')::int = 0 from l1) then 1 else 0 end);
create temp table l2 as select brain.key_workshop_log((select hash from whash where who = 'ana'),
  '{"entries":[{"kind":"thought","text":"Tides have two highs","dedupe":"t1"}]}') as j;
select 1 / (case when (select (j ->> 'saved')::int = 0 and (j ->> 'skipped')::int = 1 from l2) then 1 else 0 end);
select 1 / (case when (select count(*) = 2 and bool_or(text like E'Wrote a note\nwith two lines [redacted]') and bool_or(cost = 0.004) from brain.workshop_log) then 1 else 0 end);
do $$ begin
  perform brain.key_workshop_log((select hash from whash where who = 'ana'), '{"entries":[{"kind":"gossip","text":"x"}]}');
  raise exception 'bad kind accepted';
exception when invalid_parameter_value then null; end $$;
-- Wren's richer kinds are accepted (then removed so the counts below stay as they were).
do $$ begin
  perform brain.key_workshop_log((select hash from whash where who = 'ana'), '{"entries":[{"kind":"decision","text":"zz-kind-check"},{"kind":"sleep","text":"zz-kind-check"},{"kind":"want","text":"zz-kind-check"},{"kind":"look","text":"zz-kind-check"},{"kind":"script","text":"zz-kind-check"}]}');
  if (select count(*) from brain.workshop_log where text = 'zz-kind-check') <> 5 then raise exception 'new kinds not saved'; end if;
  delete from brain.workshop_log where text = 'zz-kind-check';
end $$;
-- Long writing is kept whole: a 14,700-character log entry is not cut.
do $$ declare t text := repeat('Whole sentence kept. ', 700); begin
  perform brain.key_workshop_log((select hash from whash where who = 'ana'), jsonb_build_object('entries', jsonb_build_array(jsonb_build_object('kind', 'thought', 'text', t))));
  if not exists (select 1 from brain.workshop_log where char_length(text) = char_length(btrim(t))) then raise exception 'long log entry was cut'; end if;
  delete from brain.workshop_log where char_length(text) = char_length(btrim(t));
end $$;
do $$ begin
  perform brain.key_workshop_log((select hash from whash where who = 'ana'), '{"entries":[]}');
  raise exception 'empty list accepted';
exception when invalid_parameter_value then null; end $$;
reset role;
-- Wren's asks: a member replies, a screen cannot, Wren reads the replies through its key (then they are removed so the counts below stay as they were).
set role authenticated;
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000001', false);
select brain.workshop_reply('w9', 'Yes, go ahead', false);
select brain.workshop_reply('w9', '', true);
do $$ begin
  perform brain.workshop_reply('w9', '  ', false);
  raise exception 'empty reply accepted';
exception when invalid_parameter_value then null; end $$;
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000002', false);
do $$ begin
  perform brain.workshop_reply('w9', 'from the TV', false);
  raise exception 'a screen replied';
exception when insufficient_privilege then null; end $$;
reset role;
set role service_role;
select 1 / (case when (select jsonb_array_length(brain.key_workshop_replies((select hash from whash where who = 'ana'), '2000-01-01')) = 2) then 1 else 0 end);
select 1 / (case when (select jsonb_array_length(brain.key_workshop_replies((select hash from whash where who = 'cy'), '2000-01-01')) = 0) then 1 else 0 end);
select 1 / (case when (select bool_or((e ->> 'did')::boolean) and bool_or(e ->> 'text' = 'I did it.') from jsonb_array_elements(brain.key_workshop_replies((select hash from whash where who = 'ana'), '2000-01-01')) e) then 1 else 0 end);
delete from brain.workshop_log where kind = 'reply';
reset role;
-- The household reads it; another household does not.
set role authenticated;
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000002', false);
select 1 / (case when (select count(*) = 2 from brain.workshop_log) then 1 else 0 end);
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000003', false);
select 1 / (case when (select count(*) = 0 from brain.workshop_log) then 1 else 0 end);
reset role;
