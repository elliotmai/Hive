/*
 * The Calendar tool (src/hive/Calendar.jsx; netlify/lib/googleCalendar.mjs):
 *
 *   GET    /api/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD[&household=1]
 *          → { events, problems }  events from every linked account with Calendar switched on;
 *            with household=1, also other household members' accounts they share.
 *   GET    /api/calendar/calendars                    → { accounts: [{ id, email, color, calendars }] } where you can add events
 *   POST   /api/calendar/events   { accountId, calendarId, title, allDay, start, end, timeZone, location?, description? } → { id }
 *   PATCH  /api/calendar/events   { accountId, calendarId, eventId, ...same fields, only those that change } → { ok }
 *   POST   /api/calendar/sync     { accountId, calendarId, source, events: [{ key, ...same fields, endTimeZone? }] } → { added, updated, removed }
 *          keeps one app's set of events (source, e.g. "wander:<tripId>") in a calendar; called by Wander's Subscribe sheet (CORS: app origins).
 *   DELETE /api/calendar/events   { accountId, calendarId, eventId } → { ok }
 *
 * Signed in with your Hive session. Only your own accounts can be changed (a
 * household-shared account is for looking). Nothing is cached or kept here.
 */
import { corsAlso } from '../lib/appCors.mjs';
import { contextFor } from '../lib/actions/index.mjs';
import { denFor } from '../lib/finances.mjs';
import { CalendarError, changeEvent, createEvent, deleteEvent, load, syncEvents, writableCalendars } from '../lib/googleCalendar.mjs';
import { householdMembers, householdOf } from '../lib/household.mjs';
import { isAppOrigin, json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/calendar', '/api/calendar/calendars', '/api/calendar/events', '/api/calendar/sync'] };

const membersOf = async (uid) => {
  const hid = await householdOf(uid);
  return hid ? householdMembers(hid) : [];
};

const cors = (req) => {
  const o = req.headers.get('origin') || '';
  return isAppOrigin(o) ? { 'access-control-allow-origin': o, vary: 'origin' } : {};
};

export async function handle(req, { verify = verifySupabaseToken, context = contextFor, members = membersOf, ...deps } = {}) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors(req), 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type, authorization', 'access-control-max-age': '86400' } });
  }
  const res = await run(req, { verify, context, members, ...deps });
  for (const [k, v] of Object.entries(cors(req))) res.headers.set(k, v);
  return res;
}

async function run(req, { verify, context, members, ...deps }) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token, { allowFace: true }); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  const url = new URL(req.url);
  const q = url.searchParams;
  const path = url.pathname.replace(/\/$/, '');
  // A household screen may only look at the household calendar (what people share); it has no accounts to change or list.
  const screen = Boolean(person.screen);
  if (screen && (req.method !== 'GET' || path.endsWith('/calendars'))) return json(403, { error: 'Sign in as a person to change the calendar.' });
  const ctx = context(person);
  try {
    if (path.endsWith('/sync')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const body = await req.json().catch(() => ({}));
      return json(200, await syncEvents(ctx, body && typeof body === 'object' ? body : {}, { den: denFor(ctx), ...deps }));
    }
    if (path.endsWith('/events')) {
      const body = await req.json().catch(() => ({}));
      const call = { POST: createEvent, PATCH: changeEvent, DELETE: deleteEvent }[req.method];
      if (!call) return json(405, { error: 'Not allowed' });
      return json(200, await call(ctx, body && typeof body === 'object' ? body : {}, { den: denFor(ctx), ...deps }));
    }
    if (req.method !== 'GET') return json(405, { error: 'Not allowed' });
    if (path.endsWith('/calendars')) return json(200, { accounts: await writableCalendars(ctx, { den: denFor(ctx), ...deps }) });
    const out = await load(ctx, { from: q.get('from'), to: q.get('to'), household: q.get('household') === '1', screen }, { den: denFor(ctx), members, contextOf: context, ...deps });
    return json(200, out);
  } catch (e) {
    if (e instanceof CalendarError) return json(e.status, { error: e.message });
    if (e.constructor?.name === 'Unconfigured') return json(503, { error: e.message });
    console.error('[calendar]', e.message);
    return json(502, { error: 'Hive couldn’t read the calendar just now. Try again.' });
  }
}

export default corsAlso((req) => handle(req));
