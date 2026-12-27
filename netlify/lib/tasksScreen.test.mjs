import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, screenBody } from '../functions/tasks.mjs';

test('a screen’s new task is the household’s and never names a Google account or "mine"', () => {
  assert.deepEqual(screenBody({ title: 'Hay', accountId: 'a', owner: 'me', shared: true }, true), { title: 'Hay', owner: 'household' });
  assert.deepEqual(screenBody({ items: [{ title: 'A', accountId: 'a' }, { title: 'B', owner: 'u1' }], accountId: 'a' }, true), { items: [{ title: 'A', owner: 'household' }, { title: 'B', owner: 'u1' }] });
  assert.deepEqual(screenBody({ id: 't', owner: 'me', done: true }, true), { id: 't', owner: 'household', done: true });
  assert.deepEqual(screenBody({ name: 'Garden', shared: false }, true), { name: 'Garden', shared: true });
  const person = { title: 'x', accountId: 'a' };
  assert.equal(screenBody(person, false), person);
});

test('a household screen can load the board: household tasks only, no sync, no personal tasks', async () => {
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
