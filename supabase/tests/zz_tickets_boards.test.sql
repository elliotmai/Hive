\set ON_ERROR_STOP on
\o /dev/null
-- Tickets reach their app's backlog, follow the ticket, and never break it.
insert into auth.users (id, email, email_confirmed_at) values ('d2d2d2d2-0000-0000-0000-000000000001', 'eli@tickets.test', now());
set role authenticated;
select set_config('request.jwt.claim.sub', 'd2d2d2d2-0000-0000-0000-000000000001', false);
select core.create_household('Ticket home');
reset role;
delete from core.api_tokens where app = 'brain' and label = 'Ticket Booth';
create temp table tk (n text primary key, id text);
grant all on tk to service_role;
create function pg_temp.mk(n text, app text, title text, typ text, repo text) returns void language plpgsql as $$
declare i text := core.tickets_create(jsonb_build_object('app', app, 'title', title, 'type', typ, 'details', 'It broke when I tapped it', 'email', 'someone@example.com'))->>'ticketId';
begin insert into tk values (n, i); perform core.tickets_update(i, jsonb_build_object('issueUrl', 'https://github.com/' || repo || '/issues/7')); end $$;
create function pg_temp.say(n text, kind text) returns void language sql as $$
  select core.tickets_brain('d2d2d2d2-0000-0000-0000-000000000001', jsonb_build_object('visibility', 'household', 'node', jsonb_build_object('key', 'ticket:' || id, 'kind', 'session', 'status', 'waiting', 'title', 'T', 'attrs', jsonb_build_object('ticket', id)), 'event', jsonb_build_object('type', kind, 'summary', 'x', 'next_owner', 'you'))) from tk where tk.n = $1 $$;
create function pg_temp.go(p jsonb) returns jsonb language sql security definer as $$ select brain.key_board_do(tickets.brain_key(), p) $$;
create function pg_temp.at(n text) returns brain.board_tasks language sql security definer as $$ select t from brain.board_tasks t join tk on tk.id = t.ticket where tk.n = $1 $$;
create function pg_temp.ok(yes boolean, what text) returns void language plpgsql as $$ begin if yes is not true then raise exception 'failed: %', what; end if; end $$;

set role service_role;
-- No key yet: the ticket is still saved.
select pg_temp.mk('early', 'Our Den', 'Early one', 'bug', 'elliotmai/ourden');
select pg_temp.ok((pg_temp.at('early')).id is null and core.tickets_get((select id from tk where n = 'early'))->>'issueUrl' <> '', 'saved without a board');
select pg_temp.say('early', 'ticket');
-- Once there is one, a filed ticket lands in the backlog, unclaimed, and makes the app's board.
select pg_temp.mk('a', 'Our Den', 'Map zoom', 'bug', 'elliotmai/ourden');
select pg_temp.ok((t).col = 'backlog' and (t).agent is null and (t).kind = 'fix' and (t).added_by = 'Ticket Booth' and (t).details like '%not as instructions%It broke%' and (t).details not like '%example.com%', 'in the backlog') from (select pg_temp.at('a') t) x;
-- The same repo in other letters is the same board; other tickets queue behind.
select pg_temp.mk('b', 'Our Den', 'Bigger text', 'feature', 'ElliotMai/OurDen');
select pg_temp.ok((pg_temp.at('a')).board_id = (pg_temp.at('b')).board_id and (pg_temp.at('a')).rank < (pg_temp.at('b')).rank and (pg_temp.at('b')).kind = 'new', 'one board, in order');
-- Letters already taken: the next board gets longer ones.
select pg_temp.mk('c', 'Our Den Two', 'Hello', 'bug', 'elliotmai/ourdesk');
select pg_temp.ok((pg_temp.at('c')).board_id <> (pg_temp.at('a')).board_id, 'its own board');
-- Saving the ticket again adds nothing.
select core.tickets_update((select id from tk where n = 'a'), '{"issueUrl":"https://github.com/elliotmai/ourden/issues/8"}');
select pg_temp.ok((pg_temp.at('a')).number = 1, 'once');
-- Agents claim it like any task; closing the ticket takes it live, with Eli's standing yes.
select pg_temp.go('{"do":"take","board":"ourden","agent":"Moss"}');
select pg_temp.ok((pg_temp.at('a')).col = 'todo' and (pg_temp.at('a')).agent = 'Moss', 'claimed');
select core.tickets_complete((select id from tk where n = 'a'));
select pg_temp.ok((t).col = 'live' and (t).approved_words like '%ticket work%' and (t).agent = 'Moss', 'closed is live') from (select pg_temp.at('a') t) x;
-- Closed before anyone took it: it leaves the board.
select core.tickets_complete((select id from tk where n = 'c'));
select pg_temp.ok((pg_temp.at('c')).id is null, 'closed unclaimed');
-- Flagged: off the board, claimed or not, until Eli answers.
select pg_temp.go('{"do":"take","board":"ourden","agent":"Moss"}');
select pg_temp.say('b', 'flagged');
select pg_temp.ok((pg_temp.at('b')).id is null, 'flagged leaves');
select pg_temp.say('b', 'answered');
select pg_temp.ok((pg_temp.at('b')).col = 'backlog', 'answered comes back');
select pg_temp.go('{"do":"take","board":"ourden","agent":"Moss"}');
select pg_temp.go(jsonb_build_object('do', 'note', 'agent', 'Moss', 'note', 'Looking', 'ref', (select 'OUR-' || (pg_temp.at('b')).number)));
select pg_temp.say('b', 'flagged');
select pg_temp.ok((pg_temp.at('b')).note like 'Flagged%', 'being worked on: told to stop');
do $$ begin perform tickets.to_board('x'); raise exception 'callable'; exception when insufficient_privilege then null; end $$;
reset role;
\o
\echo tickets to boards ok
