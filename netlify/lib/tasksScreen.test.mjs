import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, screenBody } from '../functions/tasks.mjs';
import { loadBoard } from './hiveTasks.mjs';

test('a screen’s new task is the household’s and never names a Google account or "mine"', () => {
  assert.deepEqual(screenBody({ title: 'Hay', accountId: 'a', owner: 'me', shared: true }, true), { title: 'Hay', owner: 'household' });
  assert.deepEqual(screenBody({ items: [{ title: 'A', accountId: 'a' }, { title: 'B', owner: 'u1' }], accountId: 'a' }, true), { items: [{ title: 'A', owner: 'household' }, { title: 'B', owner: 'u1' }] });
  assert.deepEqual(screenBody({ id: 't', owner: 'me', done: true }, true), { id: 't', owner: 'household', done: true });
  assert.deepEqual(screenBody({ name: 'Garden', shared: false }, true), { name: 'Garden', shared: true });
  const person = { title: 'x', accountId: 'a' };
  assert.equal(screenBody(person, false), person);
});

test('a household screen can load the board without syncing', async () => {
  const seen = [];
  const ctx = { person: { uid: 'screen-1', screen: 'h1', name: 'Kitchen screen' }, as: async (fn) => { seen.push('db'); return fn(async () => []); } };
  const req = new Request('https://x/api/tasks?board=1&sync=1', { headers: { authorization: 'Bearer t' } });
  const res = await handle(req, {
    verify: async () => ({ uid: 'screen-1', screen: 'h1', name: 'Kitchen screen' }),
    context: () => ctx, members: async () => [], hid: async () => 'h1',
  });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.deepEqual(body.tasks, []);
  assert.equal(body.me.householdId, "h1");
});

test('a screen sees each housemate’s own tasks, with nothing about their Google accounts', async () => {
  const row = { id: 't1', title: 'Fix gate', household_id: null, account_id: 'acc-1', google_id: 'g1', account: 'eli@gmail.com', color: '#fff', pending: true, due: null };
  const asked = [];
  const screenCtx = { person: { uid: 'screen-1', screen: 'h1' }, as: async (fn) => fn(async () => []) };
  const memberCtx = (p) => { asked.push(p.uid); return { person: p, as: async (fn) => fn(async () => [row]) }; };
  const out = await loadBoard(screenCtx, { screen: true }, { members: async () => [{ id: 'u1', name: 'Eli', email: 'e@x' }], contextOf: memberCtx, hid: async () => 'h1' });
  assert.deepEqual(asked, ['u1']);
  const t = out.tasks.find((x) => x.id === 't1');
  assert.equal(t.owner, 'Eli');
  assert.deepEqual([t.account, t.account_id, t.google_id, t.color], [null, null, undefined, null]);
  assert.equal(out.me.screen, true);
});
