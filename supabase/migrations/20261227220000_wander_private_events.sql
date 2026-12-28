-- Wander: an event can be private.
--
-- An event's `visibility` says who can see it:
--   null      everyone on the trip, as before
--   'people'  the people it is for (assigned_to) and whoever made it; anyone
--             else planning over it learns that they're busy then, nothing more
--   'secret'  the same people; nobody else learns anything
--
-- The rule lives here, not in the app: a private event never reaches the
-- device of someone who can't see it. The trip's change log carries event
-- titles and undo copies, so each of its entries about a private event is
-- stamped with the same people (`viewers`) and follows the same rule. That
-- holds for older entries too when an event is made private later, and for
-- entries whose event is gone.
--
-- Nothing changes for events without a visibility.

/** Who can see an event: null for everyone on the trip. */
create function wander.event_viewers(d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when coalesce(d ->> 'visibility', '') = '' or coalesce(d -> 'assigned_to' ? '__all__', false) then null
    else case jsonb_typeof(d -> 'assigned_to')
           when 'array' then d -> 'assigned_to'
           when 'string' then jsonb_build_array(d ->> 'assigned_to')
           else '[]'::jsonb end
      || case when d ->> 'created_by' is null then '[]'::jsonb else jsonb_build_array(d ->> 'created_by') end
  end
$$;

create or replace function wander.can_read(col text, rid text, d jsonb, trip text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case col
    when 'profiles' then wander.knows(rid)
    when 'friendships' then d -> 'users' ? wander.me()
    when 'calendar_tokens' then d ->> 'created_by' = wander.me()
    when 'app_tokens' then d ->> 'created_by' = wander.me()
    when 'itinerary_events' then coalesce(wander.event_viewers(d) ? wander.me(), true)
      and (wander.is_traveller(trip) or wander.is_observer(trip))
    when 'trip_activity' then coalesce(d -> 'viewers' ? wander.me(), true)
      and (wander.is_traveller(trip) or wander.is_observer(trip))
    else wander.is_traveller(trip) or wander.is_observer(trip)
  end
$$;

/** The event a change log entry is about, from its undo steps. */
create function wander.activity_event(d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select op from jsonb_array_elements(case when jsonb_typeof(d -> 'undo' -> 'ops') = 'array' then d -> 'undo' -> 'ops' else '[]'::jsonb end) op
  where op ->> 'collection' = 'itinerary_events' limit 1
$$;

/** Stamps an entry with who can see its event. What the client sends is ignored. */
create function wander.stamp_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare op jsonb := wander.activity_event(new.data); ev jsonb; who jsonb;
begin
  if op is null then
    who := null;
  else
    select data into ev from wander.docs where collection = 'itinerary_events' and id = op ->> 'docId';
    if ev is null and op ->> 'op' = 'set' then ev := op -> 'data'; end if; -- just deleted: the undo copy says
    if ev is not null then who := wander.event_viewers(ev);
    elsif tg_op = 'UPDATE' then who := old.data -> 'viewers'; end if;      -- long gone: stays as it was
  end if;
  new.data := new.data - 'viewers';
  if who is not null then new.data := new.data || jsonb_build_object('viewers', who); end if;
  return new;
end $$;
-- After docs_guard (triggers run in name order), before the row is stored.
create trigger docs_viewers before insert or update on wander.docs
  for each row when (new.collection = 'trip_activity') execute function wander.stamp_activity();

/** An event became private, public, or for other people: its entries follow. */
create function wander.restamp_event() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and wander.event_viewers(new.data) is not distinct from wander.event_viewers(old.data) then return null; end if;
  -- Writing the row is enough: stamp_activity works the people out again.
  update wander.docs a set data = a.data
   where a.collection = 'trip_activity' and a.trip_id = new.trip_id
     and wander.activity_event(a.data) ->> 'docId' = new.id
     and (a.data -> 'viewers') is distinct from wander.event_viewers(new.data);
  return null;
end $$;
create trigger docs_event_viewers after insert or update on wander.docs
  for each row when (new.collection = 'itinerary_events') execute function wander.restamp_event();

/**
 * When the travelers on this trip are busy with something you can't see.
 * Only the person, the day and the hours. Secret events are never here.
 */
create function wander.busy_on_trip(trip text) returns table (user_id text, date text, start_time text, end_time text)
language sql stable security definer set search_path = '' as $$
  select distinct p.who, e.data ->> 'date', e.data ->> 'time', e.data ->> 'end_time'
  from wander.docs e
  cross join lateral jsonb_array_elements_text(wander.event_viewers(e.data || '{"created_by": null}')) p(who)
  where wander.is_traveller(trip)
    and e.collection = 'itinerary_events' and e.trip_id = trip
    and e.data ->> 'visibility' = 'people'
    and not (wander.event_viewers(e.data) ? wander.me())
  order by 1, 2, 3, 4
$$;

revoke execute on function wander.event_viewers(jsonb), wander.activity_event(jsonb), wander.stamp_activity(), wander.restamp_event(),
  wander.busy_on_trip(text) from public, anon, authenticated;
grant execute on function wander.busy_on_trip(text) to authenticated;
grant execute on function wander.event_viewers(jsonb), wander.activity_event(jsonb), wander.busy_on_trip(text) to service_role;

-- Phone notifications: news about a private event is only for the people who
-- can see it. It goes out as its own kind, so a notifier that doesn't know
-- about private events yet sends nothing rather than telling everyone.
create or replace function notify.on_wander() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  -- Who did it: the signed-in person, or for a change made on someone's
  -- behalf (Hive Brain, the service role) the actor the activity log names.
  actor uuid := coalesce(auth.uid(), case when new.data ->> 'actor_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                          then (new.data ->> 'actor_id')::uuid end);
begin
  begin
    if current_setting('wander.trusted', true) = 'on' then return null; end if;
    if new.collection = 'trip_activity' then
      if new.data ->> 'entity' in ('event', 'poll', 'trip')
         and not (new.data ->> 'entity' = 'poll' and new.data ->> 'action' <> 'create') then
        insert into notify.events (app, kind, actor, ref) values ('wander',
          case when new.data ? 'viewers' then 'activity_private' else 'activity' end, actor, jsonb_strip_nulls(jsonb_build_object(
          'trip_id', new.data ->> 'trip_id', 'entity', new.data ->> 'entity', 'action', new.data ->> 'action',
          'summary', left(new.data ->> 'summary', 200), 'actor_name', left(new.data ->> 'actor_name', 80),
          'viewers', new.data -> 'viewers')));
      end if;
    elsif new.collection = 'trip_members' then
      if new.data ->> 'user_id' is distinct from auth.uid()::text then
        insert into notify.events (app, kind, actor, ref) values ('wander', 'added', auth.uid(), jsonb_build_object(
          'trip_id', new.data ->> 'trip_id', 'user_id', new.data ->> 'user_id'));
      end if;
    end if;
  exception when others then null;
  end;
  return null;
end $$;
