/*
 * Wander through the chatbot: read your trips, create one, add flights and
 * other travel, stays, itinerary events and ideas.
 *
 * Records keep exactly the shape Wander's own screens write (wander.docs, one
 * row per document; tripplan/src/lib/travel.js, ItineraryTab.jsx, IdeasTab.jsx),
 * and every addition is logged to the trip's History with an undo, as the
 * app's own changes are (tripplan/src/lib/activity.js). Everything runs as the
 * person (./person.mjs), so wander.guard decides what they may change.
 */
import { clip, isDate, isLocalDateTime, isTime, isTimeZone, listOf, todayIn } from './util.mjs';

export const TRANSPORTS = ['flight', 'train', 'bus', 'car', 'ferry', 'subway', 'taxi', 'walk', 'other'];
export const EVENT_TYPES = ['activity', 'food', 'transport', 'accommodation', 'note'];

const ts = (now) => ({ $ts: now });

/* ---------------------------------------------------------------- reads -- */

export async function loadTrips(tx) {
  // Row security leaves only the trips this person travels on or follows.
  const trips = await tx`select id, data from wander.docs where collection = 'trips'`;
  if (!trips.length) return [];
  const ids = trips.map((t) => t.id);
  const people = await tx`select collection, data ->> 'trip_id' as trip_id, data ->> 'user_id' as user_id
                          from wander.docs where collection in ('trip_members', 'trip_observers') and data ->> 'trip_id' = any(${ids})`;
  const uids = [...new Set([...people.map((p) => p.user_id), ...trips.map((t) => t.data.created_by)].filter(Boolean))];
  const names = uids.length
    ? await tx`select id, coalesce(data ->> 'full_name', data ->> 'display_name', data ->> 'name', split_part(data ->> 'email', '@', 1)) as name
               from wander.docs where collection = 'profiles' and id = any(${uids})`
    : [];
  const nameOf = Object.fromEntries(names.map((n) => [n.id, n.name]));
  return trips.map((t) => {
    const mine = people.filter((p) => p.trip_id === t.id);
    const travelers = [...new Set([t.data.created_by, ...mine.filter((p) => p.collection === 'trip_members').map((p) => p.user_id)].filter(Boolean))];
    return {
      id: t.id,
      ...t.data,
      travelers: travelers.map((id) => ({ id, name: nameOf[id] || 'Someone' })),
      observers: mine.filter((p) => p.collection === 'trip_observers').map((p) => ({ id: p.user_id, name: nameOf[p.user_id] || 'Someone' })),
    };
  });
}

/** Trips, soonest first; past ones only when asked. */
export function tripsList(trips, { query, includePast = false, today }) {
  const q = (query || '').trim().toLowerCase();
  return trips
    .filter((t) => !q || `${t.name} ${t.destination}`.toLowerCase().includes(q))
    .filter((t) => includePast || !t.end_date || t.end_date >= today)
    .sort((a, b) => String(a.start_date || '9999').localeCompare(String(b.start_date || '9999')));
}

const tripLine = (t, uid) => {
  const when = t.start_date ? `${t.start_date}${t.end_date ? ` to ${t.end_date}` : ''}` : 'dates not set';
  const role = t.travelers.some((p) => p.id === uid) ? 'you travel' : 'you follow it';
  return `- ${t.cover_emoji ? `${t.cover_emoji} ` : ''}${t.name}${t.destination ? `, ${t.destination}` : ''} · ${when}${t.timezone ? ` · ${t.timezone}` : ''} · ${role}\n  id ${t.id} · travelers: ${t.travelers.map((p) => p.name).join(', ') || 'none'}`;
};

async function tripDetail(tx, tripId) {
  const rows = await tx`select collection, id, data from wander.docs
                        where trip_id = ${tripId} and collection in ('trip_legs', 'travel_details', 'trip_accommodations', 'itinerary_events', 'brainstorm_ideas')`;
  return rows;
}

export function detailText(trip, rows) {
  const name = (id) => trip.travelers.find((p) => p.id === id)?.name || 'someone';
  const legs = [];
  for (const r of rows) {
    if (r.collection === 'trip_legs') legs.push({ ...r.data, id: r.id, who: (r.data.traveler_ids || []).map(name) });
    if (r.collection === 'travel_details') for (const l of r.data.legs || []) legs.push({ ...l, who: [name(r.data.user_id)] });
  }
  legs.sort((a, b) => String(a.depart_at).localeCompare(String(b.depart_at)));
  const stays = rows.filter((r) => r.collection === 'trip_accommodations').map((r) => ({ ...r.data, id: r.id }))
    .sort((a, b) => String(a.check_in).localeCompare(String(b.check_in)));
  const events = rows.filter((r) => r.collection === 'itinerary_events').map((r) => ({ ...r.data, id: r.id }))
    .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`));
  const ideas = rows.filter((r) => r.collection === 'brainstorm_ideas').map((r) => ({ ...r.data, id: r.id }));
  const out = [tripLine(trip, null).replace(/ · you follow it/, ''), ''];
  out.push(legs.length ? 'Travel:' : 'Travel: none yet');
  for (const l of legs) {
    out.push(`- ${l.transport || 'travel'} ${l.number || ''} ${l.from || '?'} → ${l.to || '?'}, departs ${l.depart_at || '?'} ${l.depart_tz || ''}, arrives ${l.arrive_at || '?'} ${l.arrive_tz || ''} · ${l.who.join(', ')}${l.id ? ` · id ${l.id}` : ' (entered in Wander per traveler: change it there)'}`.replace(/\s+/g, ' '));
  }
  out.push(stays.length ? 'Stays:' : 'Stays: none yet');
  for (const s of stays) out.push(`- ${s.name || 'Stay'}${s.address ? `, ${s.address}` : ''} · ${s.check_in || '?'} to ${s.check_out || '?'} · id ${s.id}`);
  out.push(events.length ? 'Itinerary:' : 'Itinerary: empty');
  for (const e of events) out.push(`- ${e.date}${e.time ? ` ${e.time}` : ''} · ${e.title}${e.location ? ` @ ${e.location}` : ''} (${e.type || 'activity'})${e.visibility ? ' · PRIVATE: only the people it is for can see it, do not mention it to others' : ''} · id ${e.id}`);
  if (ideas.length) out.push('Ideas:', ...ideas.map((i) => `- ${i.title}${i.date ? ` (${i.date})` : ''} · ${(i.liked_by || []).length} like${(i.liked_by || []).length === 1 ? '' : 's'} · id ${i.id}`));
  return out.join('\n');
}

/* --------------------------------------------------------- write plans -- */

/** The trip a write names, if this person travels on it; else { error }. */
export function travelerTrip(trips, tripId, uid) {
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return { error: `No trip with id ${tripId} that you can see. Call wander_trips for the ids.` };
  if (!trip.travelers.some((p) => p.id === uid)) return { error: `You follow "${trip.name}" but don't travel on it, so you can't add to it.` };
  return { trip };
}

/** Names ("me", "Nate", "Eli Mai") → traveler ids on the trip; else { error }. */
export function resolveTravelers(trip, names, uid) {
  const want = listOf(names).map((n) => String(n).trim()).filter(Boolean);
  if (!want.length) return { ids: [uid] };
  const ids = [];
  for (const n of want) {
    const low = n.toLowerCase();
    if (['me', 'myself', 'i'].includes(low)) { ids.push(uid); continue; }
    const hits = trip.travelers.filter((p) => {
      const full = String(p.name || '').toLowerCase();
      return full === low || full.split(/\s+/)[0] === low;
    });
    if (hits.length !== 1) {
      return { error: `${hits.length ? 'More than one' : 'No'} traveler on "${trip.name}" matches "${n}". Travelers: ${trip.travelers.map((p) => p.name).join(', ')}.` };
    }
    ids.push(hits[0].id);
  }
  return { ids: [...new Set(ids)] };
}

export function planTravel(a, { trips, uid, existing = [] }) {
  const { trip, error } = travelerTrip(trips, a.trip_id, uid);
  if (error) return { error };
  const who = resolveTravelers(trip, a.travelers, uid);
  if (who.error) return who;
  const transport = TRANSPORTS.includes(a.transport) ? a.transport : 'flight';
  for (const [k, v] of [['depart_at', a.depart_at], ['arrive_at', a.arrive_at]]) {
    if (v && !isLocalDateTime(v)) return { error: `${k} must be the local wall-clock time as YYYY-MM-DDTHH:mm, like 2027-03-12T07:05.` };
  }
  if (!a.depart_at) return { error: 'depart_at is needed (local time at the departure airport, YYYY-MM-DDTHH:mm).' };
  for (const [k, v] of [['depart_tz', a.depart_tz], ['arrive_tz', a.arrive_tz]]) {
    if (v && !isTimeZone(v)) return { error: `${k} must be an IANA time zone such as America/Chicago or Europe/Lisbon.` };
  }
  const data = {
    trip_id: trip.id,
    traveler_ids: who.ids,
    transport,
    number: clip(a.number, 40),
    from: clip(a.from, 80),
    to: clip(a.to, 80),
    depart_at: a.depart_at,
    arrive_at: a.arrive_at || '',
    depart_tz: a.depart_tz || '',
    arrive_tz: a.arrive_tz || '',
    notes: clip(a.notes, 1000),
  };
  const warnings = [];
  const dup = existing.find((l) => l.number && l.number.replace(/\s/g, '').toUpperCase() === data.number.replace(/\s/g, '').toUpperCase()
    && String(l.depart_at).slice(0, 10) === data.depart_at.slice(0, 10));
  if (dup) warnings.push(`"${trip.name}" already has ${data.number} on ${data.depart_at.slice(0, 10)}; this would add it a second time.`);
  if (trip.start_date && data.depart_at.slice(0, 10) < shiftDate(trip.start_date, -3)) warnings.push(`It departs before the trip starts (${trip.start_date}).`);
  if (trip.end_date && data.depart_at.slice(0, 10) > shiftDate(trip.end_date, 3)) warnings.push(`It departs after the trip ends (${trip.end_date}).`);
  const names = who.ids.map((id) => trip.travelers.find((p) => p.id === id)?.name || 'someone');
  const label = `${transport === 'flight' ? 'Flight' : transport[0].toUpperCase() + transport.slice(1)}${data.number ? ` ${data.number}` : ''}`;
  return {
    plan: { kind: 'travel', trip_id: trip.id, trip_name: trip.name, data, label },
    summary: [
      `Add to Wander, "${trip.name}", travel for ${names.join(', ')}:`,
      `${label}: ${data.from || '?'} → ${data.to || '?'}`,
      `Departs ${data.depart_at.replace('T', ' ')}${data.depart_tz ? ` (${data.depart_tz})` : ''}`,
      data.arrive_at ? `Arrives ${data.arrive_at.replace('T', ' ')}${data.arrive_tz ? ` (${data.arrive_tz})` : ''}` : 'Arrival time not given',
      ...(data.notes ? [`Notes: ${data.notes}`] : []),
    ].join('\n'),
    warnings,
  };
}

export function planStay(a, { trips, uid }) {
  const { trip, error } = travelerTrip(trips, a.trip_id, uid);
  if (error) return { error };
  const who = resolveTravelers(trip, a.travelers, uid);
  if (who.error) return who;
  if (!clip(a.name, 200)) return { error: 'A stay needs a name (the hotel or place).' };
  for (const k of ['check_in', 'check_out']) if (a[k] && !isDate(a[k])) return { error: `${k} must be YYYY-MM-DD.` };
  for (const k of ['check_in_time', 'check_out_time']) if (a[k] && !isTime(a[k])) return { error: `${k} must be HH:MM (24-hour).` };
  if (!a.check_in || !a.check_out) return { error: 'A stay needs check_in and check_out dates.' };
  if (a.check_out < a.check_in) return { error: 'check_out is before check_in.' };
  const data = {
    trip_id: trip.id,
    traveler_ids: who.ids,
    name: clip(a.name, 200),
    address: clip(a.address, 300),
    check_in: a.check_in,
    check_in_time: a.check_in_time || '',
    check_out: a.check_out,
    check_out_time: a.check_out_time || '',
    notes: clip(a.notes, 1000),
  };
  const names = who.ids.map((id) => trip.travelers.find((p) => p.id === id)?.name || 'someone');
  return {
    plan: { kind: 'stay', trip_id: trip.id, trip_name: trip.name, data, label: data.name },
    summary: [
      `Add to Wander, "${trip.name}", a stay for ${names.join(', ')}:`,
      `${data.name}${data.address ? `, ${data.address}` : ''}`,
      `Check in ${data.check_in}${data.check_in_time ? ` ${data.check_in_time}` : ''}, check out ${data.check_out}${data.check_out_time ? ` ${data.check_out_time}` : ''}`,
      ...(data.notes ? [`Notes: ${data.notes}`] : []),
    ].join('\n'),
    warnings: [],
  };
}

export function planEvent(a, { trips, uid }) {
  const { trip, error } = travelerTrip(trips, a.trip_id, uid);
  if (error) return { error };
  if (!clip(a.title, 200)) return { error: 'An event needs a title.' };
  if (!isDate(a.date)) return { error: 'date must be YYYY-MM-DD.' };
  for (const k of ['time', 'end_time']) if (a[k] && !isTime(a[k])) return { error: `${k} must be HH:MM (24-hour).` };
  const visibility = ['people', 'secret'].includes(a.visibility) ? a.visibility : null;
  // A private event nobody is named for is just theirs.
  let assigned = visibility ? [uid] : ['__all__'];
  if (listOf(a.for).length) {
    const who = resolveTravelers(trip, a.for, uid);
    if (who.error) return who;
    assigned = who.ids;
  }
  const data = {
    trip_id: trip.id,
    date: a.date,
    title: clip(a.title, 200),
    time: a.time || null,
    end_time: a.end_time || null,
    location: clip(a.location, 300) || null,
    notes: clip(a.notes, 2000) || null,
    type: EVENT_TYPES.includes(a.type) ? a.type : 'activity',
    assigned_to: assigned,
    ...(visibility ? { visibility } : {}),
    timezone: trip.timezone || null,
  };
  const warnings = [];
  if (trip.start_date && trip.end_date && (a.date < trip.start_date || a.date > trip.end_date)) {
    warnings.push(`${a.date} is outside the trip (${trip.start_date} to ${trip.end_date}).`);
  }
  return {
    plan: { kind: 'event', trip_id: trip.id, trip_name: trip.name, data, label: data.title },
    summary: [
      `Add to the "${trip.name}" itinerary:`,
      `${data.date}${data.time ? ` ${data.time}${data.end_time ? `–${data.end_time}` : ''}` : ''} · ${data.title} (${data.type})`,
      ...(data.location ? [`At ${data.location}`] : []),
      ...(data.notes ? [`Notes: ${data.notes}`] : []),
      ...(visibility ? [`${visibility === 'secret' ? 'Secret' : 'Private'}: only ${[...new Set([uid, ...assigned])].map((id) => (id === uid ? 'you' : trip.travelers.find((p) => p.id === id)?.name || 'someone')).join(', ')} can see it. ${visibility === 'secret' ? 'Nobody else is told anything.' : 'Others planning over it see “busy”.'}`] : []),
    ].join('\n'),
    warnings,
  };
}

export function planIdea(a, { trips, uid }) {
  const trip = trips.find((t) => t.id === a.trip_id);
  if (!trip) return { error: `No trip with id ${a.trip_id} that you can see. Call wander_trips for the ids.` };
  if (!clip(a.title, 200)) return { error: 'An idea needs a title.' };
  if (a.date && !isDate(a.date)) return { error: 'date must be YYYY-MM-DD.' };
  if (a.time && !isTime(a.time)) return { error: 'time must be HH:MM (24-hour).' };
  const links = listOf(a.links).map((l) => clip(l, 500)).filter((l) => /^https?:\/\//.test(l)).slice(0, 10);
  const data = {
    trip_id: trip.id,
    title: clip(a.title, 200),
    note: clip(a.note, 2000),
    links,
    url: '',
    category: EVENT_TYPES.includes(a.category) ? a.category : 'activity',
    date: a.date || '',
    time: a.time || '',
  };
  return {
    plan: { kind: 'idea', trip_id: trip.id, trip_name: trip.name, data, label: data.title },
    summary: [
      `Float an idea on "${trip.name}" for the group to upvote:`,
      `${data.title} (${data.category})${data.date ? ` · ${data.date}${data.time ? ` ${data.time}` : ''}` : ''}`,
      ...(data.note ? [data.note] : []),
      ...links,
    ].join('\n'),
    warnings: [],
  };
}

/**
 * A new trip, as Wander's New Trip screen makes it (tripplan
 * src/components/NewTripModal.jsx), with the person as its owner and the
 * friends they name added as travelers (TravelersTab.jsx addProfileToTrip).
 * `people` are those the person may add: their Wander friends and the people
 * they already travel with.
 */
export function planTrip(a, { uid, people = [], trips = [], tz = 'America/Chicago' }) {
  const name = clip(a.name, 120);
  const destination = clip(a.destination, 200);
  if (!name || !destination) return { error: 'A trip needs a name and a destination.' };
  for (const k of ['start_date', 'end_date']) if (a[k] && !isDate(a[k])) return { error: `${k} must be YYYY-MM-DD.` };
  if (a.start_date && a.end_date && a.end_date < a.start_date) return { error: 'end_date is before start_date.' };
  const timezone = a.timezone || tz;
  if (!isTimeZone(timezone)) return { error: 'timezone must be an IANA zone like America/Chicago (not CST).' };
  const emoji = clip(a.cover_emoji, 16) || '✈️';

  const others = [];
  for (const raw of listOf(a.travelers)) {
    const n = clip(raw, 100).toLowerCase();
    if (!n || n === 'me') continue;
    const hits = people.filter((p) => p.id !== uid && (p.name.toLowerCase() === n || p.name.toLowerCase().split(/\s+/)[0] === n));
    if (!hits.length) {
      const known = people.filter((p) => p.id !== uid).map((p) => p.name);
      return { error: `No Wander friend called "${raw}". You can add ${known.length ? known.join(', ') : 'nobody yet: add friends in Wander first'}.` };
    }
    if (hits.length > 1) return { error: `More than one friend is called "${raw}" (${hits.map((h) => h.name).join(', ')}). Use their full name.` };
    if (!others.some((o) => o.id === hits[0].id)) others.push(hits[0]);
  }

  const warnings = [];
  const same = trips.find((t) => t.name?.toLowerCase() === name.toLowerCase() && (!a.start_date || t.start_date === a.start_date));
  if (same) warnings.push(`You already have a trip called "${same.name}"${same.start_date ? ` (${same.start_date})` : ''}.`);

  const data = {
    name, destination,
    start_date: a.start_date || null,
    end_date: a.end_date || null,
    cover_emoji: emoji,
    timezone,
    lat: null, lon: null,
  };
  const when = data.start_date ? `${data.start_date}${data.end_date ? ` to ${data.end_date}` : ''}` : 'no dates yet';
  return {
    plan: { kind: 'trip', data, member_ids: others.map((o) => o.id), label: name, trip_name: name },
    summary: [
      `Create a new Wander trip:`,
      `${emoji} ${name}, ${destination} · ${when} · ${timezone}`,
      `Travelers: you (owner)${others.length ? `, ${others.map((o) => o.name).join(', ')}` : ''}`,
    ].join('\n'),
    warnings,
  };
}

/** Everyone the person may put on a new trip: accepted friends and co-travelers. */
async function addablePeople(tx, uid, trips) {
  const friends = await tx`select data -> 'users' as users from wander.docs
                           where collection = 'friendships' and data -> 'users' ? ${uid} and data ->> 'status' = 'accepted'`;
  const ids = new Set(friends.flatMap((f) => (f.users || []).filter((u) => u !== uid)));
  for (const t of trips) for (const p of t.travelers) if (p.id !== uid) ids.add(p.id);
  if (!ids.size) return [];
  const rows = await tx`select id, coalesce(data ->> 'full_name', data ->> 'display_name', data ->> 'name', split_part(data ->> 'email', '@', 1)) as name
                        from wander.docs where collection = 'profiles' and id = any(${[...ids]})`;
  return rows.filter((r) => r.name);
}

/* ----------------------------------------------------- change, remove -- */

/** What the chat may change on each kind of record, and how to check it. */
const EDITABLE = {
  trip_legs: { what: 'travel', fields: { transport: (v) => TRANSPORTS.includes(v), number: 40, from: 80, to: 80, depart_at: isLocalDateTime, arrive_at: isLocalDateTime, depart_tz: isTimeZone, arrive_tz: isTimeZone, notes: 1000 } },
  trip_accommodations: { what: 'stay', fields: { name: 200, address: 300, check_in: isDate, check_in_time: isTime, check_out: isDate, check_out_time: isTime, notes: 1000 } },
  itinerary_events: { what: 'event', fields: { date: isDate, title: 200, time: isTime, end_time: isTime, location: 300, notes: 2000, type: (v) => EVENT_TYPES.includes(v) } },
  brainstorm_ideas: { what: 'idea', fields: { title: 200, note: 2000, date: isDate, time: isTime, category: (v) => EVENT_TYPES.includes(v) } },
  trips: { what: 'trip', fields: { name: 120, destination: 200, start_date: isDate, end_date: isDate, timezone: isTimeZone, cover_emoji: 16 } },
};
const REQUIRED = { name: true, title: true, date: true, depart_at: true, check_in: true, check_out: true };

const itemLabel = (collection, d) => ({
  trip_legs: () => `${d.transport || 'travel'}${d.number ? ` ${d.number}` : ''} ${d.from || '?'} → ${d.to || '?'} on ${String(d.depart_at || '?').slice(0, 10)}`,
  trip_accommodations: () => `the stay "${d.name || 'Stay'}" (${d.check_in} to ${d.check_out})`,
  itinerary_events: () => `"${d.title}" on ${d.date}`,
  brainstorm_ideas: () => `the idea "${d.title}"`,
  trips: () => `the trip "${d.name}"`,
}[collection]());

/**
 * A change to one record, or its removal, as a plan with a History entry that
 * can undo it. `item` is { collection, id, data } as stored; `trip` the trip
 * it belongs to (loadTrips).
 */
export function planChange(a, { item, trip, uid, empty = false }) {
  const spec = EDITABLE[item.collection];
  if (!spec) return { error: 'The chat can only change travel, stays, itinerary events, ideas and trips.' };
  if (!trip || !trip.travelers.some((p) => p.id === uid)) {
    const ownIdea = item.collection === 'brainstorm_ideas' && item.data.created_by === uid;
    if (!(ownIdea && a.remove)) return { error: `You don't travel on "${trip?.name || 'that trip'}", so you can't change it.` };
  }
  const label = itemLabel(item.collection, item.data);
  if (a.remove === true) {
    if (item.collection === 'trips' && !empty) {
      return { error: `"${item.data.name}" still has travel, stays, plans or ideas on it. Remove those first, or delete the trip in Wander, which asks before it deletes everything.` };
    }
    return {
      plan: { kind: 'item-remove', collection: item.collection, id: item.id, trip_id: trip.id, trip_name: trip.name, before: item.data, label },
      summary: `Remove from Wander, "${trip.name}": ${label}.${item.collection === 'trips' ? ' Its traveler list goes with it.' : ' It can be undone from the trip\'s History.'}`,
      warnings: [],
    };
  }
  const changes = a.changes && typeof a.changes === 'object' ? a.changes : {};
  const patch = {};
  const prev = {};
  const lines = [];
  for (const [k, raw] of Object.entries(changes)) {
    const check = spec.fields[k];
    if (!check) return { error: `${k} isn't something the chat can change on ${spec.what === 'travel' ? 'travel' : `a ${spec.what}`}. It can change: ${Object.keys(spec.fields).join(', ')}.` };
    let v = raw === null ? '' : raw;
    if (typeof check === 'number') v = clip(v, check);
    else if (v !== '' && !check(v)) return { error: `${k} isn't valid: ${JSON.stringify(raw)}.` };
    if (v === '' && REQUIRED[k]) return { error: `${k} can't be cleared.` };
    if ((item.data[k] ?? '') === v) continue;
    patch[k] = v === '' && ['time', 'end_time', 'location', 'notes'].includes(k) && item.collection === 'itinerary_events' ? null : v;
    prev[k] = item.data[k] ?? null;
    lines.push(`${k.replace(/_/g, ' ')}: ${prev[k] ?? '—'} → ${patch[k] ?? '—'}`);
  }
  if (Array.isArray(a.travelers) && ['trip_legs', 'trip_accommodations'].includes(item.collection)) {
    const who = resolveTravelers(trip, a.travelers, uid);
    if (who.error) return who;
    const was = item.data.traveler_ids || [];
    if (who.ids.join() !== was.join()) {
      patch.traveler_ids = who.ids;
      prev.traveler_ids = was;
      const nm = (id) => trip.travelers.find((p) => p.id === id)?.name || 'someone';
      lines.push(`travelers: ${was.map(nm).join(', ') || '—'} → ${who.ids.map(nm).join(', ')}`);
    }
  }
  if (!lines.length) return { error: 'That changes nothing.' };
  const after = { ...item.data, ...patch };
  if (item.collection === 'trip_accommodations' && after.check_out < after.check_in) return { error: 'check_out would be before check_in.' };
  if (item.collection === 'trips' && after.start_date && after.end_date && after.end_date < after.start_date) return { error: 'end_date would be before start_date.' };
  return {
    plan: { kind: 'item-change', collection: item.collection, id: item.id, trip_id: trip.id, trip_name: trip.name, patch, prev, lines, label },
    summary: [`Change ${label} on "${trip.name}":`, ...lines.map((l) => `- ${l}`)].join('\n'),
    warnings: [],
  };
}

/** The rows a confirmed change or removal writes: the History entry. */
export function changeActivity(plan, { key, uid, actorName, now }) {
  const remove = plan.kind === 'item-remove';
  const entity = { trip_legs: 'trip', trip_accommodations: 'trip', itinerary_events: 'event', brainstorm_ideas: 'idea', trips: 'trip' }[plan.collection];
  return {
    collection: 'trip_activity', id: `${key}a`,
    data: {
      trip_id: plan.trip_id, actor_id: uid, actor_name: actorName || 'Someone',
      action: remove ? 'delete' : 'update', entity,
      summary: `${remove ? 'Removed' : 'Changed'} ${plan.label} (via Hive chat)`,
      details: remove ? [] : plan.lines,
      // A removed trip has nowhere to show its History, so no undo.
      undo: plan.collection === 'trips' && remove ? null
        : { ops: [remove ? { op: 'set', collection: plan.collection, docId: plan.id, data: plan.before } : { op: 'update', collection: plan.collection, docId: plan.id, data: plan.prev }] },
      undone: false, created_at: ts(now),
    },
  };
}

async function commitChange(ctx, plan, key) {
  return ctx.as(async (tx) => {
    const [me] = await tx`select coalesce(data ->> 'full_name', data ->> 'display_name') as name from wander.docs where collection = 'profiles' and id = ${ctx.person.uid}`;
    const act = changeActivity(plan, { key, uid: ctx.person.uid, actorName: me?.name || ctx.person.name, now: ctx.now() });
    const [logged] = await tx`select 1 from wander.docs where collection = 'trip_activity' and id = ${act.id}`;
    if (logged) return `Already done: ${plan.label}.`;
    if (plan.kind === 'item-remove') {
      if (plan.collection === 'trips') {
        await tx`delete from wander.docs where collection in ('trip_members', 'trip_observers') and data ->> 'trip_id' = ${plan.id}`;
      }
      const gone = await tx`delete from wander.docs where collection = ${plan.collection} and id = ${plan.id}`;
      if (!gone.count) return `${plan.label} was already gone.`;
      if (plan.collection === 'trips') return `Deleted the trip "${plan.before.name}".`;
      await tx`insert into wander.docs (collection, id, data) values (${act.collection}, ${act.id}, ${tx.json(act.data)})`;
      return `Removed ${plan.label} from "${plan.trip_name}". It can be undone from the trip's History.`;
    }
    const done = await tx`update wander.docs set data = data || ${tx.json({ ...plan.patch, updated_at: ts(ctx.now()) })} where collection = ${plan.collection} and id = ${plan.id}`;
    if (!done.count) throw new Error(`${plan.label} is no longer in Wander`);
    await tx`insert into wander.docs (collection, id, data) values (${act.collection}, ${act.id}, ${tx.json(act.data)})`;
    return `Changed ${plan.label} on "${plan.trip_name}". It can be undone from the trip's History.`;
  });
}

/* --------------------------------------------------------------- summary -- */

const nightsBetween = (a, b) => {
  const out = [];
  for (let d = a; d < b; d = shiftDate(d, 1)) out.push(d);
  return out;
};

/**
 * A trip at a glance: who arrives and leaves when, the nights without a stay,
 * the days with nothing planned, and the ideas waiting for a decision.
 */
export function summaryText(trip, rows, { today } = {}) {
  const name = (id) => trip.travelers.find((p) => p.id === id)?.name || 'someone';
  const legs = [];
  for (const r of rows) {
    if (r.collection === 'trip_legs') legs.push({ ...r.data, who: r.data.traveler_ids || [] });
    if (r.collection === 'travel_details') for (const l of r.data.legs || []) legs.push({ ...l, who: [r.data.user_id] });
  }
  legs.sort((a, b) => String(a.depart_at).localeCompare(String(b.depart_at)));
  const stays = rows.filter((r) => r.collection === 'trip_accommodations').map((r) => r.data);
  const events = rows.filter((r) => r.collection === 'itinerary_events').map((r) => r.data);
  const ideas = rows.filter((r) => r.collection === 'brainstorm_ideas').map((r) => r.data);
  const out = [`${trip.cover_emoji ? `${trip.cover_emoji} ` : ''}${trip.name}${trip.destination ? `, ${trip.destination}` : ''}`];
  if (trip.start_date && trip.end_date) {
    const nights = nightsBetween(trip.start_date, trip.end_date).length;
    const away = today && today < trip.start_date ? Math.round((Date.parse(trip.start_date) - Date.parse(today)) / 864e5) : null;
    out.push(`${trip.start_date} to ${trip.end_date}, ${nights} night${nights === 1 ? '' : 's'}${away !== null ? `, starts in ${away} day${away === 1 ? '' : 's'}` : today && today <= trip.end_date ? ', under way' : ''}`);
  }
  out.push(`Travelers: ${trip.travelers.map((p) => p.name).join(', ')}${trip.observers.length ? ` · following: ${trip.observers.map((p) => p.name).join(', ')}` : ''}`);
  out.push('', 'Getting there and back:');
  for (const p of trip.travelers) {
    const mine = legs.filter((l) => l.who.includes(p.id));
    if (!mine.length) { out.push(`- ${p.name}: no travel added yet`); continue; }
    const first = mine[0];
    const last = mine[mine.length - 1];
    const leg = (l) => `${l.transport || 'travel'}${l.number ? ` ${l.number}` : ''} ${l.from || '?'} → ${l.to || '?'}`;
    out.push(`- ${p.name}: arrives with ${leg(first)} at ${String(first.arrive_at || first.depart_at).replace('T', ' ')}${mine.length > 1 ? `; leaves with ${leg(last)} at ${String(last.depart_at).replace('T', ' ')}` : '; no return added yet'}`);
  }
  if (trip.start_date && trip.end_date) {
    const covered = new Set();
    for (const s of stays) if (s.check_in && s.check_out) for (const n of nightsBetween(s.check_in, s.check_out)) covered.add(n);
    const open = nightsBetween(trip.start_date, trip.end_date).filter((n) => !covered.has(n));
    out.push('', stays.length ? `Stays: ${stays.map((s) => `${s.name} (${s.check_in} to ${s.check_out})`).join('; ')}` : 'Stays: none yet');
    if (open.length) out.push(`Nights with no stay: ${open.join(', ')}`);
    const days = [];
    for (let d = trip.start_date; d <= trip.end_date; d = shiftDate(d, 1)) days.push(d);
    const byDay = days.map((d) => [d, events.filter((e) => e.date === d).sort((x, y) => String(x.time || '').localeCompare(String(y.time || '')))]);
    out.push('', 'By day:');
    for (const [d, evs] of byDay) out.push(`- ${d}: ${evs.length ? evs.map((e) => `${e.time ? `${e.time} ` : ''}${e.title}${e.visibility ? ' (private)' : ''}`).join(', ') : 'nothing planned'}`);
  } else {
    out.push('', `Stays: ${stays.length || 'none'} · itinerary events: ${events.length}`);
  }
  if (ideas.length) {
    const top = [...ideas].sort((a, b) => (b.liked_by || []).length - (a.liked_by || []).length);
    out.push('', `Ideas waiting for a decision: ${top.map((i) => `${i.title} (${(i.liked_by || []).length})`).join(', ')}`);
  }
  return out.join('\n');
}

function shiftDate(d, days) {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

/* --------------------------------------------------------------- commit -- */

const COLLECTION = { travel: 'trip_legs', stay: 'trip_accommodations', event: 'itinerary_events', idea: 'brainstorm_ideas' };
const ACTIVITY = {
  travel: (p) => ({ entity: 'trip', summary: `Added ${p.label} ${p.data.from || ''} → ${p.data.to || ''}`.replace(/\s+/g, ' ').trim() }),
  stay: (p) => ({ entity: 'trip', summary: `Added the stay “${p.label}”` }),
  event: (p) => ({ entity: 'event', summary: `Added event “${p.label}”` }),
  idea: (p) => ({ entity: 'idea', summary: `Floated the idea “${p.label}”` }),
};

/** The rows a confirmed plan writes: the record and its History entry. */
export function commitRows(plan, { key, uid, actorName, now }) {
  const collection = COLLECTION[plan.kind];
  const data = { ...plan.data, created_by: uid, created_at: ts(now), ...(plan.kind === 'idea' ? { liked_by: [uid] } : {}) };
  const act = ACTIVITY[plan.kind](plan);
  const activity = {
    trip_id: plan.trip_id,
    actor_id: uid,
    actor_name: actorName || 'Someone',
    action: 'create',
    entity: act.entity,
    summary: `${act.summary} (via Hive chat)`,
    details: [],
    undo: { ops: [{ op: 'delete', collection, docId: key }] },
    undone: false,
    created_at: ts(now),
  };
  return { record: { collection, id: key, data }, activity: { collection: 'trip_activity', id: `${key}a`, data: activity } };
}

/* -------------------------------------------------------------- actions -- */

const tripId = { type: 'string', description: 'The trip id, from wander_trips.' };
const travelers = {
  type: 'array', items: { type: 'string' }, maxItems: 20,
  description: 'Who is traveling, by first name as Wander shows them, or "me". Leave out for just the person asking.',
};

export const actions = [
  {
    name: 'wander_trips',
    title: 'Your Wander trips',
    description: 'List the Wander trips this person travels on or follows: names, destinations, dates, time zone, travelers and ids. Call it before adding anything to a trip, and to find which trip a booking belongs to (match its dates and destination).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', maxLength: 100, description: 'Only trips whose name or destination contains this.' },
        include_past: { type: 'boolean', default: false, description: 'Include trips that have ended.' },
      },
    },
    async run(ctx, a) {
      const trips = await ctx.as(loadTrips);
      const list = tripsList(trips, { query: a.query, includePast: a.include_past === true, today: todayIn(ctx.tz) });
      if (!list.length) return a.query ? `No Wander trips match "${a.query}".` : 'No upcoming Wander trips. (include_past shows ended ones.)';
      return `${list.length} Wander trip${list.length > 1 ? 's' : ''}:\n${list.map((t) => tripLine(t, ctx.person.uid)).join('\n')}`;
    },
  },
  {
    name: 'wander_trip',
    title: 'One Wander trip in full',
    description: "One trip's travel (flights, trains…) for every traveler, stays, the itinerary by day and the ideas. Use it to answer questions like when someone lands, and to check a booking isn't already there.",
    inputSchema: { type: 'object', properties: { trip_id: tripId }, required: ['trip_id'] },
    async run(ctx, a) {
      return ctx.as(async (tx) => {
        const trip = (await loadTrips(tx)).find((t) => t.id === a.trip_id);
        if (!trip) return `No trip with id ${a.trip_id} that you can see.`;
        return detailText(trip, await tripDetail(tx, trip.id));
      });
    },
  },
  {
    name: 'wander_trip_summary',
    title: 'A Wander trip at a glance',
    description: "A trip in short: when each traveler arrives and leaves, the nights with no stay booked, what's planned each day, and the ideas still waiting on a decision. For every record and its id, use wander_trip.",
    inputSchema: { type: 'object', properties: { trip_id: tripId }, required: ['trip_id'] },
    async run(ctx, a) {
      return ctx.as(async (tx) => {
        const trip = (await loadTrips(tx)).find((t) => t.id === a.trip_id);
        if (!trip) return `No trip with id ${a.trip_id} that you can see.`;
        return summaryText(trip, await tripDetail(tx, trip.id), { today: todayIn(ctx.tz, ctx.now()) });
      });
    },
  },
  {
    name: 'wander_change',
    title: 'Change or remove something in Wander',
    description: "Draft a change to one record on a trip (travel, a stay, an itinerary event or an idea, its id from wander_trip), or to the trip itself (its trip id), or its removal. Changes and removals show in the trip's History, where they can be undone. A trip can only be removed once it's empty.",
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The record id from wander_trip, or a trip id.' },
        changes: {
          type: 'object',
          description: 'Fields to change, in the shape the add tools take: travel (number, from, to, depart_at, arrive_at, depart_tz, arrive_tz, transport, notes), a stay (name, address, check_in, check_in_time, check_out, check_out_time, notes), an event (date, title, time, end_time, location, notes, type), an idea (title, note, date, time, category) or a trip (name, destination, start_date, end_date, timezone, cover_emoji). An empty string clears a field.',
        },
        travelers: { type: 'array', items: { type: 'string' }, description: 'For travel or a stay: who it is for now, by first name or "me".' },
        remove: { type: 'boolean', description: 'Remove it instead.' },
      },
      required: ['id'],
    },
    async prepare(ctx, a) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(String(a.id || ''))) return { error: 'id must be a record id from wander_trip, or a trip id.' };
      return ctx.as(async (tx) => {
        const [item] = await tx`select collection, id, data, trip_id from wander.docs
                                where id = ${a.id} and collection in ('trips', 'trip_legs', 'trip_accommodations', 'itinerary_events', 'brainstorm_ideas')`;
        if (!item) return { error: 'Nothing in Wander with that id that you can see. Use wander_trip for the ids.' };
        const trips = await loadTrips(tx);
        const trip = trips.find((t) => t.id === (item.collection === 'trips' ? item.id : item.trip_id));
        let empty = false;
        if (item.collection === 'trips' && a.remove === true) empty = !(await tripDetail(tx, item.id)).length;
        return planChange(a, { item, trip, uid: ctx.person.uid, empty });
      });
    },
  },
  {
    name: 'wander_add_travel',
    title: 'Add a flight or other travel to a Wander trip',
    description: 'Draft a flight, train, bus, ferry or car leg on a trip, for one or more travelers. For a booking with several legs (outbound, connection, return), draft each leg separately. Times are the local wall-clock time where each leg departs and arrives, with that place\'s IANA time zone. Put the airline and the booking reference in notes only if the person wants them kept.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        trip_id: tripId,
        travelers,
        transport: { type: 'string', enum: TRANSPORTS, default: 'flight' },
        number: { type: 'string', maxLength: 40, description: 'Flight or train number, like AA1234 or ICE 607.' },
        from: { type: 'string', maxLength: 80, description: 'Where it departs: airport code (DFW) or station.' },
        to: { type: 'string', maxLength: 80, description: 'Where it arrives.' },
        depart_at: { type: 'string', description: 'Local departure time, YYYY-MM-DDTHH:mm.' },
        depart_tz: { type: 'string', description: 'IANA time zone of the departure, like America/Chicago.' },
        arrive_at: { type: 'string', description: 'Local arrival time, YYYY-MM-DDTHH:mm.' },
        arrive_tz: { type: 'string', description: 'IANA time zone of the arrival, like Europe/Lisbon.' },
        notes: { type: 'string', maxLength: 1000 },
      },
      required: ['trip_id', 'depart_at'],
    },
    async prepare(ctx, a) {
      return ctx.as(async (tx) => {
        const trips = await loadTrips(tx);
        const rows = trips.some((t) => t.id === a.trip_id) ? await tripDetail(tx, a.trip_id) : [];
        const existing = rows.flatMap((r) => (r.collection === 'trip_legs' ? [r.data] : r.collection === 'travel_details' ? r.data.legs || [] : []));
        return planTravel(a, { trips, uid: ctx.person.uid, existing });
      });
    },
  },
  {
    name: 'wander_add_stay',
    title: 'Add a stay to a Wander trip',
    description: 'Draft a hotel, rental or other place to stay on a trip, with its dates.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        trip_id: tripId,
        travelers,
        name: { type: 'string', maxLength: 200 },
        address: { type: 'string', maxLength: 300 },
        check_in: { type: 'string', description: 'YYYY-MM-DD' },
        check_in_time: { type: 'string', description: 'HH:MM, 24-hour' },
        check_out: { type: 'string', description: 'YYYY-MM-DD' },
        check_out_time: { type: 'string', description: 'HH:MM, 24-hour' },
        notes: { type: 'string', maxLength: 1000 },
      },
      required: ['trip_id', 'name', 'check_in', 'check_out'],
    },
    async prepare(ctx, a) {
      return ctx.as(async (tx) => planStay(a, { trips: await loadTrips(tx), uid: ctx.person.uid }));
    },
  },
  {
    name: 'wander_add_event',
    title: 'Add an event to a Wander itinerary',
    description: "Draft one thing to do on a day of the trip. For a day plan, draft one event per stop. Use the trip's local times.",
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        trip_id: tripId,
        date: { type: 'string', description: 'YYYY-MM-DD' },
        title: { type: 'string', maxLength: 200 },
        time: { type: 'string', description: 'Start, HH:MM 24-hour' },
        end_time: { type: 'string', description: 'End, HH:MM 24-hour' },
        location: { type: 'string', maxLength: 300 },
        notes: { type: 'string', maxLength: 2000 },
        type: { type: 'string', enum: EVENT_TYPES, default: 'activity' },
        for: { type: 'array', items: { type: 'string' }, description: 'Only these travelers (first names). Leave out for everyone.' },
        visibility: { type: 'string', enum: ['people', 'secret'], description: "Leave out so everyone on the trip can see it. 'people' when the person says it is private or just for some of them: only the travelers in `for` and the person see it, others only learn they are busy. 'secret' for surprises: others learn nothing. Name the travelers in `for`, the person included if they are going." },
      },
      required: ['trip_id', 'date', 'title'],
    },
    async prepare(ctx, a) {
      return ctx.as(async (tx) => planEvent(a, { trips: await loadTrips(tx), uid: ctx.person.uid }));
    },
  },
  {
    name: 'wander_create_trip',
    title: 'Create a Wander trip',
    description: 'Draft a new Wander trip, with the person as its owner and any Wander friends they name as travelers. Check wander_trips first that the trip isn\'t already there. Once it is saved, add flights, stays and plans with the other wander tools using the trip id it gives.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', maxLength: 120 },
        destination: { type: 'string', maxLength: 200, description: 'City and country, like Lisbon, Portugal.' },
        start_date: { type: 'string', description: 'YYYY-MM-DD' },
        end_date: { type: 'string', description: 'YYYY-MM-DD' },
        timezone: { type: 'string', description: 'IANA time zone of the destination, like Europe/Lisbon. Defaults to Central time.' },
        cover_emoji: { type: 'string', maxLength: 16, description: 'One emoji for the trip card.' },
        travelers: { type: 'array', items: { type: 'string' }, maxItems: 20, description: 'Wander friends to add as travellers, by first or full name. The person is always on it.' },
      },
      required: ['name', 'destination'],
    },
    async prepare(ctx, a) {
      return ctx.as(async (tx) => {
        const trips = await loadTrips(tx);
        return planTrip(a, { uid: ctx.person.uid, trips, people: await addablePeople(tx, ctx.person.uid, trips), tz: ctx.tz });
      });
    },
  },
  {
    name: 'wander_add_idea',
    title: 'Float an idea on a Wander trip',
    description: "Draft an idea on the trip's Ideas board for the group to upvote, when it isn't decided yet.",
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        trip_id: tripId,
        title: { type: 'string', maxLength: 200 },
        note: { type: 'string', maxLength: 2000 },
        links: { type: 'array', items: { type: 'string' }, maxItems: 10 },
        category: { type: 'string', enum: EVENT_TYPES, default: 'activity' },
        date: { type: 'string', description: 'YYYY-MM-DD, if it is for a day' },
        time: { type: 'string', description: 'HH:MM, 24-hour' },
      },
      required: ['trip_id', 'title'],
    },
    async prepare(ctx, a) {
      return ctx.as(async (tx) => planIdea(a, { trips: await loadTrips(tx), uid: ctx.person.uid }));
    },
  },
];

/** The rows a confirmed new trip writes: the trip, its members, and its first History entry. */
export function tripRows(plan, { key, uid, actorName, now }) {
  const rows = [
    { collection: 'trips', id: key, data: { ...plan.data, created_by: uid, created_at: ts(now) } },
    { collection: 'trip_members', id: `${key}m0`, data: { trip_id: key, user_id: uid, role: 'owner', created_at: ts(now) } },
    ...plan.member_ids.map((id, i) => ({ collection: 'trip_members', id: `${key}m${i + 1}`, data: { trip_id: key, user_id: id, role: 'member', created_at: ts(now) } })),
  ];
  const activity = {
    collection: 'trip_activity', id: `${key}a`,
    data: {
      trip_id: key, actor_id: uid, actor_name: actorName || 'Someone', action: 'create', entity: 'trip',
      summary: 'Created the trip (via Hive chat)', details: [], undo: null, undone: false, created_at: ts(now),
    },
  };
  return [...rows, activity];
}

async function commitTrip(ctx, plan, key) {
  return ctx.as(async (tx) => {
    const [me] = await tx`select coalesce(data ->> 'full_name', data ->> 'display_name') as name from wander.docs where collection = 'profiles' and id = ${ctx.person.uid}`;
    const [trip, ...rest] = tripRows(plan, { key, uid: ctx.person.uid, actorName: me?.name || ctx.person.name, now: ctx.now() });
    // Plain inserts: ON CONFLICT would check the new trip against the read
    // policy, and nobody can read a trip in the same statement that makes it.
    // The draft's claim already stops two saves; this catches a retry.
    const [had] = await tx`select 1 from wander.docs where collection = 'trips' and id = ${trip.id}`;
    if (had) return `Already created: "${plan.label}" (trip id ${key}).`;
    for (const r of [trip, ...rest]) {
      await tx`insert into wander.docs (collection, id, data) values (${r.collection}, ${r.id}, ${tx.json(r.data)})`;
    }
    return `Created the Wander trip "${plan.label}". Its trip id is ${key}: use it to add flights, stays and plans.`;
  });
}

/** Write a confirmed Wander plan. `key` is the draft's own id, so a second commit adds nothing. */
export async function commitWander(ctx, plan, key) {
  if (plan.kind === 'trip') return commitTrip(ctx, plan, key);
  if (plan.kind === 'item-change' || plan.kind === 'item-remove') return commitChange(ctx, plan, key);
  return ctx.as(async (tx) => {
    const [me] = await tx`select coalesce(data ->> 'full_name', data ->> 'display_name') as name from wander.docs where collection = 'profiles' and id = ${ctx.person.uid}`;
    const { record, activity } = commitRows(plan, { key, uid: ctx.person.uid, actorName: me?.name || ctx.person.name, now: ctx.now() });
    const done = await tx`insert into wander.docs (collection, id, data) values (${record.collection}, ${record.id}, ${tx.json(record.data)})
                          on conflict (collection, id) do nothing returning id`;
    if (!done.length) return `Already added: ${plan.label} on "${plan.trip_name}".`;
    await tx`insert into wander.docs (collection, id, data) values (${activity.collection}, ${activity.id}, ${tx.json(activity.data)})
             on conflict (collection, id) do nothing`;
    return `Added to Wander: ${plan.label} on "${plan.trip_name}". It shows in the trip's History, where it can be undone.`;
  });
}
