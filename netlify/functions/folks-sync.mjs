/*
 * POST /api/folks/import { vcf }: add the birthdays in an exported contacts file.
 * POST /api/folks/sync: read the birthdays on your calendars and add what
 * Folks is missing (netlify/lib/folksBirthdays.mjs). Yours alone, like Folks.
 */
import { contextFor } from '../lib/actions/index.mjs';
import { load } from '../lib/hiveFolks.mjs';
import { applyBirthdays, birthdaysFromVcf, syncBirthdays } from '../lib/folksBirthdays.mjs';
import { corsFor } from '../lib/folksCors.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';
import { todayIn } from '../../src/hive/folksModel.js';

export const config = { path: ['/api/folks/sync', '/api/folks/import'] };

export async function handle(req, { verify = verifySupabaseToken, context = contextFor, sync = syncBirthdays } = {}) {
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person to sync your people.' });
  const ctx = context(person);
  try {
    if (new URL(req.url).pathname.endsWith('/import')) {
      const body = await req.json().catch(() => ({}));
      const vcf = typeof body.vcf === 'string' ? body.vcf.slice(0, 4_000_000) : '';
      const found = birthdaysFromVcf(vcf);
      if (!found.length) return json(400, { error: 'No birthdays found in that file. Export your contacts as a .vcf and try again.' });
      return json(200, await apply(ctx, found, { load }));
    }
    return json(200, await sync(ctx, { load, today: todayIn(ctx.tz) }));
  } catch (e) {
    console.error('[folks-sync]', e.message);
    const imp = new URL(req.url).pathname.endsWith('/import');
    return json(502, { error: imp ? 'Hive couldn’t save those contacts just now.' : 'Hive couldn’t read your calendars just now. Try again.' });
  }
}

export default corsFor((req) => handle(req));
