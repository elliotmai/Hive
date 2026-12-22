/*
 * One person's Auction Watch look (netlify/lib/hiveAuctionsFind.mjs) as a Netlify background function:
 * the caller gets a 202 at once and it has up to 15 minutes. Started by /api/auctions/scan or the
 * 15-minute tick, with the key from scanKey(). Never throws.
 */
import Anthropic from '@anthropic-ai/sdk';
import { contextFor } from '../lib/actions/index.mjs';
import { personById } from '../lib/actions/person.mjs';
import { runFind, scanKeyOk } from '../lib/hiveAuctionsFind.mjs';
import { notify } from '../lib/notify.mjs';

export const config = { path: '/api/auctions/scan-background', background: true };
const ID = /^[0-9a-f-]{36}$/;

export default async (req) => {
  if (req.method !== 'POST' || !scanKeyOk(req.headers.get('x-auctions-key'))) return;
  try {
    const body = await req.json().catch(() => ({}));
    if (!ID.test(String(body.uid)) || !ID.test(String(body.scan))) return;
    const ctx = contextFor(await personById(body.uid));
    const out = await runFind(ctx, body.scan, { claude: new Anthropic(), send: notify });
    console.log('[auctions] look', out.ok ? 'done' : 'failed', out.found ? JSON.stringify(out.found) : ''); // counts only
  } catch (e) {
    console.error('[auctions] background work failed:', e.message);
  }
};
