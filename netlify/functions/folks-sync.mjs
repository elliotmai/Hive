/*
 * POST /api/folks/sync: read the birthdays on your calendars and add what
 * Folks is missing (netlify/lib/folksBirthdays.mjs). Yours alone, like Folks.
 */
import { contextFor } from '../lib/actions/index.mjs';
import { load } from '../lib/hiveFolks.mjs';
import { syncBirthdays } from '../lib/folksBirthdays.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';
import { todayIn } from '../../src/hive/folksModel.js';

export const config = { path: ['/api/folks/sync'] };

export async function handle(req, { verify = verifySupabaseToken, context = contextFor, sync = syncBirthdays } = {}) {
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person to sync your people.' });
  const ctx = context(person);
  try {
    return json(200, await sync(ctx, { load, today: todayIn(ctx.tz) }));
  } catch (e) {
    console.error('[folks-sync]', e.message);
    return json(502, { error: 'Hive couldn’t read your calendars just now. Try again.' });
  }
}

export default (req) => handle(req);
