/*
 * A Job Search scan, application packet, tailored resume or PDF read (netlify/lib/jobs.mjs), as a Netlify
 * background function: the caller gets a 202 at once and it has up to 15
 * minutes. Started by /api/jobs/scan, a phone button, or the daily schedule,
 * with the key from scanKey(). Never throws: Netlify retries a background
 * function that does.
 */
import Anthropic from '@anthropic-ai/sdk';
import { contextFor } from '../lib/actions/index.mjs';
import { personById } from '../lib/actions/person.mjs';
import { markRescore, packetFor, readPdfResume, rescoreListings, runScan, scanKeyOk, tailorFor } from '../lib/jobs.mjs';
import { notify } from '../lib/notify.mjs';

// A literal: Netlify reads config without running the module.
export const config = { path: '/api/jobs/scan-background', background: true };

const ID = /^[0-9a-f-]{36}$/;

export default async (req) => {
  if (req.method !== 'POST' || !scanKeyOk(req.headers.get('x-jobs-key'))) return;
  try {
    const body = await req.json().catch(() => ({}));
    if (!ID.test(String(body.uid))) return;
    const ctx = contextFor(await personById(body.uid));
    if (ID.test(String(body.packet))) {
      console.log('[jobs] packet', (await packetFor(ctx, body.packet, { claude: new Anthropic() })) ? 'done' : 'skipped');
    } else if (ID.test(String(body.tailor))) {
      console.log('[jobs] tailored resume', (await tailorFor(ctx, body.tailor, { claude: new Anthropic() })) ? 'done' : 'failed');
    } else if (ID.test(String(body.resume))) {
      const read = await readPdfResume(ctx, body.resume, { claude: new Anthropic() });
      console.log('[jobs] pdf resume', read ? 'read' : 'failed');
      if (read) await rescoreListings(ctx, await markRescore(ctx), { claude: new Anthropic() });
    } else if (typeof body.rescore === 'string' && body.rescore.length < 64) {
      const n = await rescoreListings(ctx, body.rescore, { claude: new Anthropic() });
      console.log('[jobs] rescore', n === null ? 'left to a later edit' : `${n} scored`);
    } else if (ID.test(String(body.scan))) {
      const out = await runScan(ctx, body.scan, { claude: new Anthropic(), send: notify });
      console.log('[jobs] scan', out.ok ? 'done' : 'failed', out.found ? JSON.stringify(out.found) : ''); // counts only
    }
  } catch (e) {
    console.error('[jobs] background work failed:', e.message);
  }
};
