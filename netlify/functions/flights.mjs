/*
 * The Flight Watch tool (src/hive/Flights.jsx; netlify/lib/hiveFlights.mjs):
 *
 *   GET    /api/flights           → { watches, sightings, scan, source }   all of yours
 *   POST   /api/flights           { what: 'watch', ...fields } → { id }
 *   PATCH  /api/flights           { what: 'watch' | 'sighting', id, ...fields that change } → { ok }
 *   DELETE /api/flights           { what: 'watch', id } → { ok }
 *   POST   /api/flights/approve   { id } → { tripId, already, notes }   makes the Wander trip. Never books anything.
 *   POST   /api/flights/scan      {} → { started, busy }              look now (the morning look does the same)
 *   POST   /api/flights/search    { id } → { found, searches, notes, used, cap }   search one watch's fares now (under the monthly cap)
 *
 * Signed in with your Hive session. Everything here is yours alone.
 */
import { corsFor } from '../lib/appCors.mjs';
import Anthropic from '@anthropic-ai/sdk';
import { contextFor } from '../lib/actions/index.mjs';
import { FlightError, approve, change, create, load, remove } from '../lib/hiveFlights.mjs';
import { kickScan, searchWatchNow, startScan } from '../lib/hiveFlightsFind.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/flights', '/api/flights/approve', '/api/flights/scan', '/api/flights/search'] };

export async function handle(req, { verify = verifySupabaseToken, context = contextFor, start = startScan, kick = kickScan } = {}) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token, { allowFace: true }); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person to see your flights.' });
  const ctx = context(person);
  const path = new URL(req.url).pathname.replace(/\/$/, '');
  try {
    if (req.method === 'GET') return json(200, await load(ctx));
    const body = await req.json().catch(() => ({}));
    const b = body && typeof body === 'object' ? body : {};
    if (path.endsWith('/approve')) return req.method === 'POST' ? json(200, await approve(ctx, b)) : json(405, { error: 'Not allowed' });
    if (path.endsWith('/search')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      return json(200, await searchWatchNow(ctx, String(b.id || ''), { claude: process.env.ANTHROPIC_API_KEY ? new Anthropic({ timeout: 30000, maxRetries: 1 }) : null }));
    }
    if (path.endsWith('/scan')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const scan = await start(ctx);
      if (!scan) return json(200, { started: false, busy: true });
      if (!(await kick(person.uid, scan))) return json(502, { error: 'Hive couldn’t start the look. Try again.' });
      return json(200, { started: true, busy: false });
    }
    const fn = { POST: create, PATCH: change, DELETE: remove }[req.method];
    if (!fn) return json(405, { error: 'Not allowed' });
    return json(200, await fn(ctx, b));
  } catch (e) {
    if (e instanceof FlightError) return json(e.status, { error: e.message });
    if (e.code === '42501') return json(403, { error: 'You can’t change that.' });
    console.error('[flights]', e.message);
    return json(502, { error: 'Hive couldn’t reach your flights just now. Try again.' });
  }
}

export default corsFor((req) => handle(req));
