/*
 * Wander trips -> Google Calendar, run on the server so it works with Wander
 * closed. Ported from tripplan/src/lib/googleSync.js (the app now just asks
 * this to run), so there is one place that decides what lands on a calendar.
 *
 * Per person (wander.calendar_sync.settings):
 *   auto    { accountId, calendarId, includeTripName } | null   the "all my trips" switch
 *   trips   { [tripId]: { accountId, calendarId, includeTripName, includeTransport, travelerIds } | { off: true } }
 *   synced  { [tripId]: { accountId, calendarId, fp, at } }     what the server last put where (server-owned)
 * Events keep a fixed id per trip + item (googleCalendar.syncEvents), so running
 * again updates in place and can never double a trip. Private events (visibility
 * set) go only to the calendar of a person who may see them (the trip is read as
 * that person, so row security decides), and never to a calendar shared with
 * anyone else.
 */
import { createHash } from 'node:crypto';
import { syncEvents, calendarSharing } from './googleCalendar.mjs';
import { loadTrips } from './actions/wander.mjs';

const KEEP_PAST_DAYS = 30;
const FRESH_MS = 6 * 60 * 60 * 1000;

const pad = (n) => String(n).padStart(2, '0');
const plusHours = (iso, h) => {
  const d = new Date(`${iso.slice(0, 16)}:00Z`);
  d.setUTCHours(d.getUTCHours() + h);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};
const firstNames = (names) => (names || []).map((n) => n.split(' ')[0]).join(' & ');
const ICONS = { flight: '✈️', train: '🚂', bus: '🚌', car: '🚗', ferry: '⛴️', subway: '🚇', taxi: '🚕', walk: '🚶', other: '🛸' };
const LABELS = { flight: 'Flight', train: 'Train', bus: 'Bus', car: 'Car', ferry: 'Ferry', subway: 'Subway', taxi: 'Taxi', walk: 'Walk', other: 'Journey' };

/** Legs from both shapes (per-person travel_details, shared trip_legs), with traveler names. */
export function legsOf(rows, nameOf) {
  const names = (ids) => (ids || []).map((id) => nameOf[id]).filter(Boolean);
  const out = [];
  for (const r of rows) {
    if (r.collection === 'travel_details') {
      (r.data.legs || []).forEach((leg, idx) => out.push({ ...leg, key: `${r.id}-${idx}`, traveler_ids: [r.data.user_id], traveler_names: names([r.data.user_id]) }));
    } else if (r.collection === 'trip_legs') {
      out.push({ ...r.data, key: r.id, traveler_ids: r.data.traveler_ids || [], traveler_names: names(r.data.traveler_ids) });
    }
  }
  return out;
}

export function staysOf(rows, nameOf) {
  const names = (ids) => (ids || []).map((id) => nameOf[id]).filter(Boolean);
  const out = [];
  for (const r of rows) {
    if (r.collection === 'travel_details' && (r.data.accommodation || r.data.accommodation_address)) {
      out.push({ name: r.data.accommodation || '', address: r.data.accommodation_address || '', check_in: '', check_out: '', notes: r.data.notes || '', key: r.id, traveler_ids: [r.data.user_id], traveler_names: names([r.data.user_id]) });
    } else if (r.collection === 'trip_accommodations') {
      const a = r.data;
      out.push({ name: a.name || '', address: a.address || '', check_in: a.check_in || '', check_out: a.check_out || '', notes: a.notes || '', key: r.id, traveler_ids: a.traveler_ids || [], traveler_names: names(a.traveler_ids) });
    }
  }
  return out;
}

/** Calendar events for one trip, shaped for googleCalendar.syncEvents. `legs`/`stays` are already filtered to the people wanted. */
export function buildEvents({ trip, events, legs, stays, includeTripName }) {
  const out = [];
  const tripTz = trip.timezone || 'UTC';
  if (includeTripName && trip.start_date && trip.end_date) {
    out.push({ key: 'trip', title: `${trip.cover_emoji ? `${trip.cover_emoji} ` : '✈️ '}${trip.name}`, allDay: true, start: trip.start_date, end: trip.end_date, location: trip.destination || '' });
  }
  for (const e of events) {
    if (!e.date || !e.title) continue;
    const priv = e.visibility ? { private: true } : {};   // only ever read here by someone allowed to see it
    if (e.time) {
      const start = `${e.date}T${e.time.slice(0, 5)}`;
      const end = e.end_time && `${e.date}T${e.end_time.slice(0, 5)}` > start ? `${e.date}T${e.end_time.slice(0, 5)}` : plusHours(start, 1);
      out.push({ key: `event-${e.id}`, title: e.title, start, end, timeZone: e.timezone || tripTz, location: e.location || '', description: e.notes || '', ...priv });
    } else {
      out.push({ key: `event-${e.id}`, title: e.title, allDay: true, start: e.date, location: e.location || '', description: e.notes || '', ...priv });
    }
  }
  for (const l of legs) {
    if (!l.depart_at) continue;
    const label = LABELS[l.transport] || 'Journey';
    const route = [l.from, l.to].filter(Boolean).join(' → ');
    const who = firstNames(l.traveler_names) || 'Traveler';
    const start = l.depart_at.slice(0, 16);
    const depTz = l.depart_tz || tripTz;
    const arrTz = l.arrive_tz || depTz;
    const end = l.arrive_at ? l.arrive_at.slice(0, 16) : plusHours(start, 1);
    out.push({
      key: `leg-${l.key}`,
      title: `${ICONS[l.transport] || '🛸'} ${l.number || label} · ${who}${route ? `: ${route}` : ''}`,
      start, end, timeZone: depTz, endTimeZone: arrTz, location: l.from || '',
      description: [route && `Route: ${route}`, l.number && `${label} number: ${l.number}`, l.notes].filter(Boolean).join('\n'),
    });
  }
  for (const a of stays) {
    if (!a.name && !a.address) continue;
    if (!a.check_in) continue;
    // Google's all-day end here is the last night's day, so the check-out day itself stays free.
    let checkOut = a.check_in;
    if (a.check_out && a.check_out > a.check_in) {
      const d = new Date(`${a.check_out}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      checkOut = d.toISOString().slice(0, 10);
    }
    out.push({
      key: `stay-${a.key}`,
      title: `🏨 ${a.name || 'Accommodation'}${a.traveler_names?.length ? ` · ${firstNames(a.traveler_names)}` : ''}`,
      allDay: true, start: a.check_in, end: checkOut, location: a.address || '',
      description: [a.address && `Address: ${a.address}`, a.notes].filter(Boolean).join('\n'),
    });
  }
  return out;
}

const hashOf = (x) => createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 16);
const sourceOf = (tripId) => `wander:${tripId}`.toLowerCase();
const same = (a, b) => a && b && a.accountId === b.accountId && a.calendarId === b.calendarId;

/** Everything a sync needs, read as the person (row security: only trips they travel on, only events they may see). */
async function readTrips(ctx) {
  return ctx.as(async (tx) => {
    const trips = (await loadTrips(tx)).filter((t) => t.travelers.some((p) => p.id === ctx.person.uid));
    if (!trips.length) return [];
    const ids = trips.map((t) => t.id);
    const rows = await tx`select collection, id, trip_id, data from wander.docs
                          where trip_id = any(${ids}) and collection in ('trip_legs', 'travel_details', 'trip_accommodations', 'itinerary_events')`;
    return trips.map((trip) => ({ trip, rows: rows.filter((r) => r.trip_id === trip.id) }));
  });
}

/**
 * Bring the person's calendars in line with their settings. Returns
 * { synced, summary }. `put(synced)` saves what was done after each trip, so a
 * failure part way keeps it.
 */
export async function syncPerson(ctx, settings, { den, f, today = new Date().toISOString().slice(0, 10), force = false, now = Date.now(), put, sync = syncEvents, read = readTrips, share = calendarSharing } = {}) {
  const uid = ctx.person.uid;
  const auto = settings.auto && settings.auto.accountId ? settings.auto : null;
  const synced = { ...(settings.synced || {}) };
  const links = settings.trips || {};
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - KEEP_PAST_DAYS * 864e5).toISOString().slice(0, 10);
  const summary = { trips: 0, added: 0, updated: 0, removed: 0, failed: 0, problem: '', held: null };
  const sharing = new Map();   // calendar -> who else can see it, asked once per run
  const whoSees = async (l) => { const k = `${l.accountId}|${l.calendarId}`; if (!sharing.has(k)) sharing.set(k, await share(ctx, l, { f, den })); return sharing.get(k); };
  const call = (input) => sync(ctx, input, { den, f });
  const clear = (tripId, at) => call({ accountId: at.accountId, calendarId: at.calendarId, source: sourceOf(tripId), events: [] });
  const save = async () => { if (put) await put(synced); };

  const mine = await read(ctx);
  const here = new Set(mine.map((m) => m.trip.id));

  // Trips that are gone (deleted, or you left) or that you took off come off the calendar.
  for (const [tripId, at] of Object.entries(synced)) {
    if (here.has(tripId) && !links[tripId]?.off) continue;
    try { await clear(tripId, at); delete synced[tripId]; } catch (e) { summary.failed += 1; summary.problem = e.message; }
  }

  for (const { trip, rows } of mine) {
    let link = links[trip.id];
    if (link?.off) continue;
    if (!link && auto && trip.start_date && trip.end_date && trip.end_date >= cutoff) {
      link = { accountId: auto.accountId, calendarId: auto.calendarId, includeTripName: auto.includeTripName !== false, includeTransport: true, travelerIds: [uid], auto: true };
    }
    if (!link) { delete synced[trip.id]; continue; }          // automatic switched off: leave what is there, stop tracking it
    if (link.auto && !auto) { delete synced[trip.id]; continue; }
    if (link.auto && auto && !same(link, auto)) link = { ...link, accountId: auto.accountId, calendarId: auto.calendarId, includeTripName: auto.includeTripName !== false };
    try {
      const prev = synced[trip.id];
      if (prev && !same(prev, link)) { await clear(trip.id, prev); delete synced[trip.id]; summary.removed += 1; }   // moved: never on two calendars
      const nameOf = Object.fromEntries(trip.travelers.map((p) => [p.id, p.name]));
      const ids = link.travelerIds;
      const mineOnly = (x) => ids == null || (x.traveler_ids || []).some((i) => ids.includes(i));
      const legs = legsOf(rows, nameOf).filter(mineOnly);
      const stays = staysOf(rows, nameOf).filter(mineOnly);
      const events = rows.filter((r) => r.collection === 'itinerary_events').map((r) => ({ id: r.id, ...r.data }))
        .filter((e) => link.includeTransport !== false || e.type !== 'transport');
      let built = buildEvents({ trip, events, legs, stays, includeTripName: link.includeTripName !== false });
      if (built.some((e) => e.private)) {
        const sh = await whoSees(link);
        if (sh.shared) { built = built.filter((e) => !e.private); summary.held = { calendarId: link.calendarId, who: sh.who, unknown: !!sh.unknown }; }   // a shared calendar would show them to others
      }
      const fp = hashOf([link.accountId, link.calendarId, built]);
      const cur = synced[trip.id];
      if (!force && cur?.fp === fp && now - (cur.at || 0) < FRESH_MS) { summary.trips += 1; continue; }
      const res = await call({ accountId: link.accountId, calendarId: link.calendarId, source: sourceOf(trip.id), events: built.map(({ private: _p, ...e }) => e) });
      synced[trip.id] = { accountId: link.accountId, calendarId: link.calendarId, fp, at: now };
      summary.trips += 1; summary.added += res.added; summary.updated += res.updated; summary.removed += res.removed;
      await save();
    } catch (e) { summary.failed += 1; summary.problem = `${trip.name || 'A trip'}: ${e.message}`; }
  }
  await save();
  return { synced, summary };
}

/** Settings as the person's own row (row security). The app owns auto + trips; the server owns synced. */
export const readSettings = (ctx) => ctx.as(async (tx) => {
  const [row] = await tx`select settings from wander.calendar_sync where user_id = ${ctx.person.uid}`;
  return row?.settings || {};
});
export const writeChoices = (ctx, { auto, trips }) => ctx.as(async (tx) => {
  const part = { auto: auto ?? null, trips: trips || {} };
  await tx`insert into wander.calendar_sync (user_id, settings) values (${ctx.person.uid}, ${tx.json(part)})
           on conflict (user_id) do update set settings = wander.calendar_sync.settings || ${tx.json(part)}::jsonb, updated_at = now()`;
});
const writePart = (ctx, part) => ctx.as(async (tx) => {
  await tx`insert into wander.calendar_sync (user_id, settings) values (${ctx.person.uid}, ${tx.json(part)})
           on conflict (user_id) do update set settings = wander.calendar_sync.settings || ${tx.json(part)}::jsonb, updated_at = now()`;
});
export const writeSynced = (ctx, synced) => writePart(ctx, { synced });
/** People with anything to keep in step, asked as Hive's server login. */
export async function calendarPeople(sql) {
  const rows = await sql`select user_id from wander.calendar_sync_people()`;
  return rows.map((r) => r.user_id);
}

/** Run one person's sync end to end: read settings, reconcile, save what was done. */
export async function runFor(ctx, deps = {}) {
  const settings = await readSettings(ctx);
  const { summary } = await syncPerson(ctx, settings, { ...deps, put: (synced) => writeSynced(ctx, synced) });
  // What the last run did, so the app can show "last synced" or the problem even for runs it did not start.
  await writePart(ctx, { status: { okAt: Date.now(), problem: summary.failed ? summary.problem : '', held: summary.held } });
  return summary;
}
