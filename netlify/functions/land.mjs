/*
 * The Land tool (src/hive/Land.jsx; netlify/lib/hiveLand.mjs):
 *
 *   GET    /api/land   → { searches, anchors, listings }   all of yours
 *   POST   /api/land   { what: search|anchor|listing, ...fields } → { id }
 *   PATCH  /api/land   { what, id, ...fields that change } → { ok }
 *   DELETE /api/land   { what, id } → { ok }
 *
 * Signed in with your Hive session. Everything here is yours alone.
 */
import { contextFor } from '../lib/actions/index.mjs';
import { LandError, change, create, load, remove } from '../lib/hiveLand.mjs';
import { corsFor } from '../lib/appCors.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/land'] };

export async function handle(req, { verify = verifySupabaseToken, context = contextFor } = {}) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token, { allowFace: true }); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person to see your searches.' });
  const ctx = context(person);
  try {
    if (req.method === 'GET') return json(200, await load(ctx));
    const fn = { POST: create, PATCH: change, DELETE: remove }[req.method];
    if (!fn) return json(405, { error: 'Not allowed' });
    const body = await req.json().catch(() => ({}));
    return json(200, await fn(ctx, body && typeof body === 'object' ? body : {}));
  } catch (e) {
    if (e instanceof LandError) return json(e.status, { error: e.message, ...(e.id ? { id: e.id } : {}) });
    console.error('[land]', e.message);
    return json(502, { error: 'Hive couldn’t reach your searches just now. Try again.' });
  }
}

export default corsFor((req) => handle(req));
