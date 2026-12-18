import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ghostSrc, isGhost, heatColor, ignoreKey, ticketApp, ticketFor } from './insightsModel.js';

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
