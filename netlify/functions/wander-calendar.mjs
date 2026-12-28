/*
 * Wander's Google Calendar sync, on the server (netlify/lib/wanderCalendar.mjs).
 *
 *   GET  /api/wander/calendar/settings  -> { auto, trips, synced }   your switch, per-trip choices, what is on your calendars
 *   POST /api/wander/calendar/settings  { auto, trips }              save your choices (no syncing)
 *   POST /api/wander/calendar/sync      {}                           bring your calendars in line now -> { trips, added, updated, removed, failed, problem }
 *
 * Signed in with your Hive session (Wander sends it). The scheduled run
 * (wander-calendar-sync.mjs) does the same for everyone every ten minutes.
 */
import { corsAlso } from '../lib/appCors.mjs';
import { contextFor } from '../lib/actions/index.mjs';
import { denFor } from '../lib/finances.mjs';
import { isAppOrigin, json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';
import { readSettings, runFor, writeChoices } from '../lib/wanderCalendar.mjs';

export const config = { path: ['/api/wander/calendar/settings', '/api/wander/calendar/sync'] };

const cors = (req) => {
  const o = req.headers.get('origin') || '';
  return isAppOrigin(o) ? { 'access-control-allow-origin': o, vary: 'origin' } : {};
};

const ID = /^[A-Za-z0-9_-]{1,200}$/;
const clean = (link) => {
  if (!link || typeof link !== 'object') return null;
  if (link.off === true) return { off: true };
  if (!ID.test(String(link.accountId || '')) || typeof link.calendarId !== 'string' || !link.calendarId || link.calendarId.length > 300) return null;
  return {
    accountId: link.accountId, calendarId: link.calendarId,
    includeTripName: link.includeTripName !== false, includeTransport: link.includeTransport !== false,
    travelerIds: Array.isArray(link.travelerIds) ? link.travelerIds.filter((x) => typeof x === 'string').slice(0, 50) : null,
    ...(link.auto === true ? { auto: true } : {}),
  };
};

export function cleanChoices(body) {
  const auto = clean(body?.auto);
  const trips = {};
  for (const [id, link] of Object.entries(body?.trips && typeof body.trips === 'object' ? body.trips : {}).slice(0, 500)) {
    const c = ID.test(id) && clean(link);
    if (c) trips[id] = c;
  }
  return { auto: auto && !auto.off ? { accountId: auto.accountId, calendarId: auto.calendarId, includeTripName: auto.includeTripName !== false } : null, trips };
}

export async function handle(req, { verify = verifySupabaseToken, context = contextFor, run = runFor, read = readSettings, write = writeChoices, ...deps } = {}) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors(req), 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type, authorization', 'access-control-max-age': '86400' } });
  }
  const res = await go(req, { verify, context, run, read, write, ...deps });
  for (const [k, v] of Object.entries(cors(req))) res.headers.set(k, v);
  return res;
}

async function go(req, { verify, context, run, read, write, ...deps }) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person to sync a calendar.' });
  const path = new URL(req.url).pathname.replace(/\/$/, '');
  const ctx = context(person);
  try {
    if (path.endsWith('/settings')) {
      if (req.method === 'GET') return json(200, await read(ctx));
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const body = await req.json().catch(() => ({}));
      await write(ctx, cleanChoices(body));
      return json(200, { ok: true });
    }
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    return json(200, await run(ctx, { den: denFor(ctx), ...deps }));
  } catch (e) {
    if (e.constructor?.name === 'Unconfigured') return json(503, { error: e.message });
    console.error('[wander-calendar]', e.message);
    return json(502, { error: 'Hive couldn’t sync the calendar just now. Try again.' });
  }
}

export default corsAlso((req) => handle(req));
