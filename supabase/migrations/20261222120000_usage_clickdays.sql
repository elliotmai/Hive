-- Insights loupe: taps day by day, so the ruler can scrub the heat map.
--
-- Same rules as core.usage_clickmap (one household, optionally one person, at
-- most 90 days, service role only), but one entry per day (Central time) with
-- that day's counts and its taps binned to a 4% grid (at most 150 bins a day).
-- Only where and when, never anything typed. Additive: nothing existing changes.

create function core.usage_clickdays(hid uuid, uid uuid, app_ text, screen_ text, device_ text, days integer)
returns jsonb
language sql stable set search_path = '' as $$
  with here as (
    select (at at time zone 'America/Chicago')::date as d, kind, x, y
    from usage.events
    where household_id = hid and (uid is null or user_id = uid) and app = app_
      and kind in ('tap', 'dead_tap', 'rage_tap') and x is not null and y is not null
      and at >= now() - make_interval(days => greatest(1, least(days, 90)))
      and (screen_ is null or screen is not distinct from screen_)
      and (device_ is null or device = device_)
  ),
  binned as (
    select d, px, py, n, row_number() over (partition by d order by n desc) as rn
    from (select d, round(x / 4) * 4 as px, round(y / 4) * 4 as py, count(*) as n from here group by 1, 2, 3) b
  ),
  totals as (
    select d, count(*) as taps,
           count(*) filter (where kind = 'dead_tap') as dead,
           count(*) filter (where kind = 'rage_tap') as rage
    from here group by d
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', t.d, 'taps', t.taps, 'dead', t.dead, 'rage', t.rage,
    'bins', coalesce((select jsonb_agg(jsonb_build_object('x', b.px, 'y', b.py, 'n', b.n) order by b.n desc)
                      from binned b where b.d = t.d and b.rn <= 150), '[]')
  ) order by t.d), '[]')
  from totals t;
$$;

revoke execute on function core.usage_clickdays(uuid, uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function core.usage_clickdays(uuid, uuid, text, text, text, integer) to service_role;
