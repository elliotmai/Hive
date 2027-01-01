/*
 * Changes made on the board, passed through to the app that owns them:
 *
 *   POST /api/chores/:id     { done }     → GalaxyFarm POST /api/board/v1/chores/:id
 *   GET  /api/eggs                         → GalaxyFarm GET  /api/board/v1/eggs (coops, today's count)
 *   POST /api/eggs           { count, flockId? } → GalaxyFarm POST /api/board/v1/eggs
 *   POST /api/shopping       { name, section? } → KitchenHub POST /shopping
 *   POST /api/shopping/:id   { bought }   → KitchenHub POST /shopping/:id
 *   POST /api/todos/learnleaf/:id     { done } → LearnLeaf PATCH /api/tasks/:id
 *   POST /api/todos/hive/:id          { done } → Hive Tasks (netlify/lib/hiveTasks.mjs), as that person
 *   POST /api/todos/google/:list/:id  { done } → Our Den POST /api/board/google/tasks/:list/:id
 *                                    (as the signed-in Hive user, with a pass)
 *
 * Same access as /api/board (the board key, or a signed-in household member); the app tokens never leave this function.
 */
import { bearer, json, urls } from '../lib/shared.mjs';
import { asUser, passHeader } from '../lib/hiveUser.mjs';
import { boardGate, screenPeople } from '../lib/household.mjs';
import { asPerson, isScreen, personFor } from '../lib/screens.mjs';
import { contextFor } from '../lib/actions/index.mjs';
import { TaskError, changeTask } from '../lib/hiveTasks.mjs';

async function forward(url, token, body, { method = 'POST', headers } = {}) {
  const res = await fetch(url, {
    method,
    ...(headers ? { headers: { ...headers, 'content-type': 'application/json' } } : bearer(token, { 'content-type': 'application/json' })),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(8000),
  });
  const text = await res.text();
  return new Response(text || '{}', { status: res.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

export default async (req, context) => {
  const gate = await boardGate(req);
  if (!gate.ok) return gate.response;
  const { user } = gate;
  const path = new URL(req.url).pathname;
  // The egg count on the board: GalaxyFarm's Egg Quick-Entry, in a popup (EggsSheet.jsx).
  if (path === '/api/eggs' && req.method === 'GET') {
    try {
      return await asUser(user, 'galaxyfarm', 'GALAXYFARM_TOKEN', (headers) => forward(`${urls.galaxyfarm()}/api/board/v1/eggs`, null, undefined, { method: 'GET', headers }));
    } catch (e) {
      if (e.unconfigured) return json(401, { error: e.message });
      console.error('eggs failed:', e);
      return json(502, { error: 'The app could not be reached' });
    }
  }
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return json(400, { error: 'Body must be a JSON object' });

  let id = context.params?.id;
  try {
    if (path.startsWith('/api/todos/')) {
      if (typeof body.done !== 'boolean') return json(400, { error: 'done must be true or false' });
      if (path.startsWith('/api/todos/hive/')) {
        let as = user, taskId = id;
        if (isScreen(user)) {
          // A person's task carries whose it is (`<uid>~<id>`). A household task has a plain id:
          // the screen changes it itself (row security lets a member change the household's).
          const hit = personFor(await screenPeople(gate.household), id, 'google');
          if (hit) { as = asPerson(hit.person); taskId = hit.id; }
          else if (id.includes('~')) return json(403, { error: 'That isn’t shown on this screen' });
        }
        if (!as) return json(401, { error: 'Sign in to Hive first' });
        try { await changeTask(contextFor(as), { id: taskId, done: body.done }); } catch (e) {
          if (e instanceof TaskError) return json(e.status, { error: e.message });
          throw e;
        }
        return json(200, { ok: true });
      }
      const app = path.startsWith('/api/todos/learnleaf/') ? 'learnleaf' : 'google';
      let as = user, list = context.params?.list;
      // On a household screen, a to-do is someone's: its id says whose (`<uid>~<id>`).
      if (isScreen(user)) {
        const hit = personFor(await screenPeople(gate.household), app === 'learnleaf' ? id : list, app);
        if (!hit) return json(403, { error: 'That isn’t shown on this screen' });
        as = asPerson(hit.person);
        if (app === 'learnleaf') id = hit.id; else list = hit.id;
      }
      if (app === 'learnleaf') {
        return await asUser(as, 'learnleaf', 'LEARNLEAF_TOKEN', (headers) => forward(`${urls.learnleaf()}/api/tasks/${encodeURIComponent(id)}`, null, { taskStatus: body.done ? 'Completed' : 'Not Started' }, { method: 'PATCH', headers }));
      }
      let headers;
      try { headers = passHeader(as, 'ourden'); } catch (e) { return json(401, { error: e.message }); }
      return await forward(`${urls.ourden()}/api/board/google/tasks/${encodeURIComponent(list)}/${encodeURIComponent(id)}`, null, { done: body.done }, { headers });
    }
    if (path === '/api/eggs') {
      if (!Number.isInteger(body.count) || body.count < 1) return json(400, { error: 'count must be a whole number, 1 or more' });
      if (body.flockId !== undefined && typeof body.flockId !== 'string') return json(400, { error: 'flockId must be a string' });
      const send = { count: body.count, ...(body.flockId ? { flockId: body.flockId } : {}) };
      return await asUser(user, 'galaxyfarm', 'GALAXYFARM_TOKEN', (headers) => forward(`${urls.galaxyfarm()}/api/board/v1/eggs`, null, send, { headers }));
    }
    if (path.startsWith('/api/chores/')) {
      if (typeof body.done !== 'boolean') return json(400, { error: 'done must be true or false' });
      return await asUser(user, 'galaxyfarm', 'GALAXYFARM_TOKEN', (headers) => forward(`${urls.galaxyfarm()}/api/board/v1/chores/${encodeURIComponent(id)}`, null, { done: body.done }, { headers }));
    }
    if (!id) {
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 200) : '';
      if (!name) return json(400, { error: 'name is required' });
      return await asUser(user, 'kitchenhub', 'KITCHENHUB_TOKEN', (headers) => forward(`${urls.kitchenhub()}/shopping`, null, { name, ...(typeof body.section === 'string' ? { section: body.section } : {}) }, { headers }));
    }
    if (typeof body.bought !== 'boolean') return json(400, { error: 'bought must be true or false' });
    return await asUser(user, 'kitchenhub', 'KITCHENHUB_TOKEN', (headers) => forward(`${urls.kitchenhub()}/shopping/${encodeURIComponent(id)}`, null, { bought: body.bought }, { headers }));
  } catch (e) {
    if (e.unconfigured) return json(401, { error: e.message });
    console.error('act failed:', e);
    return json(502, { error: 'The app could not be reached' });
  }
};

export const config = { path: ['/api/chores/:id', '/api/eggs', '/api/shopping', '/api/shopping/:id', '/api/todos/learnleaf/:id', '/api/todos/hive/:id', '/api/todos/google/:list/:id'] };
