import test from 'node:test';
import assert from 'node:assert/strict';
import { trailGeom, visibleCount, rowSlots, nearestStop, lightFor, monogram, shortName, fitColor } from './jobTrailModel.js';

test('the four stops climb the trail, bottom to top', () => {
  for (const [W, H] of [[390, 540], [390, 600], [390, 760], [1280, 780]]) {
    const g = trailGeom(W, H);
    for (let i = 1; i < 4; i++) assert.ok(g.stops[i].y < g.stops[i - 1].y);
    g.stops.forEach((s) => { assert.ok(s.y > 0 && s.y < H); });
  }
});

test('token rows stay clear of the stop above on a normal phone', () => {
  const g = trailGeom(390, 620);
  // tokens: 24px above their row center; the stop above has a 17px pill below its point
  const top = g.stops[0].y - g.rowDy - 24;
  assert.ok(g.stops[1].y + 17 <= top);
});

test('five or more applications show three tokens and a +N', () => {
  assert.deepEqual(visibleCount(0), { show: 0, more: 0 });
  assert.deepEqual(visibleCount(4), { show: 4, more: 0 });
  assert.deepEqual(visibleCount(5), { show: 3, more: 2 });
  assert.deepEqual(visibleCount(40), { show: 3, more: 37 });
});

test('a row never leaves the screen and does not overlap', () => {
  const g = trailGeom(390, 700);
  for (let i = 0; i < 4; i++) {
    const r = rowSlots(6, g.stops[i], g);
    const xs = [0, 1, 2, 3].map((k) => r.at(k).x);
    xs.forEach((x) => { assert.ok(x - 24 >= 0 && x + 24 <= 390); });
    for (let k = 1; k < 4; k++) assert.ok(xs[k] - xs[k - 1] >= 48);
  }
});

test('nearestStop finds the stop under a finger, or none', () => {
  const g = trailGeom(390, 700);
  assert.equal(nearestStop(g.stops[2].x, g.stops[2].y + 4, g), 2);
  assert.equal(nearestStop(5, 5, g), -1);
});

test('light follows the hour', () => {
  const at = (h) => lightFor(new Date(2026, 11, 22, h));
  assert.deepEqual([6, 12, 18, 23, 3].map(at), ['dawn', 'day', 'dusk', 'night', 'night']);
});

test('names and colors', () => {
  assert.equal(monogram('Cedar & Pike'), 'CP');
  assert.equal(monogram('Fieldnote'), 'Fi');
  assert.equal(shortName('Stonebridge Analytics'), 'Stonebridge');
  assert.equal(fitColor(null), '#7d8aa0');
  assert.equal(fitColor(90), '#8fc7b5');
});

test('rows clear the stop above on a short phone too', () => {
  const g = trailGeom(390, 540);
  assert.ok(g.stops[1].y + 17 <= g.stops[0].y - g.rowDy - 24);
});
