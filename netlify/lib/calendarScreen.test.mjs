import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../functions/calendar.mjs';

const screen = { uid: 's1', name: 'Kitchen screen', screen: 'h1' };
const call = (method, path) => handle(new Request(`https://hive.test${path}`, { method, headers: { authorization: 'Bearer t' }, body: method === 'GET' ? undefined : '{}' }), {
  verify: async () => screen,
  context: (p) => ({ person: p, as: async () => [] }),
  members: async () => [],
});

test('a screen can read the household calendar', async () => {
  const res = await call('GET', '/api/calendar?from=2026-12-01&to=2026-12-08');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.screen, true);
  assert.deepEqual(body.events, []);
});

test('a screen cannot add, change, delete or list accounts to write to', async () => {
  for (const [m, p] of [['POST', '/api/calendar/events'], ['PATCH', '/api/calendar/events'], ['DELETE', '/api/calendar/events'], ['POST', '/api/calendar/sync'], ['GET', '/api/calendar/calendars']]) {
    assert.equal((await call(m, p)).status, 403, `${m} ${p}`);
  }
});
