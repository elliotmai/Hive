\set ON_ERROR_STOP on
\o /dev/null
-- Task boards: the rules hold in the database, whatever an agent asks for.
insert into auth.users (id, email, email_confirmed_at) values
  ('d1d1d1d1-0000-0000-0000-000000000001', 'ana@boards.test', now()),
  ('d1d1d1d1-0000-0000-0000-000000000003', 'cy@boards.test', now());
set role authenticated;
select set_config('request.jwt.claim.sub', 'd1d1d1d1-0000-0000-0000-000000000001', false);
select core.create_household('Boards home');
create temp table bkeys (who text, k text);
insert into bkeys select 'ana', brain.create_key('Claude');
select set_config('request.jwt.claim.sub', 'd1d1d1d1-0000-0000-0000-000000000003', false);
select core.create_household('Cy''s boards');
insert into bkeys select 'cy', brain.create_key('Cy');
reset role;
create temp table bhash as select who, encode(extensions.digest(k, 'sha256'), 'hex') as hash from bkeys;
grant select on bhash to service_role;

create function pg_temp.go(p jsonb, w text default 'ana') returns jsonb language sql as $$ select brain.key_board_do((select hash from bhash where who = w), p) $$;
-- Runs a step that must be refused with these words.
create function pg_temp.no(p jsonb, says text, w text default 'ana') returns void language plpgsql as $$
begin
  begin perform pg_temp.go(p, w);
  exception when invalid_parameter_value then
    if sqlerrm not ilike '%' || says || '%' then raise exception 'refused with the wrong words: %', sqlerrm; end if;
    return;
  end;
  raise exception 'should have been refused: %', p;
end $$;
create function pg_temp.ok(yes boolean, what text) returns void language plpgsql as $$ begin if yes is not true then raise exception 'failed: %', what; end if; end $$;

set role service_role;
select pg_temp.go('{"do":"board","board":"galaxyfarm","name":"GalaxyFarm","prefix":"GF","repo":"elliotmai/GalaxyFarm"}');
select pg_temp.go('{"do":"board","board":"hive","prefix":"HV"}');
select pg_temp.no('{"do":"board","board":"garden","prefix":"GF"}', 'another board');
-- Everything waits in the backlog; the person's words only put it first.
select pg_temp.ok(pg_temp.go('{"do":"add","board":"galaxyfarm","title":"Sort pens by size","by":"Moss"}') @> '{"ref":"GF-1","col":"backlog","added_by":"Moss"}', 'add');
select pg_temp.ok(pg_temp.go('{"do":"add","board":"galaxyfarm","title":"sort pens by size"}') @> '{"ref":"GF-1","already":true}', 'same title is a retry');
select pg_temp.no('{"do":"add","board":"galaxyfarm","title":"Sneak in","start":true}', 'only the person');
select pg_temp.ok(pg_temp.go('{"do":"add","board":"elliotmai/galaxyfarm","title":"Fix the scale","kind":"fix","start":true,"words":"fix the scale"}') @> '{"ref":"GF-2","col":"backlog","agent":null}', 'asked for now, still unclaimed');
-- Nobody moves a task to to do by hand, not even with words: only a claim does.
select pg_temp.no('{"do":"place","ref":"GF-1","col":"todo"}', 'when an agent claims it');
select pg_temp.no('{"do":"place","ref":"GF-1","col":"todo","words":"yes do that one"}', 'when an agent claims it');
select pg_temp.no('{"do":"start","ref":"GF-1","agent":"Moss"}', 'take it first');
-- One task, one agent. A claim is to do; starting it is a step of its own.
select pg_temp.no('{"do":"take","board":"galaxyfarm"}', 'which agent');
select pg_temp.ok(pg_temp.go('{"do":"take","board":"galaxyfarm","agent":"Moss"}') @> '{"ref":"GF-2","col":"todo","agent":"Moss","started_at":null}', 'top of the backlog first, claimed');
select pg_temp.ok(pg_temp.go('{"do":"take","ref":"GF-2","agent":"moss"}') @> '{"already":true,"col":"todo"}', 'claiming it again is a retry');
select pg_temp.no('{"do":"take","ref":"GF-2","agent":"Pike"}', 'belongs to Moss');
select pg_temp.no('{"do":"start","ref":"GF-2","agent":"Pike"}', 'belongs to Moss');
select pg_temp.no('{"do":"test","ref":"GF-2","agent":"Moss"}', 'not started');
select pg_temp.no('{"do":"ready","ref":"GF-2","agent":"Moss","checked":"phone, tablet, laptop all fine"}', 'not started');
select pg_temp.ok(pg_temp.go('{"do":"start","ref":"GF-2","agent":"Moss"}') @> '{"col":"doing"}', 'start');
select pg_temp.ok(pg_temp.go('{"do":"start","ref":"GF-2","agent":"Moss"}') @> '{"already":true}', 'starting again is a retry');
-- It can line up the next one, but not start it.
select pg_temp.ok(pg_temp.go('{"do":"take","ref":"GF-1","agent":"Moss"}') @> '{"col":"todo","agent":"Moss"}', 'line up');
select pg_temp.no('{"do":"start","ref":"GF-1","agent":"Moss"}', 'still has GF-2');
select pg_temp.no('{"do":"note","ref":"GF-1","agent":"Moss","note":"Looking"}', 'still has GF-2');
-- The person can take it out of an agent's hands.
select pg_temp.ok(pg_temp.go('{"do":"place","ref":"GF-1","col":"backlog","words":"not yet"}') @> '{"col":"backlog","agent":null}', 'unclaimed');
select pg_temp.no('{"do":"test","ref":"GF-2","agent":"Pike"}', 'belongs to Moss');
-- Three lined up is the most.
select pg_temp.go(jsonb_build_object('do', 'add', 'board', 'hive', 'title', 'Hive ' || n)) from generate_series(1, 4) n;
select pg_temp.ok(pg_temp.go('{"do":"take","board":"hive","agent":"Tansy"}') @> '{"ref":"HV-1"}', 'claim');
select pg_temp.ok(pg_temp.go('{"do":"take","board":"hive","agent":"Tansy"}') @> '{"ref":"HV-1","already":true}', 'asking the board again is a retry');
select pg_temp.go(jsonb_build_object('do', 'take', 'ref', 'HV-' || n, 'agent', 'Tansy')) from generate_series(2, 3) n;
select pg_temp.no('{"do":"take","ref":"HV-4","agent":"Tansy"}', 'three tasks lined up');
select pg_temp.go(jsonb_build_object('do', 'release', 'ref', 'HV-' || n, 'agent', 'Tansy')) from generate_series(1, 3) n;
select pg_temp.go(jsonb_build_object('do', 'delete', 'ref', 'HV-' || n)) from generate_series(1, 4) n;
-- Nothing skips testing, and ready says what was checked.
select pg_temp.no('{"do":"ready","ref":"GF-2","agent":"Moss","checked":"phone, tablet, laptop all fine"}', 'has not been tested');
select pg_temp.go('{"do":"test","ref":"GF-2","agent":"Moss"}');
select pg_temp.no('{"do":"ready","ref":"GF-2","agent":"Moss"}', 'what you checked');
select pg_temp.go('{"do":"fix","ref":"GF-2","agent":"Moss","note":"The number is cut off on a phone"}');
select pg_temp.go('{"do":"test","ref":"GF-2","agent":"Moss"}');
select pg_temp.no('{"do":"live","ref":"GF-2","agent":"Moss"}', 'not approved');
select pg_temp.go('{"do":"ready","ref":"GF-2","agent":"Moss","checked":"Phone, tablet and laptop all pass","link":"https://example.com/pr/1"}');
-- Nothing goes live unapproved, and an approval carries words.
select pg_temp.no('{"do":"live","ref":"GF-2","agent":"Moss"}', 'not approved');
select pg_temp.no('{"do":"approve","ref":"GF-2"}', 'own words');
select pg_temp.no('{"do":"approve","ref":"GF-1","words":"ok"}', 'nothing to approve');
select pg_temp.go('{"do":"approve","ref":"GF-2","words":"love it"}');
select pg_temp.ok(pg_temp.go('{"do":"live","ref":"GF-2","agent":"Moss"}') @> '{"col":"live","sent_back":1}', 'live');
-- Set down, put back, paused.
select pg_temp.go('{"do":"take","board":"galaxyfarm","agent":"Pike"}');
select pg_temp.ok(pg_temp.go('{"do":"release","ref":"GF-1","agent":"Pike","note":"Needs the barn list first"}') @> '{"col":"backlog","agent":null}', 'release');
select pg_temp.go('{"do":"board","board":"galaxyfarm","paused":true}');
select pg_temp.no('{"do":"take","board":"galaxyfarm","agent":"Pike"}', 'paused');
select pg_temp.go('{"do":"board","board":"galaxyfarm","paused":false}');
select pg_temp.go('{"do":"take","board":"galaxyfarm","agent":"Pike"}');
select pg_temp.go('{"do":"board","board":"galaxyfarm","paused":true}');
select pg_temp.no('{"do":"start","ref":"GF-1","agent":"Pike"}', 'paused');
select pg_temp.go('{"do":"board","board":"galaxyfarm","paused":false}');
-- Saying what you are doing starts a claimed task.
select pg_temp.ok(pg_temp.go('{"do":"note","ref":"GF-1","agent":"Pike","note":"Reading the pen list"}') @> '{"col":"doing","note":"Reading the pen list"}', 'note starts it');
-- A day of silence frees a task.
reset role; update brain.board_tasks set updated_at = now() - interval '25 hours' where number = 1; set role service_role;
select pg_temp.ok(pg_temp.go('{"do":"take","ref":"GF-1","agent":"Moss"}') @> '{"agent":"Moss","col":"todo"}', 'quiet task claimed by another');
select pg_temp.go('{"do":"start","ref":"GF-1","agent":"Moss"}');
select pg_temp.go('{"do":"test","ref":"GF-1","agent":"Moss"}');
select pg_temp.go('{"do":"ready","ref":"GF-1","agent":"Moss","checked":"Phone, tablet and laptop all pass"}');
select pg_temp.ok(pg_temp.go('{"do":"put_back","ref":"GF-1","words":"too small"}') @> '{"col":"backlog","agent":null,"approved":false}', 'put back');
select pg_temp.ok(pg_temp.go('{"do":"take","board":"hive","agent":"Moss"}') @> '{"none":true,"backlog":0}', 'nothing to claim');
select pg_temp.no('{"do":"delete","ref":"GF-2"}', 'nobody has worked on');
-- Reading, with the numbers.
create temp table seen as select brain.key_boards((select hash from bhash where who = 'ana')) as j;
select pg_temp.ok((select jsonb_array_length(j) = 2 and j -> 0 ->> 'key' = 'galaxyfarm' and jsonb_array_length(j -> 0 -> 'tasks') = 2
  and (j -> 0 #>> '{numbers,days,6}')::int = 1 and jsonb_array_length(j -> 0 #> '{numbers,days}') = 7 and jsonb_array_length(j -> 1 -> 'tasks') = 0 from seen), 'read');
-- Another household sees and touches nothing.
select pg_temp.ok(brain.key_boards((select hash from bhash where who = 'cy')) = '[]', 'cy sees none');
select pg_temp.no('{"do":"comment","ref":"GF-1","words":"hi"}', 'no task', 'cy');
reset role;
-- The rules are not only in the function.
do $$ begin
  update brain.board_tasks set col = 'live', live_at = now() where number = 1;
  raise exception 'went live unapproved';
exception when check_violation then null; end $$;
do $$ begin
  update brain.board_tasks set col = 'todo' where number = 1;
  raise exception 'in to do with nobody on it';
exception when check_violation then null; end $$;
-- Signed-in people read by household and cannot write around the rules.
set role authenticated;
select set_config('request.jwt.claim.sub', 'd1d1d1d1-0000-0000-0000-000000000001', false);
do $$ begin if (select count(*) from brain.board_tasks) <> 2 or not exists (select 1 from brain.board_log) then raise exception 'ana reads'; end if; end $$;
do $$ begin perform brain.key_boards('x'); raise exception 'callable'; exception when insufficient_privilege then null; end $$;
do $$ begin update brain.board_tasks set title = 'x'; raise exception 'writable'; exception when insufficient_privilege then null; end $$;
select set_config('request.jwt.claim.sub', 'd1d1d1d1-0000-0000-0000-000000000003', false);
do $$ begin if exists (select 1 from brain.board_tasks) or exists (select 1 from brain.board_log) then raise exception 'cy reads'; end if; end $$;
reset role;
\o
\echo boards ok
