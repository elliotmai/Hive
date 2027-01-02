/* Coop headcount: a per-day call counter so the vision endpoint can't run away. Service role only. */
create table brain.coop_count_calls (
  day date primary key,
  n   integer not null default 0
);
alter table brain.coop_count_calls enable row level security;
revoke all on brain.coop_count_calls from public, anon, authenticated;

/* Count one call for today; false once `lim` calls have been made. */
create function brain.coop_count_tick(lim integer) returns boolean
language sql volatile security definer set search_path = '' as $$
  with t as (
    insert into brain.coop_count_calls (day, n) values (current_date, 1)
    on conflict (day) do update set n = brain.coop_count_calls.n + 1
      where brain.coop_count_calls.n < lim
    returning n)
  select exists (select 1 from t)
$$;
revoke all on function brain.coop_count_tick(integer) from public, anon, authenticated;
grant execute on function brain.coop_count_tick(integer) to service_role;
