/*
 * Plug requests: "Alexa, turn off the laundry room light".
 *
 * Hive never reaches into the house. A request waits here for a few seconds;
 * Home Assistant at home collects it (an outbound call to /api/plugs) and
 * reports whether the plug changed. Only three plugs are allowed, and only on
 * or off. A request not collected in 30 seconds expires and is never run late.
 *
 *   plug_request / plug_status   a household member (or screen account) asks and waits
 *   plug_collect / plug_report   Home Assistant's queue key only (service role)
 */
create table brain.plug_requests (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references core.households (id) on delete cascade,
  plug         text not null check (plug in ('Living Room Light 1', 'Living Room Light 2', 'Laundry Room Light')),
  action       text not null check (action in ('on', 'off')),
  status       text not null default 'pending' check (status in ('pending', 'claimed', 'done', 'failed', 'expired')),
  requested_by uuid,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '30 seconds',
  claimed_at   timestamptz,
  result_at    timestamptz,
  changed      boolean,
  detail       text check (length(detail) <= 200)
);
create index plug_requests_open on brain.plug_requests (household_id, created_at) where status in ('pending', 'claimed');

alter table brain.plug_requests enable row level security;
revoke all on brain.plug_requests from public, anon, authenticated;

/* Ask for a plug to be switched. At most 10 asks a minute per household. */
create function brain.plug_request(p text, act text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare hid uuid := core.my_household(); rid uuid;
begin
  if hid is null or auth.uid() is null then raise exception 'Not in a household'; end if;
  if (select count(*) from brain.plug_requests where household_id = hid and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Too many plug requests; wait a minute';
  end if;
  delete from brain.plug_requests where household_id = hid and created_at < now() - interval '1 day';
  -- A newer ask for the same plug replaces one still waiting.
  update brain.plug_requests set status = 'expired', result_at = now()
    where household_id = hid and plug = p and status = 'pending';
  insert into brain.plug_requests (household_id, plug, action, requested_by) values (hid, p, act, auth.uid()) returning id into rid;
  return rid;
end $$;

/* Where a request stands, for the household that made it. */
create function brain.plug_status(rid uuid) returns table (status text, changed boolean, detail text)
language sql stable security definer set search_path = '' as $$
  select case when r.status = 'pending' and r.expires_at < now() then 'expired' else r.status end,
         r.changed, r.detail
  from brain.plug_requests r where r.id = rid and r.household_id = core.my_household()
$$;

/* Home Assistant: take the waiting requests (each is handed out once). */
create function brain.plug_collect(hid uuid) returns table (id uuid, plug text, action text, created_at timestamptz, expires_at timestamptz)
language sql volatile security definer set search_path = '' as $$
  update brain.plug_requests r set status = 'claimed', claimed_at = now()
  where r.household_id = hid and r.status = 'pending' and r.expires_at > now()
  returning r.id, r.plug, r.action, r.created_at, r.expires_at
$$;

/* Home Assistant: what happened. Only a claimed request, once. */
create function brain.plug_report(rid uuid, hid uuid, ok boolean, did_change boolean, note text) returns boolean
language sql volatile security definer set search_path = '' as $$
  with u as (
    update brain.plug_requests set status = case when ok then 'done' else 'failed' end, result_at = now(),
           changed = did_change, detail = left(note, 200)
    where id = rid and household_id = hid and status = 'claimed' returning 1)
  select exists (select 1 from u)
$$;

revoke all on function brain.plug_request(text, text), brain.plug_status(uuid), brain.plug_collect(uuid), brain.plug_report(uuid, uuid, boolean, boolean, text) from public, anon;
grant execute on function brain.plug_request(text, text), brain.plug_status(uuid) to authenticated;
grant execute on function brain.plug_collect(uuid), brain.plug_report(uuid, uuid, boolean, boolean, text) to service_role;
