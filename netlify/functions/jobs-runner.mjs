/*
 * The Job Search browser runner's door (netlify/lib/jobsRunner.mjs): the box in
 * runner/ asks for the next portal to check (GET /api/jobs/runner/next) and
 * sends back what the page said (POST /api/jobs/runner/result). Only the one
 * key whose hash is in JOBS_RUNNER_KEY_HASH, acting only for JOBS_RUNNER_UID.
 */
import Anthropic from '@anthropic-ai/sdk';
import { contextFor } from '../lib/actions/index.mjs';
import { personById } from '../lib/actions/person.mjs';
import { hiveUrl } from '../lib/finances.mjs';
import { nextCheck, nextPdf, runnerKeyOk, takePdf, takeResult } from '../lib/jobsRunner.mjs';
import { takeHistory } from '../lib/jobsHistory.mjs';
import { getProfile } from '../lib/jobs.mjs';
import { notify } from '../lib/notify.mjs';

export const config = { path: ['/api/jobs/runner/next', '/api/jobs/runner/result', '/api/jobs/runner/pdf-next', '/api/jobs/runner/pdf-result', '/api/jobs/runner/history'] };

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const ID = /^[0-9a-f-]{36}$/i;

export async function handle(req, { claude = new Anthropic(), send = notify, uid = process.env.JOBS_RUNNER_UID, key = process.env.JOBS_RUNNER_KEY_HASH, syncKey = process.env.JOBS_SYNC_KEY_HASH, lookup = personById, context = contextFor } = {}) {
  const path = new URL(req.url).pathname.replace(/\/$/, '');
  const isHistory = path.endsWith('/history');
  if (!runnerKeyOk(req.headers.get('x-runner-key'), isHistory ? syncKey : key)) return json(401, { error: 'No.' });
  if (!ID.test(String(uid || ''))) return json(503, { error: 'The runner has no person set.' });
  try {
    const ctx = context(await lookup(uid));
    if (isHistory) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const b = await req.json().catch(() => ({}));
      if (typeof b.markdown !== 'string' || b.markdown.length > 200000) return json(400, { error: 'Send the log as text.' });
      return json(200, await takeHistory(ctx, b.markdown, await getProfile(ctx), { claude }));
    }
    if (path.endsWith('/pdf-next')) {
      if (req.method !== 'GET') return json(405, { error: 'Not allowed' });
      return json(200, { task: await nextPdf(ctx) });
    }
    if (path.endsWith('/pdf-result')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const b = await req.json().catch(() => ({}));
      if (!ID.test(String(b.id))) return json(400, { error: 'Unknown file.' });
      return json(200, await takePdf(ctx, { id: b.id, pdf_b64: b.pdf_b64, error: typeof b.error === 'string' ? b.error : '' }));
    }
    if (path.endsWith('/next')) {
      if (req.method !== 'GET') return json(405, { error: 'Not allowed' });
      return json(200, { task: await nextCheck(ctx) });
    }
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    const b = await req.json().catch(() => ({}));
    if (!ID.test(String(b.id))) return json(400, { error: 'Unknown portal.' });
    const out = await takeResult(ctx, { id: b.id, outcome: String(b.outcome || ''), text: typeof b.text === 'string' ? b.text : '' }, { claude, send, uid, base: hiveUrl() });
    return json(200, { ok: true, moved: out.moved });
  } catch (e) {
    console.error('[jobs-runner] failed:', e.message); // never the login or the page text
    return json(e.status || 502, { error: 'That didn’t work.' });
  }
}

export default (req) => handle(req);
