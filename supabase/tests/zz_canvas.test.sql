\set ON_ERROR_STOP on
-- Live Canvas: only your own apps, limits in tokens, an app's own lists, its address, and looking back.
\o /dev/null
insert into auth.users (id, email, email_confirmed_at) values ('e1e1e1e1-0000-0000-0000-000000000001', 'eve@canvas.test', now()), ('e1e1e1e1-0000-0000-0000-000000000002', 'flo@canvas.test', now());
create function pg_temp.ok(t boolean, what text) returns void language plpgsql as $$ begin if t is not true then raise exception 'canvas: %', what; end if; end $$;
create function pg_temp.no(q text, want text) returns void language plpgsql as $$ begin
  begin execute q; exception when others then if sqlerrm not ilike '%' || want || '%' then raise exception 'canvas: wanted "%", got "%"', want, sqlerrm; end if; return; end;
  raise exception 'canvas: not refused: %', q; end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', 'e1e1e1e1-0000-0000-0000-000000000001', false);
select core.create_household('Canvas home');
select core.canvas_do('{"do":"add","id":"e3e3e3e3-0000-0000-0000-000000000001","hash":"h1","name":"Egg Count","about":"Count eggs"}');
select pg_temp.ok(core.canvas_do('{"do":"change","id":"e3e3e3e3-0000-0000-0000-000000000001","limit_tokens":5000000}') @> '{"limit_tokens":5000000,"limit":10,"tokens":0}', 'limit in tokens');
select core.canvas_do('{"do":"set_key","kind":"vercel","sealed":"v1.x","hint":"abcd"}');
select pg_temp.no($$select core.canvas_do('{"do":"set_key","kind":"bank","sealed":"v1.x","hint":"abcd"}')$$, 'check');
-- Tokens add up in a month and start over in the next.
select core.canvas_engine('h1', '{"do":"spend","usd":0.2,"tokens":1200}');
select pg_temp.ok(core.canvas_engine('h1', '{"do":"spend","usd":0.1,"tokens":300}') @> '{"tokens":1500,"limit_tokens":5000000}', 'tokens add up');
reset role; update canvas.apps set tokens_month = tokens_month - 40 where token_hash = 'h1'; set role authenticated;
select pg_temp.ok(core.canvas_engine('h1', '{"do":"app"}') ->> 'tokens' = '0', 'last month is over');
select pg_temp.ok(core.canvas_engine('h1', '{"do":"spend","usd":0,"tokens":7}') ->> 'tokens' = '7', 'a new month');
-- An address only after Deploy was pressed, and only one of ours.
select pg_temp.no($$select core.canvas_engine('h1', '{"do":"home","site":"https://egg-count.vercel.app"}')$$, 'presses Deploy');
select core.canvas_do('{"do":"change","id":"e3e3e3e3-0000-0000-0000-000000000001","push":true}');
select pg_temp.no($$select core.canvas_engine('h1', '{"do":"home","site":"https://evil.example.com"}')$$, 'check');
select pg_temp.ok(core.canvas_home() = '[]', 'no address yet');
select core.canvas_engine('h1', '{"do":"home","site":"https://egg-count.flyingdoublemranch.com","store":"s1","hosting":{"project":"prj_1"}}');
select pg_temp.ok(core.canvas_home() -> 0 @> '{"name":"Egg Count","url":"https://egg-count.flyingdoublemranch.com"}', 'shows in Hive');
-- Twelve free runs on real systems a month.
do $$ begin for i in 1..12 loop perform core.canvas_engine('h1', '{"do":"devices"}'); end loop; end $$;
select pg_temp.no($$select core.canvas_engine('h1', '{"do":"devices"}')$$, 'next month');
select core.canvas_engine('h1', '{"do":"devices","back":true}');
select pg_temp.ok(core.canvas_engine('h1', '{"do":"devices"}') ->> 'left' = '0', 'a run given back');
-- What the app remembers.
set role anon;
select pg_temp.ok(core.canvas_store('s1', '{"do":"add","list":"eggs","data":{"n":3,"id":"mine"}}') @> '{"n":3}', 'add');
select core.canvas_store('s1', '{"do":"add","list":"eggs","data":{"n":4}}');
create temp table eggs as select core.canvas_store('s1', '{"do":"list","list":"eggs"}') as j;
select pg_temp.ok((select jsonb_array_length(j) = 2 and j -> 0 ->> 'n' = '3' and j -> 0 ->> 'id' <> 'mine' from eggs), 'list in order');
select pg_temp.ok((select core.canvas_store('s1', jsonb_build_object('do', 'change', 'list', 'eggs', 'id', j -> 0 ->> 'id', 'data', '{"n":9}'::jsonb)) ->> 'n' = '9' from eggs), 'change');
select pg_temp.ok((select core.canvas_store('s1', jsonb_build_object('do', 'remove', 'list', 'eggs', 'id', j -> 1 ->> 'id')) = 'true' from eggs), 'remove');
select pg_temp.ok(core.canvas_store('s1', '{"do":"remove","list":"eggs","id":"nope"}') = 'false', 'nothing to remove');
select pg_temp.no($$select core.canvas_store('other', '{"do":"list","list":"eggs"}')$$, 'not on the canvas');
select pg_temp.no($$select core.canvas_store('s1', '{"do":"list","list":"Eggs!"}')$$, 'small letters');
select pg_temp.no('select core.canvas_home()', 'permission');
select pg_temp.no('select core.canvas_history(7)', 'permission');
select pg_temp.no('select * from canvas.records', 'permission');
-- What the teams learned.
select pg_temp.ok(core.canvas_learn('h1', '{"do":"list"}') = '[]', 'no lessons yet');
select core.canvas_learn('h1', '{"do":"add","lesson":"Load the page again after saving."}');
select core.canvas_learn('h1', '{"do":"add","lesson":"Give every field a label."}');
select pg_temp.ok((select jsonb_array_length(j) = 2 and j -> 0 ->> 'lesson' = 'load the page again after saving.' from (select core.canvas_learn('h1', '{"do":"add","lesson":" load the page  again after saving. "}') j) x), 'the same lesson twice is one, and the newest');
select pg_temp.no($$select core.canvas_learn('h1', '{"do":"add","lesson":"Short"}')$$, 'one short sentence');
select pg_temp.no($$select core.canvas_learn('other', '{"do":"list"}')$$, 'not on the canvas');
select pg_temp.no($$select core.canvas_lessons('{"do":"list"}')$$, 'permission');
select pg_temp.no('select * from canvas.lessons', 'permission');
set role authenticated;
select pg_temp.ok((select jsonb_array_length(core.canvas_lessons(jsonb_build_object('do', 'forget', 'id', j -> 0 ->> 'id'))) = 1 from (select core.canvas_lessons('{"do":"list"}') j) x), 'forget one');
-- Looking back.
set role authenticated;
select core.canvas_engine('h1', '{"do":"board","board":{"do":"add","title":"Big plus button","by":"Lead"}}');
select core.canvas_engine('h1', '{"do":"board","board":{"do":"take","agent":"Moss"}}');
select core.canvas_engine('h1', '{"do":"board","board":{"do":"start","ref":"EGG-1","agent":"Moss"}}');
create temp table past as select core.canvas_history(7) as j;
select pg_temp.ok((select jsonb_array_length(j -> 'events') = 3 and j #>> '{events,0,col}' = 'backlog' and j #>> '{events,1,col}' = 'todo' and j #>> '{events,2,col}' = 'doing' and j #>> '{events,2,agent}' like 'Moss%' from past), 'history');
reset role; update brain.board_log set at = at - interval '9 days' where task_id in (select t.id from brain.board_tasks t where t.title = 'Big plus button'); set role authenticated;
select pg_temp.ok((select jsonb_array_length(core.canvas_history(7) -> 'events') = 1), 'where it stood before');
-- Names: a taken one counts on, a new one reaches the board, a board that waits for a repository is used.
set role authenticated;
select pg_temp.ok(core.canvas_do('{"do":"add","id":"e3e3e3e3-0000-0000-0000-000000000005","hash":"h5","name":"Egg count","about":"x"}') ->> 'board' = 'egg-count-2', 'counts on');
select pg_temp.ok(core.canvas_do('{"do":"add","id":"e3e3e3e3-0000-0000-0000-000000000006","hash":"h6","name":"EGG COUNT","about":"x"}') ->> 'board' = 'egg-count-3', 'counts on again');
select core.canvas_do('{"do":"change","id":"e3e3e3e3-0000-0000-0000-000000000005","name":"Hen House","limit":10}');
select core.canvas_do('{"do":"change","id":"e3e3e3e3-0000-0000-0000-000000000006","limit":5}');
reset role;
select pg_temp.ok((select name from brain.boards where key = 'egg-count-2') = 'Hen House' and (select name from brain.boards where key = 'egg-count-3') = 'EGG COUNT', 'the board has the new name');
insert into brain.boards (household_id, owner_id, key, name, prefix) select household_id, owner_id, 'barn-map', 'Barn Map', 'BMP' from brain.boards where key = 'egg-count-2';
set role authenticated;
select pg_temp.ok(core.canvas_do('{"do":"add","id":"e3e3e3e3-0000-0000-0000-000000000007","hash":"h7","name":"Barn Map","about":"","repo":"eve/barn-map"}') ->> 'board' = 'barn-map', 'takes the board that waits');
reset role;
select pg_temp.ok((select repo from brain.boards where key = 'barn-map') = 'eve/barn-map', 'and gives it its repository');
-- Someone else sees none of it.
select set_config('request.jwt.claim.sub', 'e1e1e1e1-0000-0000-0000-000000000002', false);
select pg_temp.ok(core.canvas_home() = '[]' and core.canvas_history(7) -> 'events' = '[]', 'flo sees nothing');
select pg_temp.no($$select core.canvas_do('{"do":"get","id":"e3e3e3e3-0000-0000-0000-000000000001"}')$$, 'no such app');
select pg_temp.ok(core.canvas_lessons('{"do":"list"}') = '[]', 'flo sees no lessons');
reset role;
\o
\echo canvas ok
