/*
 * A Flight Watch look (netlify/lib/hiveFlightsFind.mjs) as a Netlify background
 * function: the caller gets a 202 at once and it has up to 15 minutes. Started by
 * /api/flights/scan, or the morning schedule, with the key from scanKey(). Never throws.
 */
import Anthropic from '@anthropic-ai/sdk';
import { contextFor } from '../lib/actions/index.mjs';
import { personById } from '../lib/actions/person.mjs';
import { runFlights, scanKeyOk } from '../lib/hiveFlightsFind.mjs';
import { notify } from '../lib/notify.mjs';

export const config = { path: '/api/flights/scan-background', background: true };
const ID = /^[0-9a-f-]{36}$/;

export default async (req) => {
  if (req.method !== 'POST' || !scanKeyOk(req.headers.get('x-flights-key'))) return;
  try {
    const body = await req.json().catch(() => ({}));
    if (!ID.test(String(body.uid)) || !ID.test(String(body.scan))) return;
    const ctx = contextFor(await personById(body.uid));
    const claude = process.env.ANTHROPIC_API_KEY ? new Anthropic({ timeout: 90000, maxRetries: 1 }) : null;
    const out = await runFlights(ctx, body.scan, { claude, send: notify, contextOf: contextFor });
    console.log('[flights] look', out.ok ? 'done' : 'failed', out.found ? JSON.stringify({ ...out.found, notes: undefined }) : ''); // counts only
  } catch (e) {
    console.error('[flights] background work failed:', e.message);
  }
};
