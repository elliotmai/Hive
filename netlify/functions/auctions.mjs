/*
 * The Auction Watch tool (src/hive/Auctions.jsx; netlify/lib/hiveAuctions.mjs):
 *
 *   GET    /api/auctions        → { watches, lots, scan }   all of yours
 *   POST   /api/auctions        { what: 'watch', want, sites?, filters? } → { id }
 *   PATCH  /api/auctions        { what: watch|lot, id, ...fields that change } → { ok }
 *   DELETE /api/auctions        { what: 'watch', id } → { ok }
 *   POST   /api/auctions/scan   {} → { started, busy }   look now (Nellis and the other ready sites)
 *
 * Signed in with your Hive session. Everything here is yours alone. It never bids.
 */
import { corsFor } from '../lib/appCors.mjs';
import { contextFor } from '../lib/actions/index.mjs';
import { AuctionError, change, create, load, remove } from '../lib/hiveAuctions.mjs';
import { kickScan, startScan } from '../lib/hiveAuctionsFind.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/auctions', '/api/auctions/scan'] };

export async function handle(req, { verify = verifySupabaseToken, context = contextFor, start = startScan, kick = kickScan } = {}) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token, { allowFace: true }); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person to see your watches.' });
  const ctx = context(person);
  try {
    if (new URL(req.url).pathname.endsWith('/scan')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const scan = await start(ctx);
      if (!scan) return json(200, { started: false, busy: true });
      return json(200, { started: await kick(person.uid, scan) });
    }
    if (req.method === 'GET') return json(200, await load(ctx));
    const fn = { POST: create, PATCH: change, DELETE: remove }[req.method];
    if (!fn) return json(405, { error: 'Not allowed' });
    const body = await req.json().catch(() => ({}));
    return json(200, await fn(ctx, body && typeof body === 'object' ? body : {}));
  } catch (e) {
    if (e instanceof AuctionError) return json(e.status, { error: e.message });
    console.error('[auctions]', e.message);
    return json(502, { error: 'Hive couldn’t reach your watches just now. Try again.' });
  }
}

export default corsFor((req) => handle(req));
