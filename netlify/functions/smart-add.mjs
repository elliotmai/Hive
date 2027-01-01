/*
 * POST /api/smart-add { kind: 'tasks' | 'notes', text, today: 'YYYY-MM-DD' }
 *   → { items }  (netlify/lib/smartAdd.mjs; the shape depends on kind). Tasks may send
 *     projects: [{ id, name, hint? }] and get project_id on each item.
 * POST /api/smart-add { kind: 'pick', text, options: [{ id, name, hint? }] } → { id | null }: the option a line belongs to.
 * Signed in with your Hive session. Nothing is saved here: the page shows
 * the items as a preview and saves them through /api/tasks or /api/notes.
 * 503 means Claude isn't available; the page then uses its own rules.
 */
import { corsFor } from '../lib/appCors.mjs';
import { json } from '../lib/shared.mjs';
import { SmartUnavailable, pickOption, smartItems } from '../lib/smartAdd.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/smart-add'] };

export async function handle(req, { verify = verifySupabaseToken, ...deps } = {}) {
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token, { allowFace: true }); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person.' });
  const body = await req.json().catch(() => ({}));
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) return json(400, { error: 'Type something first.' });
  try {
    if (body.kind === 'pick') return json(200, { id: await pickOption(text, body.options, deps) });
    return json(200, { items: await smartItems(body.kind, text, body.today, { ...deps, projects: body.projects }) });
  } catch (e) {
    if (e instanceof SmartUnavailable) return json(503, { error: 'Smart add is not available right now.' });
    console.error('[smart-add]', e.message);
    return json(502, { error: 'Smart add failed.' });
  }
}

export default corsFor((req) => handle(req));
