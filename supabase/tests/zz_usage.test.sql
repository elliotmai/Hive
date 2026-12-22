\set ON_ERROR_STOP on
\o /dev/null
-- Usage: only the server records and reads; turning it off forgets and stops;
-- insights stay inside one household and can be narrowed to one person.
insert into auth.users (id, email, email_confirmed_at) values
  ('d0d0d0d0-0000-0000-0000-000000000001', 'ana@usage.test', now()),
  ('d0d0d0d0-0000-0000-0000-000000000002', 'ben@usage.test', now());
set role authenticated;
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-0000-0000-000000000001', false);
create temp table uh as select core.create_household('Usage home') as id;
grant select on uh to authenticated, service_role;

-- People can't touch it directly, or through the functions.
do $$ begin
  perform * from usage.events;
  raise exception 'people can read usage.events';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform core.usage_record('[]'::jsonb);
  raise exception 'people can call usage_record';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform core.usage_insights(null, null, null, 30);
  raise exception 'people can call usage_insights';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform core.usage_clickmap(null, null, 'hive', null, null, 30);
  raise exception 'people can call usage_clickmap';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform core.usage_clickdays(null, null, 'hive', null, null, 30);
  raise exception 'people can call usage_clickdays';
exception when insufficient_privilege then null; end $$;
reset role;

set role service_role;
select core.usage_record(jsonb_build_array(
  jsonb_build_object('user_id', 'd0d0d0d0-0000-0000-0000-000000000001', 'household_id', (select id from uh), 'app', 'kitchenhub', 'session', 's1', 'kind', 'screen', 'screen', 'Recipes', 'prev', 'Dashboard', 'device', 'phone'),
  jsonb_build_object('user_id', 'd0d0d0d0-0000-0000-0000-000000000001', 'household_id', (select id from uh), 'app', 'kitchenhub', 'session', 's1', 'kind', 'tap', 'screen', 'Recipes', 'target', 'add-recipe', 'x', 50, 'y', 90),
  jsonb_build_object('user_id', 'd0d0d0d0-0000-0000-0000-000000000002', 'household_id', (select id from uh), 'app', 'kitchenhub', 'session', 's2', 'kind', 'rage_tap', 'screen', 'Recipes', 'target', 'save'),
  jsonb_build_object('user_id', 'd0d0d0d0-0000-0000-0000-000000000002', 'household_id', (select id from uh), 'app', 'kitchenhub', 'session', 's2', 'kind', 'tap', 'screen', 'Old', 'target', 'gone', 'at', now() - interval '40 days')
));
do $$ declare j jsonb := core.usage_insights((select id from uh), null, null, 30); begin
  if (j->'totals'->>'events')::int <> 3 then raise exception 'expected 3 recent events, got %', j->'totals'; end if;
  if jsonb_array_length(j->'paths') <> 1 then raise exception 'expected one path'; end if;
  if jsonb_array_length(j->'friction') <> 1 then raise exception 'expected one friction row'; end if;
  if j->'faded'->0->>'target' <> 'gone' then raise exception 'expected faded gone: %', j->'faded'; end if;
end $$;
do $$ declare j jsonb := core.usage_insights((select id from uh), 'd0d0d0d0-0000-0000-0000-000000000001', null, 30); begin
  if (j->'totals'->>'events')::int <> 2 then raise exception 'one person should see 2, got %', j->'totals'; end if;
end $$;
do $$ declare j jsonb := core.usage_insights('00000000-0000-0000-0000-00000000dead', null, null, 30); begin
  if (j->'totals'->>'events')::int <> 0 then raise exception 'another household sees events'; end if;
end $$;

-- Click map: taps with a place, for one app, binned; dead taps as spots.
select core.usage_record(jsonb_build_array(
  jsonb_build_object('user_id', 'd0d0d0d0-0000-0000-0000-000000000001', 'household_id', (select id from uh), 'app', 'kitchenhub', 'session', 's1', 'kind', 'dead_tap', 'screen', 'Recipes', 'target', 'Week', 'x', 21, 'y', 33, 'device', 'phone'),
  jsonb_build_object('user_id', 'd0d0d0d0-0000-0000-0000-000000000002', 'household_id', (select id from uh), 'app', 'kitchenhub', 'session', 's2', 'kind', 'dead_tap', 'screen', 'Recipes', 'target', 'Week', 'x', 22, 'y', 34, 'device', 'phone'),
  jsonb_build_object('user_id', 'd0d0d0d0-0000-0000-0000-000000000002', 'household_id', (select id from uh), 'app', 'kitchenhub', 'session', 's2', 'kind', 'tap', 'screen', 'Plan', 'target', 'add', 'x', 80, 'y', 90, 'device', 'desktop')
));
do $$ declare j jsonb := core.usage_clickmap((select id from uh), null, 'kitchenhub', 'Recipes', 'phone', 30); begin
  if (j->>'taps')::int <> 2 then raise exception 'click map: expected 2 phone taps on Recipes, got %', j->'taps'; end if;
  if jsonb_array_length(j->'spots') <> 1 or (j->'spots'->0->>'n')::int <> 2 or (j->'spots'->0->>'people')::int <> 2 then
    raise exception 'click map: expected one dead spot of 2 from 2 people: %', j->'spots'; end if;
end $$;
do $$ declare j jsonb := core.usage_clickmap((select id from uh), null, 'kitchenhub', null, null, 30); begin
  if jsonb_array_length(j->'devices') < 2 then raise exception 'click map: expected phone and desktop: %', j->'devices'; end if;
end $$;
do $$ declare j jsonb := core.usage_clickmap('00000000-0000-0000-0000-00000000dead', null, 'kitchenhub', null, null, 30); begin
  if (j->>'taps')::int <> 0 then raise exception 'click map: another household sees taps'; end if;
end $$;
do $$ declare j jsonb := core.usage_clickdays((select id from uh), null, 'kitchenhub', 'Recipes', 'phone', 30); begin
  if jsonb_array_length(j) <> 1 then raise exception 'click days: expected one day, got %', j; end if;
  if (j->0->>'taps')::int <> 2 or (j->0->>'dead')::int <> 2 or jsonb_array_length(j->0->'bins') <> 1 then
    raise exception 'click days: expected 2 dead taps in one bin: %', j; end if;
end $$;
do $$ declare j jsonb := core.usage_clickdays('00000000-0000-0000-0000-00000000dead', null, 'kitchenhub', null, null, 30); begin
  if jsonb_array_length(j) <> 0 then raise exception 'click days: another household sees taps'; end if;
end $$;
delete from usage.events where session in ('s1', 's2') and kind in ('dead_tap') ;
delete from usage.events where screen = 'Plan';

-- A bad kind is refused by the table.
do $$ begin
  perform core.usage_record('[{"app":"kitchenhub","session":"s9","kind":"keystroke"}]'::jsonb);
  raise exception 'bad kind accepted';
exception when check_violation then null; end $$;

-- Off: forgets and stops.
select core.usage_set_on('d0d0d0d0-0000-0000-0000-000000000002', false);
do $$ begin
  if core.usage_is_on('d0d0d0d0-0000-0000-0000-000000000002') then raise exception 'still on'; end if;
  if exists (select 1 from usage.events where user_id = 'd0d0d0d0-0000-0000-0000-000000000002') then raise exception 'not forgotten'; end if;
  if core.usage_record(jsonb_build_array(jsonb_build_object('user_id', 'd0d0d0d0-0000-0000-0000-000000000002', 'app', 'kitchenhub', 'session', 's3', 'kind', 'tap'))) <> 0 then
    raise exception 'recorded someone who turned it off'; end if;
end $$;
select core.usage_set_on('d0d0d0d0-0000-0000-0000-000000000002', true);

-- Rollup folds old days into counts and deletes them.
update usage.events set at = now() - interval '100 days' where target = 'add-recipe';
select usage.rollup();
do $$ begin
  if exists (select 1 from usage.events where target = 'add-recipe') then raise exception 'old event not deleted'; end if;
  if not exists (select 1 from usage.daily where target = 'add-recipe' and n = 1) then raise exception 'old event not rolled up'; end if;
end $$;
do $$ begin
  if core.usage_forget('d0d0d0d0-0000-0000-0000-000000000001') <> 0 then null; end if;
end $$;
reset role;
\o
\echo usage ok
