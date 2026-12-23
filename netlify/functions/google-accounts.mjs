/*
 * Linked Google accounts (src/hive/GoogleAccounts.jsx; netlify/lib/googleAccounts.mjs):
 *
 *   GET    /api/google/accounts              → { accounts }
 *   POST   /api/google/accounts/connect { hint? } → { url }  Google's consent screen for one more account
 *   POST   /api/google/accounts/finish { code, state } → { ok, email }  keeps it, only for the person the state names
 *   PATCH  /api/google/accounts/:id { share_household?, calendar_on?, tasks_on?, color? } → { account }
 *   DELETE /api/google/accounts/:id          → { ok }  forget it (and revoke its token)
 *
 * Signed in with your Hive session (`Authorization: Bearer <Supabase access
 * token>`). Everything runs as you, so you only ever see your own. Google's
 * callback is /api/finances/google/callback (it hands purpose 'g' back to
 * Hive's page), so there is no callback here.
 */
import { corsFor } from '../lib/appCors.mjs';
import { contextFor } from '../lib/actions/index.mjs';
import { FinanceError, denFor, readStateClaims } from '../lib/finances.mjs';
import { GoogleAccountError, PURPOSE, authUrl, exchange, myAccounts, removeAccount, saveAccount, updateAccount } from '../lib/googleAccounts.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/google/accounts', '/api/google/accounts/connect', '/api/google/accounts/finish', '/api/google/accounts/:id'] };

const ID = /^[0-9a-f-]{36}$/i;

/** The person finishing the connect, with the code the callback handed to the page. */
export async function finish(person, body, { ctx, exchangeCode = exchange, save = saveAccount } = {}) {
  const { uid, purpose } = readStateClaims(body?.state);
  if (purpose !== PURPOSE) throw new GoogleAccountError(400, 'That sign-in link is broken. Start again from Settings.');
  if (uid !== person.uid) throw new GoogleAccountError(403, 'That Google link was started by someone else’s Hive account, so nothing was connected.');
  const grant = await exchangeCode(body?.code, { den: denFor(ctx) });
  await save(ctx, grant);
  return { ok: true, email: grant.email };
}

export async function handle(req, params = {}, { verify = verifySupabaseToken, context = contextFor, ...deps } = {}) {
  const path = new URL(req.url).pathname.replace(/\/$/, '');
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'A household screen can’t link Google accounts.' });
  const ctx = context(person);
  try {
    if (path.endsWith('/connect')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const body = await req.json().catch(() => ({}));
      return json(200, { url: authUrl(person.uid, { hint: typeof body.hint === 'string' ? body.hint : undefined }) });
    }
    if (path.endsWith('/finish')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      return json(200, await finish(person, await req.json().catch(() => ({})), { ctx, ...deps }));
    }
    if (params.id) {
      if (!ID.test(params.id)) return json(404, { error: 'No such account.' });
      if (req.method === 'DELETE') return (await removeAccount(ctx, params.id)) ? json(200, { ok: true }) : json(404, { error: 'No such account.' });
      if (req.method === 'PATCH') {
        const row = await updateAccount(ctx, params.id, await req.json().catch(() => ({})));
        return row ? json(200, { account: row }) : json(404, { error: 'No such account.' });
      }
      return json(405, { error: 'Not allowed' });
    }
    if (req.method !== 'GET') return json(405, { error: 'Not allowed' });
    return json(200, { accounts: await myAccounts(ctx) });
  } catch (e) {
    if (e instanceof FinanceError) return json(e.status, { error: e.message });
    if (e.constructor?.name === 'Unconfigured') return json(503, { error: e.message });
    console.error('[google-accounts]', e.message);
    return json(502, { error: 'Hive couldn’t do that just now. Try again.' });
  }
}

export default (req, context) => corsFor((r) => handle(r, context?.params || {}))(req);
