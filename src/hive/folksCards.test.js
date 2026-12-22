import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STRIP, cardTop, offsetAt, orderPeople, pastelOf, rubber } from './folksCards.js';

const people = [{ id: 'a', name: 'Zed' }, { id: 'b', name: 'Amy' }, { id: 'c', name: 'Bo' }, { id: 'd', name: 'Cy' }];
const nextOf = new Map([['a', { days: 3 }], ['b', { days: 40 }], ['c', { days: 3 }]]);

test('soonest first, ties by name, people with no date last', () => {
  assert.deepEqual(orderPeople(people, nextOf, 'soon').map((p) => p.id), ['c', 'a', 'b', 'd']);
});

test('A to Z ignores dates', () => {
  assert.deepEqual(orderPeople(people, nextOf, 'name').map((p) => p.id), ['b', 'c', 'd', 'a']);
});

test('the stack is monotonic and the front card sits at t0', () => {
  const t0 = 100, ch = 260;
  assert.equal(cardTop(0, t0, ch), t0);
  assert.equal(cardTop(1, t0, ch), t0 + ch + 10);
  assert.equal(cardTop(-1, t0, ch), t0 - STRIP);
  let prev = -Infinity;
  for (let d = -4; d <= 4; d += 0.25) { const y = cardTop(d, t0, ch); assert.ok(y > prev); prev = y; }
});

test('offsetAt undoes cardTop, so a card follows the finger', () => {
  for (const d of [-3.4, -1, -0.6, 0, 0.3, 1, 2.5]) assert.ok(Math.abs(offsetAt(cardTop(d, 80, 240), 80, 240) - d) < 1e-9);
});

test('rubber band gives way past either end', () => {
  assert.equal(rubber(2, 5), 2);
  assert.equal(rubber(-2, 5), -0.7);
  assert.ok(Math.abs(rubber(7, 5) - 5.7) < 1e-9);
});

test('a name keeps its avatar color', () => {
  assert.equal(pastelOf('Mom'), pastelOf('Mom'));
});
