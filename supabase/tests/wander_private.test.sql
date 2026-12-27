\set ON_ERROR_STOP on
\o /dev/null
-- Private events: Ann and Nate plan inside a trip Bob (traveler) and Obi (observer) are also on.
insert into auth.users (id, email) values
  ('cdcdcdcd-0000-0000-0000-000000000001', 'ann2@example.com'), ('cdcdcdcd-0000-0000-0000-000000000002', 'bob2@example.com'),
  ('cdcdcdcd-0000-0000-0000-000000000003', 'nate2@example.com'), ('cdcdcdcd-0000-0000-0000-000000000004', 'obi2@example.com'),
  ('cdcdcdcd-0000-0000-0000-000000000005', 'eve2@example.com');
create function pg_temp.u(n int) returns text language sql as $$ select 'cdcdcdcd-0000-0000-0000-00000000000' || n $$;
create function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n), false) $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when insufficient_privilege then return true; end $$;
create function pg_temp.sees(n int, rid text) returns boolean language plpgsql as $$
begin perform pg_temp.as_user(n); return exists (select 1 from wander.docs where id = rid); end $$;
create function pg_temp.ev(rid text, title text, vis text, who jsonb, maker int, t text default '13:00') returns void language sql as $$
  insert into wander.docs (collection, id, data) values ('itinerary_events', rid, jsonb_build_object('trip_id', 'pt', 'title', title,
    'date', '2026-12-30', 'time', t, 'end_time', '15:30', 'location', 'Fort Worth', 'visibility', vis, 'assigned_to', who, 'created_by', pg_temp.u(maker))) $$;
create function pg_temp.logged(rid text, op text, ev text, maker int, d jsonb default '{}') returns void language sql as $$
  insert into wander.docs (collection, id, data) values ('trip_activity', rid, jsonb_build_object('trip_id', 'pt', 'entity', 'event', 'action', op, 'actor_id', pg_temp.u(maker),
    'summary', 'about ' || ev, 'viewers', '["forged"]'::jsonb, 'undo', jsonb_build_object('ops', jsonb_build_array(jsonb_build_object('op', op, 'collection', 'itinerary_events', 'docId', ev, 'data', d))))) $$;

set role authenticated;
select pg_temp.as_user(1);
insert into wander.docs (collection, id, data) values ('trips', 'pt', jsonb_build_object('name', 'Winter', 'created_by', pg_temp.u(1)));
insert into wander.docs (collection, id, data) select 'trip_members', 'pm' || n, jsonb_build_object('trip_id', 'pt', 'user_id', pg_temp.u(n)) from generate_series(1, 3) n;
insert into wander.docs (collection, id, data) values ('trip_observers', 'po', jsonb_build_object('trip_id', 'pt', 'user_id', pg_temp.u(4), 'added_by', pg_temp.u(1)));

select pg_temp.ev('open', 'Dinner', null, '["__all__"]', 1);
select pg_temp.ev('open2', 'Untaken', null, '[]', 1);
select pg_temp.ev('priv', 'Museum', 'people', jsonb_build_array(pg_temp.u(3)), 1);       -- for Nate, made by Ann
select pg_temp.ev('secret', 'Cake', 'secret', jsonb_build_array(pg_temp.u(1), pg_temp.u(3)), 1, '18:00');
select pg_temp.logged('log-open', 'delete', 'open', 1);
select pg_temp.logged('log-priv', 'delete', 'priv', 1);
select pg_temp.logged('log-secret', 'delete', 'secret', 1);
do $$ begin
  assert pg_temp.sees(1, 'priv') and pg_temp.sees(3, 'priv'), 'whoever made it and who it is for see it';
  assert not pg_temp.sees(2, 'priv') and not pg_temp.sees(4, 'priv') and not pg_temp.sees(5, 'priv'), 'nobody else does';
  assert not pg_temp.sees(2, 'secret') and pg_temp.sees(3, 'secret'), 'nor the secret one';
  assert pg_temp.sees(2, 'open') and pg_temp.sees(4, 'open') and pg_temp.sees(2, 'open2'), 'ordinary events are as before';
  assert pg_temp.sees(3, 'log-priv') and not pg_temp.sees(2, 'log-priv') and not pg_temp.sees(4, 'log-secret'), 'the change log follows, whatever viewers the client sent';
  assert pg_temp.sees(2, 'log-open') and pg_temp.sees(4, 'log-open'), 'and stays open for the rest';
end $$;

-- Busy times: the person and the hours of 'people' events, only for those who can't see them.
do $$ declare r record; n int; begin
  perform pg_temp.as_user(2);
  select count(*) into n from wander.busy_on_trip('pt'); assert n = 1, 'Bob learns of one busy time, not the secret';
  select * into r from wander.busy_on_trip('pt');
  assert r.user_id = pg_temp.u(3) and r.date = '2026-12-30' and r.start_time = '13:00' and r.end_time = '15:30', 'who and when';
  assert to_jsonb(r)::text !~ 'Museum|Fort', 'and nothing else';
  perform pg_temp.as_user(3); assert (select count(*) from wander.busy_on_trip('pt')) = 0, 'Nate sees the real thing instead';
  perform pg_temp.as_user(4); assert (select count(*) from wander.busy_on_trip('pt')) = 0, 'an observer plans nothing';
  perform pg_temp.as_user(5); assert (select count(*) from wander.busy_on_trip('pt')) = 0, 'a stranger learns nothing';
end $$;

-- Bob can't change, remove or overwrite what he can't see.
select pg_temp.as_user(2);
update wander.docs set data = data || '{"title": "hacked"}' where id in ('priv', 'log-priv');
delete from wander.docs where id in ('priv', 'secret', 'log-secret');
do $$ begin
  assert pg_temp.denied($q$insert into wander.docs (collection, id, data) values ('itinerary_events', 'priv', '{"trip_id": "pt", "title": "x"}')
    on conflict (collection, id) do update set data = excluded.data$q$), 'no upsert over a hidden event';
end $$;
reset role;
do $$ begin
  assert (select data ->> 'title' from wander.docs where id = 'priv') = 'Museum', 'untouched';
  assert (select count(*) from wander.docs where id in ('secret', 'log-secret')) = 2, 'still there';
  assert not (select data -> 'viewers' ? 'forged' from wander.docs where id = 'log-priv'), 'viewers are worked out here';
end $$;
set role authenticated;

-- Nate can edit it, but not edit himself out of sight of something he didn't make.
select pg_temp.as_user(3);
update wander.docs set data = data || '{"title": "Museum at 1"}' where id = 'priv';
do $$ begin
  assert (select data ->> 'title' from wander.docs where id = 'priv') = 'Museum at 1', 'Nate edits it';
  assert pg_temp.denied($q$update wander.docs set data = data || '{"assigned_to": []}' where id = 'priv'$q$), 'and stays on it';
end $$;

-- An ordinary event made private later takes its old log lines with it, and gives them back.
select pg_temp.as_user(1);
update wander.docs set data = data || jsonb_build_object('visibility', 'secret', 'assigned_to', jsonb_build_array(pg_temp.u(1))) where id = 'open';
do $$ begin assert not pg_temp.sees(2, 'open') and not pg_temp.sees(2, 'log-open') and pg_temp.sees(1, 'log-open'), 'old lines hidden'; end $$;
select pg_temp.as_user(1);
update wander.docs set data = data || '{"visibility": null}' where id = 'open';
do $$ begin assert pg_temp.sees(2, 'open') and pg_temp.sees(2, 'log-open'), 'and back'; end $$;

-- Deleted: its lines, old and new, stay with the same people; so does bringing it back.
select pg_temp.as_user(1);
do $$ declare d jsonb; begin
  select data into d from wander.docs where id = 'secret';
  delete from wander.docs where id = 'secret';
  perform pg_temp.logged('log-gone', 'set', 'secret', 1, d);
  update wander.docs set data = data || '{"undone": true}' where id = 'log-secret';
  assert pg_temp.sees(3, 'log-gone') and not pg_temp.sees(2, 'log-gone') and not pg_temp.sees(2, 'log-secret'), 'lines of a deleted secret';
  perform pg_temp.as_user(1);
  insert into wander.docs (collection, id, data) values ('itinerary_events', 'secret', d);
  assert not pg_temp.sees(2, 'secret') and pg_temp.sees(3, 'secret'), 'undo brings it back as it was';
end $$;
reset role;

-- Notifications carry the same people, under a kind an older notifier ignores.
do $$ begin
  assert (select count(*) from notify.events where app = 'wander' and ref ->> 'summary' = 'about priv' and kind = 'activity_private' and ref -> 'viewers' ? pg_temp.u(3)) = 1, 'private news';
  assert (select count(*) from notify.events where app = 'wander' and ref ->> 'summary' = 'about open' and kind = 'activity' and not ref ? 'viewers') = 1, 'ordinary news';
end $$;
delete from notify.events where ref ->> 'trip_id' = 'pt';
\echo wander private events: all checks passed
