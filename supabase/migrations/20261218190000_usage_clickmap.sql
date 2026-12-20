-- Insights click map: where on a screen people tap, drawn over that screen.
--
-- public/hive-track.js already keeps x and y (percent of the viewport) on
-- every tap, dead tap and rage tap. This reads them back for one app, binned
-- to a 2% grid so a heat map stays small, with the screens that have taps and
-- the devices they came from. Dead and rage taps come back as their own spots, one per thing tapped
-- (who, how many, when last) so Insights can draw them as dots you can open.
--
-- Same rules as core.usage_insights: one household, optionally one person,
-- at most 90 days, and only Hive's server (service role) may call it.

create function core.usage_clickmap(hid uuid, uid uuid, app_ text, screen_ text, device_ text, days integer)
returns jsonb
language sql stable set search_path = '' as $$
  with e as (
    select * from usage.events
    where household_id = hid and (uid is null or user_id = uid) and app = app_
      and kind in ('tap', 'dead_tap', 'rage_tap') and x is not null and y is not null
      and at >= now() - make_interval(days => greatest(1, least(days, 90)))
  ),
  here as (
    select * from e
    where (screen_ is null or screen is not distinct from screen_)
      and (device_ is null or device = device_)
  )
  select jsonb_build_object(
    'screens', coalesce((select jsonb_agg(s order by s.taps desc) from (
       select screen, count(*) as taps,
              count(*) filter (where kind = 'dead_tap') as dead,
              count(*) filter (where kind = 'rage_tap') as rage,
              count(distinct user_id) as people
       from e where device_ is null or device = device_
       group by screen order by taps desc limit 30) s), '[]'),
    'devices', coalesce((select jsonb_agg(d order by d.taps desc) from (
       select coalesce(device, 'unknown') as device, count(*) as taps
       from e where screen_ is null or screen is not distinct from screen_
       group by 1) d), '[]'),
    'heat', coalesce((select jsonb_agg(h) from (
       select round(x / 2) * 2 as x, round(y / 2) * 2 as y, count(*) as n
       from here group by 1, 2 order by n desc limit 1500) h), '[]'),
    'spots', coalesce((select jsonb_agg(p order by p.n desc) from (
       select kind, target, round(avg(x))::int as x, round(avg(y))::int as y, count(*) as n,
              count(distinct user_id) as people,
              (array_agg(distinct user_id) filter (where user_id is not null))[1:6] as who,
              max(at) as last,
              (array_agg(extract(hour from at at time zone 'America/Chicago')::int order by at desc))[1:40] as hours
       from here where kind in ('dead_tap', 'rage_tap')
       -- One spot per thing tapped; taps on nothing named group by where they landed.
       group by kind, target, case when target is null then round(x / 6) end, case when target is null then round(y / 6) end
       order by n desc limit 60) p), '[]'),
    'targets', coalesce((select jsonb_agg(t order by t.n desc) from (
       select target, count(*) as n, round(avg(x))::int as x, round(avg(y))::int as y
       from here where kind = 'tap' and target is not null
       group by target order by n desc limit 12) t), '[]'),
    'taps', (select count(*) from here)
  );
$$;

revoke execute on function core.usage_clickmap(uuid, uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function core.usage_clickmap(uuid, uuid, text, text, text, integer) to service_role;
