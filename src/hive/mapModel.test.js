import test from 'node:test';
import assert from 'node:assert/strict';
import { REGIONS, islandLine, islandSize, mapRegions, nudge, pinchScale } from './mapModel.js';

const known = (id) => id !== 'gone';

test('regions keep only placed apps, Settings always, the rest go in Apps', () => {
  const placed = new Set(['board', 'calendar', 'brain', 'kitchenhub', 'wander', 'gone']);
  const r = mapRegions(placed, known, ['kitchenhub', 'board', 'wander', 'gone', 'settings']);
  assert.deepEqual(r.map((x) => x.key), ['household', 'claude', 'apps']);
  assert.deepEqual(r[0].apps, ['board', 'calendar']);
  assert.deepEqual(r[1].apps, ['brain', 'settings']);
  assert.deepEqual(r[2].apps, ['kitchenhub', 'wander']);
});

test('every native region app appears once', () => {
  const all = REGIONS.flatMap((r) => r.apps);
  assert.equal(new Set(all).size, all.length);
  assert.ok(!all.includes('kitchenhub'));
});

test('island lines say something real or nothing', () => {
  assert.equal(islandLine('board', { dinner: 'Tacos', choresLeft: 3 }), 'Tacos');
  assert.equal(islandLine('board', { choresLeft: 1 }), '1 chore left');
  assert.equal(islandLine('calendar', { nextEvent: { mins: 40, at: '2:30 PM' } }), '2:30 PM');
  assert.equal(islandLine('hivetasks', { overdue: 2 }), '2 overdue');
  assert.equal(islandLine('brain', {}, { brain: 2 }), '2 need you');
  assert.equal(islandLine('notes', {}, {}), null);
  assert.equal(islandLine('folks', { folksSoon: '2 soon' }), '2 soon');
  assert.equal(islandLine('folks', {}), null);
  assert.equal(islandLine('wander'), null);
});

test('busy islands are bigger, Settings is small', () => {
  assert.equal(islandSize('settings', null, 0), 0);
  assert.equal(islandSize('calendar', '2:30', 0), 2);
  assert.equal(islandSize('notes', null, 0), 1);
  assert.equal(islandSize('kitchenhub', '4 to buy', 4), 2);
});

test('nudges are stable and small', () => {
  assert.deepEqual(nudge('calendar'), nudge('calendar'));
  for (const id of ['a', 'board', 'kitchenhub', 'zz']) {
    const n = nudge(id);
    assert.ok(Math.abs(n.x) <= 6 && Math.abs(n.y) <= 8);
  }
});

test('pinch scale follows the fingers within limits', () => {
  assert.equal(pinchScale(1, 100, 150), 1.5);
  assert.equal(pinchScale(1, 100, 50), 1);
  assert.equal(pinchScale(2, 100, 300), 3);
  assert.equal(pinchScale(1.2, 0, 100), 1.2);
});
