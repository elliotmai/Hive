-- Wander on a household screen opened by a face (see 20261227170000_face_sessions.sql):
-- a face sign-in sees the trip like anyone on it, but none of the events with a
-- visibility ("people" or "secret"), so a shared screen never shows them, even as
-- the person they belong to. Everything else is unchanged.
create or replace function wander.can_read(col text, rid text, d jsonb, trip text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case col
    when 'profiles' then wander.knows(rid)
    when 'friendships' then d -> 'users' ? wander.me()
    when 'calendar_tokens' then d ->> 'created_by' = wander.me()
    when 'app_tokens' then d ->> 'created_by' = wander.me()
    when 'itinerary_events' then coalesce(wander.event_viewers(d) ? wander.me(), true)
      and (wander.event_viewers(d) is null or not core.is_face_session())
      and (wander.is_traveller(trip) or wander.is_observer(trip))
    when 'trip_activity' then coalesce(d -> 'viewers' ? wander.me(), true)
      and ((d -> 'viewers') is null or not core.is_face_session())
      and (wander.is_traveller(trip) or wander.is_observer(trip))
    else wander.is_traveller(trip) or wander.is_observer(trip)
  end
$$;
