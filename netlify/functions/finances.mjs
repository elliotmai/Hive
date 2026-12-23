/*
 * Finances (src/hive/Finances.jsx; netlify/lib/finances.mjs):
 *
 *   GET    /api/finances                       → { accounts, scan, last, marks }
 *   POST   /api/finances/connect   { hint? }   → { url }  Google's consent screen for one more email account
 *   GET    /api/finances/google/callback       ← Google, then back to Hive (#finances) with the code
 *   POST   /api/finances/finish   { code, state } → { ok, email }  keeps the account, only for the person the state names
 *   DELETE /api/finances/accounts/:id          → { ok }   forget an account (and revoke its token)
 *   POST   /api/finances/scan                  → { started }
 *   POST   /api/finances/marks     { key, mark } → { ok }  mark: canceled | not_recurring | hidden | keep | null
 *
 * Signed in with your Hive session (`Authorization: Bearer <Supabase access
 * token>`), except Google's callback, which carries Hive's signed state.
 * Everything runs as you, so you only ever see your own.
 */
import { corsFor } from '../lib/appCors.mjs';
import { contextFor } from '../lib/actions/index.mjs';
import {
  FinanceError, KEY_RE, authUrl, denFor, exchangeCode, hiveUrl, kickScan, stateDevOrigin, latest, myAccounts, readState, readStateClaims, removeAccount, saveAccount, setMark, startScan,
} from '../lib/finances.mjs';
import { ImapAuthError, appPassword, icloudEmail, verifyIcloud } from '../lib/financesImap.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/finances', '/api/finances/connect', '/api/finances/finish', '/api/finances/icloud', '/api/finances/google/callback', '/api/finances/accounts/:id', '/api/finances/scan', '/api/finances/marks'] };

const ID = /^[0-9a-f-]{36}$/i;
const MARKS = new Set(['canceled', 'not_recurring', 'hidden', 'keep']);
const KEY = KEY_RE;

/** Back to Hive's Finances, with what happened. */
const back = (q) => new Response(null, { status: 302, headers: { location: `${hiveUrl()}/?${new URLSearchParams(q)}#finances`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });

/** Back to Settings, Linked Google accounts (netlify/functions/google-accounts.mjs finishes it). */
function backToAccounts(url) {
  const q = { gaccounts: 'error', why: 'Couldn’t connect that account. Try again.' };
  if (url.searchParams.get('error')) { q.gaccounts = 'canceled'; delete q.why; }
  else {
    const code = url.searchParams.get('code') || '';
    try {
      readStateClaims(url.searchParams.get('state'));
      if (code.length >= 10 && code.length <= 2048) Object.assign(q, { gaccounts: 'finish', fcode: code, fstate: url.searchParams.get('state') }, { why: undefined });
    } catch (e) { q.why = e.message.slice(0, 200); }
  }
  Object.keys(q).forEach((k) => q[k] === undefined && delete q[k]);
  return new Response(null, { status: 302, headers: { location: `${hiveUrl()}/?${new URLSearchParams(q)}`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}

/**
 * Google's callback saves nothing: it hands the code back to Hive's page,
 * which posts it to /finish with the person's own session. The account is
 * only kept when that session is the person the state was made for, so a
 * consent link someone else started can't file your mail under their name.
 */
export function callback(url) {
  // A dev or sandbox sign-in comes back to production's address (the only one Google
  // knows); hand it on to the deploy that started it, which checks the state itself.
  const dev = stateDevOrigin(url.searchParams.get('state'));
  if (dev && dev !== url.origin) return new Response(null, { status: 302, headers: { location: `${dev}${url.pathname}${url.search}`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  // Linked Google accounts (Calendar and Tasks) share this redirect address, so
  // Google's console needs no new entry; their state says which flow it is.
  let purpose = null;
  try { purpose = readStateClaims(url.searchParams.get('state')).purpose; } catch { /* the flow below says what's wrong */ }
  if (purpose === 'g') return backToAccounts(url);
  if (url.searchParams.get('error')) return back({ finances: 'canceled' });
  try {
    readState(url.searchParams.get('state')); // expired or forged: say so now
    const code = url.searchParams.get('code') || '';
    if (code.length < 10 || code.length > 2048) throw new FinanceError(400, 'Google didn’t send a code. Try again.');
    // Not `code`/`state`: Supabase's sign-in reads those from Hive's address as its own.
    return back({ finances: 'finish', fcode: code, fstate: url.searchParams.get('state') });
  } catch (e) {
    return back({ finances: 'error', why: (e instanceof FinanceError ? e.message : 'Couldn’t connect that account. Try again.').slice(0, 200) });
  }
}

/** The person finishing the connect, with the code from Google's callback. */
export async function finish(person, body, { ctx, exchange = exchangeCode, save = saveAccount, kick = kickScan, start = startScan } = {}) {
  const uid = readState(body?.state);
  if (uid !== person.uid) throw new FinanceError(403, 'That Google link was started by someone else’s Hive account, so nothing was connected.');
  const { email, refreshToken } = await exchange(body?.code, { den: denFor(ctx) });
  await save(ctx, email, refreshToken);
  // A first look straight away, so the list fills in while they watch.
  const scan = await start(ctx).catch(() => null);
  if (scan) await kick(person.uid, scan);
  return { ok: true, email };
}

/**
 * Connect iCloud Mail with an Apple app-specific password: checked against
 * Apple first, then kept sealed. The password is never echoed or logged.
 */
export async function connectIcloud(person, body, { ctx, verifyMail = verifyIcloud, save = saveAccount, kick = kickScan, start = startScan } = {}) {
  const email = icloudEmail(body?.email);
  if (!email) throw new FinanceError(400, 'Type the iCloud email address.');
  const password = appPassword(body?.password);
  if (!password) throw new FinanceError(400, 'That doesn’t look like an app-specific password. Apple shows it as four groups of four letters.');
  try {
    await verifyMail({ email, password });
  } catch (e) {
    if (e instanceof ImapAuthError) throw new FinanceError(400, 'Apple didn’t accept that email and app-specific password. Check both, or make a new password.');
    throw new FinanceError(502, 'iCloud Mail couldn’t be reached just now. Try again in a minute.');
  }
  await save(ctx, email, password, 'icloud');
  const scan = await start(ctx).catch(() => null);
  if (scan) await kick(person.uid, scan);
  return { ok: true, email };
}

export async function handle(req, params = {}, { verify = verifySupabaseToken, context = contextFor, kick = kickScan, ...deps } = {}) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, '');
  if (path.endsWith('/google/callback')) return req.method === 'GET' ? callback(url) : json(405, { error: 'Not allowed' });

  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Finances is personal: a household screen can’t open it.' });
  const ctx = context(person);
  try {
    if (path.endsWith('/connect')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const body = await req.json().catch(() => ({}));
      return json(200, { url: authUrl(person.uid, { hint: typeof body.hint === 'string' ? body.hint : undefined }) });
    }
    if (path.endsWith('/icloud')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      return json(200, await connectIcloud(person, await req.json().catch(() => ({})), { ctx, kick, ...deps }));
    }
    if (path.endsWith('/finish')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      return json(200, await finish(person, await req.json().catch(() => ({})), { ctx, kick, ...deps }));
    }
    if (params.id) {
      if (req.method !== 'DELETE') return json(405, { error: 'Not allowed' });
      if (!ID.test(params.id)) return json(404, { error: 'No such account.' });
      return (await removeAccount(ctx, params.id)) ? json(200, { ok: true }) : json(404, { error: 'No such account.' });
    }
    if (path.endsWith('/scan')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      if (!(await myAccounts(ctx)).some((a) => a.status === 'ok')) return json(409, { error: 'Connect an email account first.' });
      const scan = await startScan(ctx);
      if (!scan) return json(200, { started: true, already: true });
      const started = await kick(person.uid, scan);
      if (!started) {
        await ctx.as((tx) => tx`update money.scans set status = 'failed', finished_at = now(), error = 'Couldn’t start' where id = ${scan}`);
        return json(502, { error: 'Hive couldn’t start the scan. Try again.' });
      }
      return json(200, { started: true });
    }
    if (path.endsWith('/marks')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const body = await req.json().catch(() => ({}));
      if (typeof body.key !== 'string' || !KEY.test(body.key)) return json(400, { error: 'Unknown finding.' });
      if (body.mark !== null && !MARKS.has(body.mark)) return json(400, { error: 'Unknown mark.' });
      await setMark(ctx, body.key, body.mark);
      return json(200, { ok: true });
    }
    if (req.method !== 'GET') return json(405, { error: 'Not allowed' });
    const [accounts, l] = await Promise.all([myAccounts(ctx), latest(ctx)]);
    return json(200, { accounts, scan: l.done, last: l.last, marks: l.marks });
  } catch (e) {
    if (e instanceof FinanceError) return json(e.status, { error: e.message });
    if (e.constructor?.name === 'Unconfigured') return json(503, { error: e.message });
    console.error('[finances]', e.message);
    return json(502, { error: 'Hive couldn’t do that just now. Try again.' });
  }
}

export default (req, context) => corsFor((r) => handle(r, context?.params || {}))(req);
