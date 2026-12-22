import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ghostSrc, isGhost, heatColor, ignoreKey, ticketApp, ticketFor, heatFor, rulerOf, spotsOf, underLoupe } from './insightsModel.js';

test('ghostSrc opens Hive, its built-in apps in Hive, and others at a plain path', () => {
  assert.equal(ghostSrc('hive', 'home'), '/?ghost=1');
  assert.equal(ghostSrc('hive', 'app/kitchenhub'), '/?ghost=1#kitchenhub');
  assert.equal(ghostSrc('hive', 'app/nope'), '/?ghost=1');
  assert.equal(ghostSrc('calendar', 'app/calendar'), '/?ghost=1#calendar');
  assert.match(ghostSrc('sidequest', '/games'), /^https:\/\/sidequest\.flyingdoublemranch\.com\/games$/);
  assert.equal(ghostSrc('sidequest', '/games/:id'), 'https://sidequest.flyingdoublemranch.com/');
  assert.equal(ghostSrc('sidequest', '//evil.example/x'), 'https://sidequest.flyingdoublemranch.com/');
  assert.equal(ghostSrc('nope', '/'), null);
  assert.equal(ghostSrc('', '/'), null);
});

test('heatColor runs blue to red and never past it', () => {
  assert.equal(heatColor(0)[3], 0);
  assert.deepEqual(heatColor(1), [179, 38, 30, 225]);
  assert.deepEqual(heatColor(4), [179, 38, 30, 225]);
  assert.ok(heatColor(0.9)[0] > heatColor(0.3)[0]);
});

test('ticketApp files built-in apps under Hive and others by name', () => {
  const list = [{ id: 'a', name: 'Hive' }, { id: 'b', name: 'Side Quest' }, { id: 'c', name: 'KitchenHub' }];
  assert.equal(ticketApp('notes', list).id, 'a');
  assert.equal(ticketApp('sidequest', list).id, 'b');
  assert.equal(ticketApp('kitchenhub', list).id, 'c');
  assert.equal(ticketApp('wander', list).id, 'a');
  assert.equal(ticketApp('x', []), null);
});

test('ticketFor writes counts and names only', () => {
  const t = ticketFor({ title: 'Filters look tappable', read: 'Only Apply works.', fix: 'Make the chip a button.', app: 'land', screen: 'app/land', target: 'filter-chip' }, { days: 7 });
  assert.equal(t.title, 'Filters look tappable');
  assert.match(t.details, /Try: Make the chip a button\./);
  assert.match(t.details, /Where: Land, app\/land, “filter-chip”/);
  assert.match(t.details, /last 7 days/);
});

test('ignoreKey is stable and case-blind', () => {
  assert.equal(ignoreKey({ app: 'land', title: 'A' }), ignoreKey({ app: 'land', title: 'a' }));
});

test('isGhost spots Hive shown inside Insights', () => {
  assert.equal(isGhost('?ghost=1'), true);
  assert.equal(isGhost(''), false);
});

test('rulerOf fills every day of the period and heatFor picks one day', () => {
  const today = new Date(2026, 11, 22);
  const byDay = [{ day: '2026-12-21', taps: 5, dead: 1, rage: 0, bins: [{ x: 4, y: 8, n: 5 }] }];
  const r = rulerOf(byDay, 7, today);
  assert.equal(r.length, 7);
  assert.equal(r[0].day, '2026-12-16');
  assert.equal(r[6].day, '2026-12-22');
  assert.equal(r[5].taps, 5);
  assert.equal(r[6].taps, 0);
  const data = { heat: [{ x: 1, y: 2, n: 9 }], byDay };
  assert.deepEqual(heatFor(data, r, null), data.heat);
  assert.deepEqual(heatFor(data, r, 5), byDay[0].bins);
  assert.deepEqual(heatFor(data, r, 6), []);
});

test('underLoupe prefers a dead spot over a target and ignores far away', () => {
  const list = spotsOf([{ target: 'Done', x: 50, y: 60, n: 120 }], [{ kind: 'dead_tap', target: 'Due', x: 53, y: 62, n: 30, people: 2 }, { kind: 'dead_tap', target: null, x: 5, y: 5, n: 3 }]);
  assert.equal(list[0].name, 'Done');
  assert.equal(underLoupe({ x: 52, y: 61 }, list).name, 'Due');
  assert.equal(underLoupe({ x: 44, y: 60 }, list).name, 'Done');
  assert.equal(underLoupe({ x: 90, y: 90 }, list), null);
});
