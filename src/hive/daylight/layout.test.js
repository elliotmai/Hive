import test from 'node:test';
import assert from 'node:assert/strict';
import { dialEvents } from './layout.js';

const day = new Date(2026, 11, 22);
const at = (h, m = 0) => new Date(2026, 11, 22, h, m).toISOString();
const ev = (key, accountId, sh, eh, extra = {}) => ({ key, accountId, color: 'sky', title: key, start: at(sh), end: at(eh), ...extra });

test('minutes, lanes by account and sub-lanes for overlaps', () => {
  const out = dialEvents([ev('a', 'x', 13, 14), ev('b', 'x', 13.5 | 0, 15), ev('c', 'y', 9, 10)], day, ['x', 'y']);
  const by = Object.fromEntries(out.map((e) => [e.id, e]));
  assert.equal(by.a.s, 780); assert.equal(by.a.e, 840);
  assert.equal(by.a.lane, 0); assert.equal(by.c.lane, 1);
  assert.deepEqual([by.a.sub, by.b.sub], [0, 1]);
  assert.equal(by.a.cnt, 2); assert.equal(by.c.cnt, 1);
});

test('events that cross midnight are clipped, all-day ones are kept apart, other days are dropped', () => {
  const out = dialEvents([
    { key: 'late', accountId: 'x', color: 'sky', title: 'late', start: at(23), end: new Date(2026, 11, 23, 1).toISOString() },
    { key: 'all', accountId: 'x', color: 'leaf', title: 'all', allDay: true, start: '2026-12-22', end: '2026-12-23' },
    { key: 'next', accountId: 'x', color: 'sky', title: 'next', start: new Date(2026, 11, 23, 9).toISOString(), end: new Date(2026, 11, 23, 10).toISOString() },
  ], day, ['x']);
  assert.deepEqual(out.map((e) => e.id), ['late', 'all']);
  assert.equal(out[0].e, 1440);
  assert.equal(out[1].allDay, true);
});

test('very short events still get a visible arc', () => {
  const [e] = dialEvents([{ key: 's', accountId: 'x', color: 'sky', title: 's', start: at(10), end: at(10) }], day, ['x']);
  assert.equal(e.e - e.s, 15);
});
