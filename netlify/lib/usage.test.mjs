import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanBatch, cleanEvent, routeShape, scrub, UsageError } from './usage.mjs';
import { handle } from '../functions/usage.mjs';

const NOW = Date.parse('2026-12-02T12:00:00Z');

test('scrub takes out emails, ids, tokens, long numbers and query strings', () => {
  assert.equal(scrub('Email eli@example.com now'), 'Email :email now');
  assert.equal(scrub('/recipes/0b6f1c2e-1a2b-4c3d-8e9f-0123456789ab'), '/recipes/:id');
  assert.equal(scrub('/trips/aB3dE5gH7jK9mN1pQ'), '/trips/:id');
  assert.equal(scrub('Order 123456'), 'Order #');
  assert.equal(scrub('Waller 52'), 'Waller 52');
  assert.equal(scrub('/search?q=chicken soup'), '/search');
  assert.equal(scrub('x'.repeat(200)).length, 80);
  assert.equal(scrub('   '), null);
  assert.equal(scrub(42), null);
});

test('routeShape keeps only the shape of a route', () => {
  assert.equal(routeShape('/Entries/My trip to Paris'), '/entries/:id');
  assert.equal(routeShape('/drinks/today'), '/drinks/today');
});

test('cleanEvent keeps known kinds and drops values', () => {
  assert.equal(cleanEvent({ kind: 'keystroke' }, { app: 'kitchenhub', now: NOW }), null);
  const e = cleanEvent({ kind: 'field', screen: 'Recipe form', target: 'servings', detail: 'edited', value: 'secret', ms: 1500.4, at: NOW - 1000 }, { app: 'kitchenhub', now: NOW });
  assert.equal(e.target, 'servings');
  assert.equal(e.detail, 'edited');
  assert.equal(e.ms, 1500);
  assert.equal('value' in e, false);
  assert.equal(e.at, new Date(NOW - 1000).toISOString());
});

test('cleanEvent clamps positions and distrusts odd times', () => {
  const e = cleanEvent({ kind: 'tap', x: 140, y: -3, at: NOW - 3 * 86400000 }, { app: 'kitchenhub', now: NOW });
  assert.equal(e.x, 100);
  assert.equal(e.y, 0);
  assert.equal(e.at, new Date(NOW).toISOString());
  assert.equal(cleanEvent({ kind: 'tap', detail: 'Not A Word!' }, { app: 'x', now: NOW }).detail, null);
});

test('personal apps keep only data-track names and route shapes', () => {
  const free = cleanEvent({ kind: 'tap', target: 'Dear diary, today I', screen: '/entry/Today was hard' }, { app: 'journal', now: NOW });
  assert.equal(free.target, null);
  assert.equal(free.screen, '/entry/:id');
  const named = cleanEvent({ kind: 'tap', target: 'save-entry' }, { app: 'alcohol', now: NOW });
  assert.equal(named.target, 'save-entry');
});

test('cleanBatch checks the envelope and caps the size', () => {
  assert.throws(() => cleanBatch({ app: 'Kitchen Hub', session: 's', events: [] }, {}), UsageError);
  assert.throws(() => cleanBatch({ app: 'kitchenhub', session: 'bad session!', events: [] }, {}), UsageError);
  assert.throws(() => cleanBatch({ app: 'kitchenhub', session: 's1', events: 'x' }, {}), UsageError);
  const rows = cleanBatch({ app: 'kitchenhub', session: 's1', device: 'phone', in_hive: true, events: Array(500).fill({ kind: 'tap' }) }, { user_id: 'u', household_id: 'h' }, NOW);
  assert.equal(rows.length, 200);
  assert.deepEqual([rows[0].user_id, rows[0].household_id, rows[0].app, rows[0].device, rows[0].in_hive], ['u', 'h', 'kitchenhub', 'phone', true]);
  assert.equal(cleanBatch({ app: 'kitchenhub', session: 's1', device: 'fridge', events: [] }, {}).length, 0);
});

/* ---------------------------------------------------------- endpoint -- */

const req = (path, init = {}) => new Request(`https://hive.test${path}`, init);
const me = { uid: '11111111-1111-1111-1111-111111111111', email: 'a@b.c', email_verified: true };
const signedIn = (user = me) => async () => ({ user });

test('recording needs a Hive sign-in', async () => {
  const r = await handle(req('/api/usage', { method: 'POST', body: '{}' }), { session: async () => ({ user: null }) });
  assert.equal(r.status, 401);
});

test('recording stores cleaned rows as the signed-in person', async () => {
  let stored;
  const r = await handle(req('/api/usage', { method: 'POST', body: JSON.stringify({ app: 'kitchenhub', session: 's1', events: [{ kind: 'tap', target: 'add' }] }) }), {
    session: signedIn(), home: async () => 'h1', store: async (rows) => { stored = rows; return rows.length; },
  });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { kept: 1 });
  assert.equal(stored[0].user_id, me.uid);
  assert.equal(stored[0].household_id, 'h1');
});

test('a household screen records as the household, with nobody named', async () => {
  let stored;
  await handle(req('/api/usage', { method: 'POST', body: JSON.stringify({ app: 'board', session: 's1', events: [{ kind: 'tap' }] }) }), {
    session: signedIn({ uid: 'scr', screen: 'h9' }), store: async (rows) => { stored = rows; return rows.length; },
  });
  assert.equal(stored[0].user_id, null);
  assert.equal(stored[0].household_id, 'h9');
  assert.equal(stored[0].device, 'screen');
});

test('a bad batch is a 400 and an oversized one a 413', async () => {
  const deps = { session: signedIn(), home: async () => 'h1', store: async () => 0 };
  assert.equal((await handle(req('/api/usage', { method: 'POST', body: 'nope' }), deps)).status, 400);
  assert.equal((await handle(req('/api/usage', { method: 'POST', body: JSON.stringify({ app: 'x', session: 's', events: 1 }) }), deps)).status, 400);
  assert.equal((await handle(req('/api/usage', { method: 'POST', body: 'x'.repeat(70000) }), deps)).status, 413);
});

test('apps on the shared domain get CORS; others do not', async () => {
  const ok = await handle(req('/api/usage', { method: 'OPTIONS', headers: { origin: 'https://kitchen.flyingdoublemranch.com' } }), {});
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://kitchen.flyingdoublemranch.com');
  const no = await handle(req('/api/usage', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }), {});
  assert.equal(no.headers.get('access-control-allow-origin'), null);
});

test('turning it off and forgetting', async () => {
  const calls = [];
  const deps = { session: signedIn(), set: async (u, on) => { calls.push(['set', u, on]); return on; }, wipe: async (u) => { calls.push(['wipe', u]); return 7; }, on: async () => true };
  assert.deepEqual(await (await handle(req('/api/usage/me'), deps)).json(), { on: true });
  assert.deepEqual(await (await handle(req('/api/usage/me', { method: 'POST', body: JSON.stringify({ on: false }) }), deps)).json(), { on: false });
  assert.equal((await handle(req('/api/usage/me', { method: 'POST', body: JSON.stringify({ on: 'no' }) }), deps)).status, 400);
  assert.deepEqual(await (await handle(req('/api/usage/me', { method: 'DELETE' }), deps)).json(), { deleted: 7 });
  assert.deepEqual(calls, [['set', me.uid, false], ['wipe', me.uid]]);
});

test('insights: an owner may look at anyone in the household; others only at themselves', async () => {
  let asked;
  const people = [{ id: me.uid, name: 'Eli' }, { id: 'p2', name: 'Sam' }];
  const base = { session: signedIn(), home: async () => 'h1', members: async () => people, report: async (q) => { asked = q; return { totals: {} }; } };

  let r = await handle(req('/api/usage/insights?person=p2&app=kitchenhub&days=7'), { ...base, role: async () => 'owner' });
  let body = await r.json();
  assert.equal(body.owner, true);
  assert.deepEqual(asked, { hid: 'h1', uid: 'p2', app: 'kitchenhub', days: '7' });
  assert.equal(body.people.length, 2);

  await handle(req('/api/usage/insights?person=stranger'), { ...base, role: async () => 'owner' });
  assert.equal(asked.uid, null);

  r = await handle(req('/api/usage/insights?person=p2'), { ...base, role: async () => 'member' });
  body = await r.json();
  assert.equal(body.owner, false);
  assert.equal(asked.uid, me.uid);
  assert.deepEqual(body.people, []);
});

test('a household screen has no settings or insights', async () => {
  const r = await handle(req('/api/usage/me'), { session: signedIn({ uid: 's', screen: 'h' }) });
  assert.equal(r.status, 403);
});

test('Hive’s own batch files a built-in app’s events under that app, and cleans a personal one as personal', () => {
  const rows = cleanBatch({ app: 'hive', session: 's1', events: [
    { kind: 'tap', screen: 'app/calendar', target: 'Groceries for Saturday' },
    { kind: 'tap', screen: 'app/finances', target: 'Netflix 15.99' },
    { kind: 'tap', screen: 'app/kitchenhub', target: 'Open' },
    { kind: 'screen', screen: 'home' },
  ] }, { user_id: 'u', household_id: 'h' }, NOW);
  assert.deepEqual(rows.map((r) => r.app), ['calendar', 'finances', 'hive', 'hive']);
  assert.equal(rows[0].target, null); // a note's words never survive
  assert.equal(rows[1].target, null);
  assert.equal(rows[2].target, 'Open');
});

test('click map: needs an app, keeps the viewer rules, passes screen and device on', async () => {
  let asked;
  const base = { session: signedIn(), home: async () => 'h1', members: async () => [{ id: me.uid, name: 'Eli' }, { id: 'p2', name: 'Sam' }],
    taps: async (q) => { asked = q; return { taps: 3 }; } };
  assert.equal((await handle(req('/api/usage/clickmap'), { ...base, role: async () => 'owner' })).status, 400);
  let r = await handle(req('/api/usage/clickmap?app=calendar&screen=app%2Fcalendar&device=phone&days=7&person=p2'), { ...base, role: async () => 'owner' });
  assert.deepEqual(await r.json(), { data: { taps: 3 } });
  assert.deepEqual(asked, { hid: 'h1', uid: 'p2', app: 'calendar', screen: 'app/calendar', device: 'phone', days: '7' });
  await handle(req('/api/usage/clickmap?app=calendar&person=p2'), { ...base, role: async () => 'member' });
  assert.equal(asked.uid, me.uid);
});

test('Claude’s read: gets the same counts Insights shows, for the viewer only', async () => {
  let asked, got;
  const deps = { session: signedIn(), home: async () => 'h1', role: async () => 'member', members: async () => [],
    report: async (q) => { asked = q; return { friction: [] }; },
    read: async (d, o) => { got = { d, o }; return { reads: [{ title: 'x' }] }; } };
  const r = await handle(req('/api/usage/read', { method: 'POST', body: JSON.stringify({ app: 'land', days: 400, person: 'p2', question: 'Why?' }) }), deps);
  assert.deepEqual(await r.json(), { reads: [{ title: 'x' }] });
  assert.deepEqual(asked, { hid: 'h1', uid: me.uid, app: 'land', days: 90 });
  assert.equal(got.o.question, 'Why?');
});
