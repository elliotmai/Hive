/*
 * Job Search (src/hive/Jobs.jsx; netlify/lib/jobs.mjs):
 *
 *   GET    /api/jobs                          → { profile, listings, applications, events, vault, last, mailAccounts }
 *   PUT    /api/jobs/profile      { ... }     → { profile }
 *   POST   /api/jobs/scan                     → { started }
 *   POST   /api/jobs/listings/:id  { decision: interested | skipped | new }  → { application? }
 *   POST   /api/jobs/applications { company, title, url?, status? }  → { id }   a role you found yourself
 *   PATCH  /api/jobs/applications/:id { status?, note?, notes?, url?, on? }  → { ok }
 *   DELETE /api/jobs/applications/:id         → { ok }
 *   POST   /api/jobs/resumes { filename, name?, data (base64) }  → { id, status }   one of your resumes (.docx, .pdf, .txt)
 *   DELETE /api/jobs/resumes/:id              → { ok }
 *   POST   /api/jobs/applications/:id/tailor  → { started }   build a resume for this role from your resumes
 *   GET    /api/jobs/files/:id                ← the file itself (a resume or a tailored one), as a download
 *   POST   /api/jobs/vault { company, portal_url?, username, password }  → { entry }  the password is sealed, never returned
 *   POST   /api/jobs/vault-import { data (base64 .xlsx) }  → { stored, companies }  seal every password in a tracking spreadsheet
 *   DELETE /api/jobs/vault/:id                → { ok }
 *   POST   /api/jobs/act?t=…                  ← a phone button (Interested / Skip), signed by Hive, no sign-in
 *
 * Signed in with your Hive session (`Authorization: Bearer <Supabase access
 * token>`), except the phone buttons. Everything runs as you.
 */
import { contextFor } from '../lib/actions/index.mjs';
import { personById } from '../lib/actions/person.mjs';
import {
  JobError, addResume, answerSkills, applyRules, cleanProfile, createApplication, decide, deleteFile, getFile, companyAction, importLogins, kickJob, kickPacket, kickResume, kickScan, kickTailor, markRescore, overview, patchApplication, readActToken, profileChanged, getProfile, saveProfile, saveVault, startScan, startTailor,
} from '../lib/jobs.mjs';
import { corsFor } from '../lib/appCors.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/jobs', '/api/jobs/profile', '/api/jobs/scan', '/api/jobs/companies', '/api/jobs/skills', '/api/jobs/act', '/api/jobs/listings/:id', '/api/jobs/applications', '/api/jobs/applications/:id', '/api/jobs/applications/:id/tailor', '/api/jobs/resumes', '/api/jobs/resumes/:id', '/api/jobs/files/:id', '/api/jobs/vault', '/api/jobs/vault-import', '/api/jobs/vault/:id'] };

const ID = /^[0-9a-f-]{36}$/i;

/** Interested starts an application; its packet is written in the background so the tap answers at once. */
async function choose(person, ctx, listingId, decision, { kickPkt = kickPacket, learn = async () => {} } = {}) {
  const out = await decide(ctx, listingId, decision);
  if (!out) return null;
  await learn(); // a yes or no is taste: re-score what's still open (debounced)
  if (out.application && !out.existed) await kickPkt(person.uid, out.application);
  return out;
}

export async function handle(req, params = {}, { verify = verifySupabaseToken, context = contextFor, lookup = personById, kick = kickScan, kickPkt = kickPacket, kickPdf = kickResume, kickTail = kickTailor, kickWork = kickJob } = {}) {
  const rescoreSoon = async (ctx, uid) => {
    const at = await markRescore(ctx).catch(() => null);
    if (at) await kickWork(uid, { rescore: at });
  };
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, '');

  // A phone button: the signed link says who and what, so it needs no session.
  if (path.endsWith('/act')) {
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    try {
      const t = readActToken(url.searchParams.get('t'));
      const person = await lookup(t.uid);
      const actx = context(person);
      const out = await choose(person, actx, t.listing, t.decision, { kickPkt, learn: () => rescoreSoon(actx, person.uid) });
      return out ? json(200, { ok: true }) : json(404, { error: 'That role is gone.' });
    } catch (e) {
      if (e instanceof JobError) return json(e.status, { error: e.message });
      console.error('[jobs] phone button failed:', e.message);
      return json(502, { error: 'Hive couldn’t do that just now.' });
    }
  }

  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token, { allowFace: true }); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Job Search is personal: a household screen can’t open it.' });
  const ctx = context(person);
  try {
    if (path.endsWith('/profile')) {
      if (req.method !== 'PUT') return json(405, { error: 'Not allowed' });
      const next = cleanProfile(await req.json().catch(() => ({})));
      const before = await getProfile(ctx);
      const saved = await saveProfile(ctx, next);
      await applyRules(ctx, await getProfile(ctx)).catch(() => {});
      if (before && profileChanged(before, saved)) await rescoreSoon(ctx, person.uid);
      return json(200, { profile: saved });
    }
    if (path.endsWith('/scan')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const scan = await startScan(ctx);
      if (!scan) return json(200, { started: true, already: true });
      if (!(await kick(person.uid, scan))) {
        await ctx.as((tx) => tx`update jobs.scans set status = 'failed', finished_at = now(), error = 'Couldn’t start' where id = ${scan}`);
        return json(502, { error: 'Hive couldn’t start the scan. Try again.' });
      }
      return json(200, { started: true });
    }
    if (path.endsWith('/skills')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const body = await req.json().catch(() => ({}));
      const out = await answerSkills(ctx, body.answers);
      await rescoreSoon(ctx, person.uid);
      return json(200, out);
    }
    if (path.endsWith('/companies')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const body = await req.json().catch(() => ({}));
      const out = await companyAction(ctx, body);
      if (out.prefer) await rescoreSoon(ctx, person.uid);
      if (out.refresh) {
        const scan = await startScan(ctx);
        if (scan && !(await kick(person.uid, scan))) {
          await ctx.as((tx) => tx`update jobs.scans set status = 'failed', finished_at = now(), error = 'Couldn’t start' where id = ${scan}`);
          return json(502, { error: 'Hive couldn’t start the search. Try again.' });
        }
      }
      return json(200, { ok: true });
    }
    if (path.endsWith('/resumes')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const made = await addResume(ctx, await req.json().catch(() => ({})));
      if (made.status === 'reading') await kickPdf(person.uid, made.id);
      else await rescoreSoon(ctx, person.uid);
      return json(200, made);
    }
    if (path.includes('/resumes/')) {
      if (req.method !== 'DELETE' || !ID.test(params.id || '')) return json(405, { error: 'Not allowed' });
      const gone = await deleteFile(ctx, params.id);
      if (gone) await rescoreSoon(ctx, person.uid);
      return gone ? json(200, { ok: true }) : json(404, { error: 'No such resume.' });
    }
    if (path.includes('/files/')) {
      if (req.method !== 'GET' || !ID.test(params.id || '')) return json(405, { error: 'Not allowed' });
      const file = await getFile(ctx, params.id);
      if (!file) return json(404, { error: 'No such file.' });
      return new Response(Buffer.from(file.bytes_b64, 'base64'), { status: 200, headers: {
        'content-type': file.mime, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
        'content-disposition': `attachment; filename="${file.name.replace(/[^\w .-]+/g, '_')}"`,
      } });
    }
    if (path.endsWith('/tailor')) {
      if (req.method !== 'POST' || !ID.test(params.id || '')) return json(405, { error: 'Not allowed' });
      if (!(await startTailor(ctx, params.id))) return json(200, { started: true, already: true });
      if (!(await kickTail(person.uid, params.id))) {
        await ctx.as((tx) => tx`update jobs.applications set tailor = ${JSON.stringify({ status: 'failed', error: 'Couldn’t start. Try again.' })}::jsonb where id = ${params.id}`);
        return json(502, { error: 'Hive couldn’t start that. Try again.' });
      }
      return json(200, { started: true });
    }
    if (path.includes('/listings/')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      if (!ID.test(params.id || '')) return json(404, { error: 'No such role.' });
      const body = await req.json().catch(() => ({}));
      const out = await choose(person, ctx, params.id, body.decision, { kickPkt, learn: () => rescoreSoon(ctx, person.uid) });
      return out ? json(200, { ok: true, application: out.application || null }) : json(404, { error: 'No such role.' });
    }
    if (path.endsWith('/applications')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      const b = await req.json().catch(() => ({}));
      const made = await createApplication(ctx, { company: b.company, title: b.title, url: b.url, status: ['preparing', 'applied', 'received', 'screening', 'interview', 'offer'].includes(b.status) ? b.status : 'preparing' });
      return json(200, made);
    }
    if (path.includes('/applications/')) {
      if (!ID.test(params.id || '')) return json(404, { error: 'No such application.' });
      if (req.method === 'PATCH') {
        const row = await patchApplication(ctx, params.id, await req.json().catch(() => ({})));
        return row ? json(200, { ok: true }) : json(404, { error: 'No such application.' });
      }
      if (req.method === 'DELETE') {
        const rows = await ctx.as((tx) => tx`delete from jobs.applications where id = ${params.id} returning id`);
        return rows.length ? json(200, { ok: true }) : json(404, { error: 'No such application.' });
      }
      return json(405, { error: 'Not allowed' });
    }
    if (path.endsWith('/vault-import')) {
      if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
      return json(200, await importLogins(ctx, await req.json().catch(() => ({}))));
    }
    if (path.endsWith('/vault') || path.includes('/vault/')) {
      if (req.method === 'POST' && path.endsWith('/vault')) return json(200, { entry: await saveVault(ctx, await req.json().catch(() => ({}))) });
      if (req.method === 'DELETE' && ID.test(params.id || '')) {
        const rows = await ctx.as((tx) => tx`delete from jobs.vault where id = ${params.id} returning id`);
        return rows.length ? json(200, { ok: true }) : json(404, { error: 'No such login.' });
      }
      return json(405, { error: 'Not allowed' });
    }
    if (req.method !== 'GET') return json(405, { error: 'Not allowed' });
    return json(200, await overview(ctx));
  } catch (e) {
    if (e instanceof JobError) return json(e.status, { error: e.message });
    if (e.constructor?.name === 'Unconfigured') return json(503, { error: e.message });
    console.error('[jobs]', e.message);
    return json(502, { error: 'Hive couldn’t do that just now. Try again.' });
  }
}

export default (req, context) => corsFor((r) => handle(r, context?.params || {}))(req);
