/*
 * The Tasks tool (src/hive/Tasks.jsx; netlify/lib/hiveTasks.mjs):
 *
 *   GET    /api/tasks[?household=1][&sync=1]   → { tasks, accounts, problems }
 *            sync=1 first trades changes with every linked account that has Tasks on
 *   GET    /api/tasks?board=1                  → the above plus household tasks, projects, members, me
 *   GET    /api/tasks?task=<id>                → { events } what happened to one task
 *   GET    /api/tasks?trash=1                  → { trash } deleted tasks that can come back
 *   POST   /api/tasks   { title, notes?, due?, accountId?, shared?, status?, project_id?, owner? } → { id }
 *   PATCH  /api/tasks   { id | ids, ...fields that change, done?, status?, project_id?, owner? } → { ok }
 *   PATCH  /api/tasks   { id, restore: true } → brings a deleted task back
 *   DELETE /api/tasks   { id | ids } → { ok }
 *   POST   /api/tasks/projects   { name, color?, icon?, shared? } → { id };  PATCH { id, name?, color?, icon?, archived? }
 *
 * Signed in with your Hive session. You change your own tasks and any household
 * task; another person's private shared ones are for looking.
 */
import { corsFor } from '../lib/appCors.mjs';
import { contextFor } from '../lib/actions/index.mjs';
import { denFor } from '../lib/finances.mjs';
import { TaskError, changeMany, changeProject, changeTask, createProject, createTask, deleteMany, listTrash, load, loadBoard, readEvents, restoreTask, syncAll } from '../lib/hiveTasks.mjs';
import { householdMembers, householdOf } from '../lib/household.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/tasks', '/api/tasks/projects'] };

const membersOf = async (uid) => {
  const hid = await householdOf(uid);
  return hid ? householdMembers(hid) : [];
};

/** What a screen may send: everything is the household's (no "mine", no Google account, projects always shared). */
export function screenBody(body, screen) {
  if (!screen) return body;
  const fix = (x) => {
    if (!x || typeof x !== 'object') return x;
    const { accountId, shared, ...rest } = x;
    return rest;
  };
  const out = fix(body);
  if (Array.isArray(out.items)) out.items = out.items.map((t) => fix(t));
  if (Array.isArray(body.items) || !('id' in body || 'ids' in body)) {
    // New tasks: the household's unless given to a housemate.
    const own = (t) => (!t.owner || t.owner === 'me' ? { ...t, owner: 'household' } : t);
    if (Array.isArray(out.items)) out.items = out.items.map(own); else if ('title' in out) Object.assign(out, own(out));
    if ('name' in out) out.shared = true;
  } else if (out.owner === 'me') out.owner = 'household';
  return out;
}

export async function handle(req, { verify = verifySupabaseToken, context = contextFor, members = membersOf, hid = householdOf, ...deps } = {}) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token, { allowFace: true }); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  // A household screen (Kitchen screen, a TV) works with the household's tasks only: no personal tasks, no Google accounts of its own.
  const screen = Boolean(person.screen);
  const q = new URL(req.url).searchParams;
  const ctx = context(person);
  const call = { den: denFor(ctx), members, hid, contextOf: context, ...deps };
  const projects = new URL(req.url).pathname.endsWith('/projects');
  try {
    if (req.method === 'GET') {
      if (q.get('task')) return json(200, { events: await readEvents(ctx, q.get('task')) });
      if (q.get('trash') === '1') return json(200, { trash: await listTrash(ctx) });
      const problems = q.get('sync') === '1' && !screen ? await syncAll(ctx, call) : [];
      const opts = { household: q.get('household') === '1', screen };
      const out = q.get('board') === '1' ? await loadBoard(ctx, opts, { members, contextOf: context, hid }) : await load(ctx, opts, { members, contextOf: context });
      return json(200, { ...out, problems });
    }
    const body0 = await req.json().catch(() => ({}));
    const body = screenBody(body0 && typeof body0 === 'object' ? body0 : {}, screen);
    if (projects) {
      const pf = { POST: createProject, PATCH: changeProject }[req.method];
      if (!pf) return json(405, { error: 'Not allowed' });
      return json(200, await pf(ctx, body, call));
    }
    if (req.method === 'PATCH' && body.restore) return json(200, await restoreTask(ctx, body));
    const fn = { POST: createTask, PATCH: Array.isArray(body.ids) ? changeMany : changeTask, DELETE: deleteMany }[req.method];
    if (!fn) return json(405, { error: 'Not allowed' });
    return json(200, await fn(ctx, body, call));
  } catch (e) {
    if (e instanceof TaskError) return json(e.status, { error: e.message });
    if (e.constructor?.name === 'Unconfigured') return json(503, { error: e.message });
    console.error('[tasks]', e.message);
    return json(502, { error: 'Hive couldn’t reach your tasks just now. Try again.' });
  }
}

// context.waitUntil lets the Google sync run after the answer is sent.
export default (req, context) => corsFor((r) => handle(r, context?.waitUntil ? { later: (p) => context.waitUntil(p) } : {}))(req);
