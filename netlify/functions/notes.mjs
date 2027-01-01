/*
 * The Notes tool (src/hive/Notes.jsx; netlify/lib/hiveNotes.mjs):
 *
 *   GET    /api/notes[?household=1]   → { notes }   yours, plus the household's shared ones
 *   POST   /api/notes   { title?, body?, labels?, pinned?, shared? } → { id }
 *   PATCH  /api/notes   { id, ...fields that change } → { ok }
 *   DELETE /api/notes   { id } → { ok }
 *
 * Signed in with your Hive session. Only your own notes can be changed.
 */
import { contextFor } from '../lib/actions/index.mjs';
import { NoteError, changeNote, createNote, deleteNote, load } from '../lib/hiveNotes.mjs';
import { householdMembers, householdOf } from '../lib/household.mjs';
import { corsFor } from '../lib/appCors.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/notes'] };

const membersOf = async (uid) => {
  const hid = await householdOf(uid);
  return hid ? householdMembers(hid) : [];
};

export async function handle(req, { verify = verifySupabaseToken, context = contextFor, members = membersOf } = {}) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token, { allowFace: true }); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person to see your notes.' });
  const ctx = context(person);
  try {
    if (req.method === 'GET') return json(200, await load(ctx, { household: new URL(req.url).searchParams.get('household') === '1' }, { members, contextOf: context }));
    const fn = { POST: createNote, PATCH: changeNote, DELETE: deleteNote }[req.method];
    if (!fn) return json(405, { error: 'Not allowed' });
    const body = await req.json().catch(() => ({}));
    return json(200, await fn(ctx, body && typeof body === 'object' ? body : {}));
  } catch (e) {
    if (e instanceof NoteError) return json(e.status, { error: e.message });
    console.error('[notes]', e.message);
    return json(502, { error: 'Hive couldn’t reach your notes just now. Try again.' });
  }
}

export default corsFor((req) => handle(req));
