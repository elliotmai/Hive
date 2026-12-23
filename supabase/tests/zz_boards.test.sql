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
-- An agent's idea lands in the backlog; only the person's words put it in to do.
select pg_temp.ok(pg_temp.go('{"do":"add","board":"galaxyfarm","title":"Sort pens by size","by":"Moss"}') @> '{"ref":"GF-1","col":"backlog","added_by":"Moss"}', 'add');
select pg_temp.ok(pg_temp.go('{"do":"add","board":"galaxyfarm","title":"sort pens by size"}') @> '{"ref":"GF-1","already":true}', 'same title is a retry');
select pg_temp.no('{"do":"add","board":"galaxyfarm","title":"Sneak in","start":true}', 'only the person');
select pg_temp.no('{"do":"place","ref":"GF-1","col":"todo"}', 'only the person');
select pg_temp.no('{"do":"take","ref":"GF-1","agent":"Moss"}', 'backlog');
select pg_temp.go('{"do":"place","ref":"GF-1","col":"todo","words":"yes do that one"}');
select pg_temp.go('{"do":"add","board":"elliotmai/galaxyfarm","title":"Fix the scale","kind":"fix","start":true,"words":"fix the scale"}');
select pg_temp.go('{"do":"place","ref":"GF-2","before":"GF-1"}');
-- One agent, one task; one task, one agent.
select pg_temp.no('{"do":"take","board":"galaxyfarm"}', 'which agent');
select pg_temp.ok(pg_temp.go('{"do":"take","board":"galaxyfarm","agent":"Moss"}') @> '{"ref":"GF-2","col":"doing","agent":"Moss"}', 'top of to do first');
select pg_temp.ok(pg_temp.go('{"do":"take","ref":"GF-2","agent":"moss"}') @> '{"already":true}', 'taking it again is a retry');
select pg_temp.no('{"do":"take","board":"galaxyfarm","agent":"Moss"}', 'still has GF-2');
select pg_temp.no('{"do":"take","ref":"GF-2","agent":"Pike"}', 'belongs to Moss');
select pg_temp.no('{"do":"test","ref":"GF-2","agent":"Pike"}', 'belongs to Moss');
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
select pg_temp.ok(pg_temp.go('{"do":"release","ref":"GF-1","agent":"Pike","note":"Needs the barn list first"}') @> '{"col":"todo","agent":null}', 'release');
select pg_temp.go('{"do":"board","board":"galaxyfarm","paused":true}');
select pg_temp.no('{"do":"take","board":"galaxyfarm","agent":"Pike"}', 'paused');
select pg_temp.go('{"do":"board","board":"galaxyfarm","paused":false}');
select pg_temp.go('{"do":"take","board":"galaxyfarm","agent":"Pike"}');
-- A day of silence frees a task.
reset role; update brain.board_tasks set updated_at = now() - interval '25 hours' where number = 1; set role service_role;
select pg_temp.ok(pg_temp.go('{"do":"take","ref":"GF-1","agent":"Moss"}') @> '{"agent":"Moss"}', 'quiet task taken over');
select pg_temp.go('{"do":"test","ref":"GF-1","agent":"Moss"}');
select pg_temp.go('{"do":"ready","ref":"GF-1","agent":"Moss","checked":"Phone, tablet and laptop all pass"}');
select pg_temp.ok(pg_temp.go('{"do":"put_back","ref":"GF-1","words":"too small"}') @> '{"col":"backlog","agent":null,"approved":false}', 'put back');
select pg_temp.ok(pg_temp.go('{"do":"take","board":"galaxyfarm","agent":"Moss"}') @> '{"none":true,"backlog":1}', 'nothing in to do');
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
