/*
 * The coop's flock size, from GalaxyFarm, for the door camera's headcount check.
 *
 * Reads only: the one active laying flock kept in the coop (species chicken,
 * purpose laying, a zone whose name has "coop"), never meat birds, chicks or
 * other flocks. The count is the way GalaxyFarm derives it: opening count plus
 * its adjustment log up to now (added/hatched +, died/predator/culled/sold/
 * moved out/processed -, moved in +). More or fewer than one matching flock
 * is an error, not a guess. Service role only.
 *
 * plpgsql, so it also installs where GalaxyFarm's schema isn't (the dev
 * database); there it fails when called, which the endpoint reports.
 */
create function brain.coop_flock() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record; n int;
begin
  select count(*) into n from galaxyfarm.flocks f
    where f.deleted_at is null and f.active and f.species = 'chicken' and f.purpose = 'laying'
      and exists (select 1 from galaxyfarm.zones z where z.id = f.zone_id and z.name ilike '%coop%');
  if n <> 1 then
    return jsonb_build_object('error', case when n = 0 then 'No active laying flock is kept in the coop.' else 'More than one laying flock is kept in the coop.' end);
  end if;
  select f.name,
    f.opening_count + coalesce((select sum(case
        when a.flock_id = f.id then (case a.reason when 'added' then 1 when 'hatched' then 1 else -1 end) * a.quantity
        when a.reason = 'moved' and a.to_flock_id = f.id then a.quantity else 0 end)
      from galaxyfarm.flock_adjustments a
      where a.deleted_at is null and a.occurred_on <= now() and (a.flock_id = f.id or a.to_flock_id = f.id)), 0) as count,
    greatest(f.updated_at, coalesce((select max(a.updated_at) from galaxyfarm.flock_adjustments a
      where a.deleted_at is null and (a.flock_id = f.id or a.to_flock_id = f.id)), f.updated_at)) as updated
  into r
  from galaxyfarm.flocks f
  where f.deleted_at is null and f.active and f.species = 'chicken' and f.purpose = 'laying'
    and exists (select 1 from galaxyfarm.zones z where z.id = f.zone_id and z.name ilike '%coop%');
  return jsonb_build_object('name', r.name, 'count', r.count, 'updated', r.updated);
end $$;
revoke all on function brain.coop_flock() from public, anon, authenticated;
grant execute on function brain.coop_flock() to service_role;
