/*
 * Land helpers that reach outside Hive (netlify/lib/hiveLandAssist.mjs):
 *
 *   POST /api/land/read    { text } → { listing }   Claude reads pasted listing text; nothing is saved
 *   POST /api/land/scan    {} → { started, busy }   look for new listings now (alert emails, feeds)
 *   POST /api/land/places  {} → { found, tried }   finds each of your places on the map
 *   POST /api/land/enrich  { id }   → { learned, needsAddress, needsPlaces }   fills in what public maps say
 *
 * Signed in with your Hive session.
 */
import { contextFor } from '../lib/actions/index.mjs';
import { kickScan, startScan } from '../lib/hiveLandFind.mjs';
import { LandUnavailable, enrichListing, geocodeAnchors, readListing } from '../lib/hiveLandAssist.mjs';
import { corsFor } from '../lib/appCors.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/land/read', '/api/land/enrich', '/api/land/places', '/api/land/scan'] };

export async function handle(req, { verify = verifySupabaseToken, context = contextFor, read = readListing, enrich = enrichListing, places = geocodeAnchors } = {}) {
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person first.' });
  const body = await req.json().catch(() => ({}));
  const path = new URL(req.url).pathname;
  try {
    if (path.endsWith('/read')) {
      const text = String(body?.text ?? '').trim();
      if (text.length < 20) return json(400, { error: 'Paste the listing text first.' });
      return json(200, { listing: await read(text) });
    }
    if (path.endsWith('/scan')) {
      const ctx = context(person);
      const scan = await startScan(ctx);
      if (!scan) return json(200, { started: false, busy: true });
      return json(200, { started: await kickScan(person.uid, scan) });
    }
    if (path.endsWith('/places')) return json(200, await places(context(person)));
    const r = await enrich(context(person), body?.id);
    if (r.status !== 200) return json(r.status, { error: r.error });
    return json(200, { learned: r.learned, needsAddress: r.needsAddress, needsPlaces: r.needsPlaces });
  } catch (e) {
    if (e instanceof LandUnavailable) return json(503, { error: 'Claude couldn’t read that just now. Fill it in by hand, or try again.' });
    console.error('[land-assist]', e.message);
    return json(502, { error: 'Couldn’t reach the map services just now. Try again.' });
  }
}

export default corsFor((req) => handle(req));
