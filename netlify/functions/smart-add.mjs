/*
 * POST /api/smart-add { kind: 'tasks' | 'notes', text, today: 'YYYY-MM-DD' }
 *   → { items }  (netlify/lib/smartAdd.mjs; the shape depends on kind)
 * Signed in with your Hive session. Nothing is saved here: the page shows
 * the items as a preview and saves them through /api/tasks or /api/notes.
 * 503 means Claude isn't available; the page then uses its own rules.
 */
import { json } from '../lib/shared.mjs';
import { SmartUnavailable, smartItems } from '../lib/smartAdd.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/smart-add'] };

export async function handle(req, { verify = verifySupabaseToken, ...deps } = {}) {
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person.' });
  const body = await req.json().catch(() => ({}));
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) return json(400, { error: 'Type something first.' });
  try {
    return json(200, { items: await smartItems(body.kind, text, body.today, deps) });
  } catch (e) {
    if (e instanceof SmartUnavailable) return json(503, { error: 'Smart add is not available right now.' });
    console.error('[smart-add]', e.message);
    return json(502, { error: 'Smart add failed.' });
  }
}

export default (req) => handle(req);
