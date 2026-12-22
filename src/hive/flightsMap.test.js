import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AIRPORTS } from './flightsAirports.js';
import { arcSegments, declutter, equalEarth, fitView, geoRings, greatCircle, isNight, nearest, panBy, splitAntimeridian, sunState, terminator, WORLD, worldToScreen, worldView, zoomAt, zoomLimits } from './flightsMap.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('Equal Earth puts the equator and meridian at the origin and the pole at the top edge', () => {
  const o = equalEarth(0, 0);
  near(o.x, 0); near(o.y, 0);
  near(equalEarth(90, 0).y, WORLD.hy);
  near(equalEarth(0, 180).x, WORLD.hx);
  assert.ok(equalEarth(0, 90).x > 0 && equalEarth(0, -90).x < 0);
});

test('equal area: a band of latitude keeps its share of the map height', () => {
  // The area between the equator and 30N is half of the area between the equator and 60N, on a sphere: sin(30) vs sin(60).
  const h30 = equalEarth(30, 0).y; const h60 = equalEarth(60, 0).y;
  assert.ok(h30 / h60 < 0.6 && h30 / h60 > 0.4);
});

test('an arc from Dallas to Tokyo crosses the antimeridian and is cut there', () => {
  const dfw = AIRPORTS.find((a) => a[0] === 'DFW'); const nrt = AIRPORTS.find((a) => a[0] === 'NRT');
  const gc = greatCircle({ lat: dfw[2], lon: dfw[3] }, { lat: nrt[2], lon: nrt[3] }, 64);
  assert.equal(gc.length, 65);
  const segs = splitAntimeridian(gc);
  assert.ok(segs.length >= 2, 'a Pacific arc is cut into pieces');
  for (const seg of segs) for (let i = 1; i < seg.length; i++) assert.ok(Math.abs(seg[i][1] - seg[i - 1][1]) <= 180);
  const world = arcSegments({ lat: dfw[2], lon: dfw[3] }, { lat: nrt[2], lon: nrt[3] }, 64);
  assert.equal(world.length, segs.length);
});

test('a short arc stays in one piece and keeps its endpoints', () => {
  const a = { lat: 32.9, lon: -97.04 }; const b = { lat: 30.19, lon: -97.67 };
  const segs = splitAntimeridian(greatCircle(a, b, 20));
  assert.equal(segs.length, 1);
  near(segs[0][0][0], 32.9, 1e-6); near(segs[0][20][1], -97.67, 1e-6);
});

test('the sun is over the equator at the June solstice at noon at Greenwich (its declination is near 23 degrees)', () => {
  const s = sunState(Date.UTC(2026, 5, 21, 12, 0));
  assert.ok(s.decl * 180 / Math.PI > 22 && s.decl * 180 / Math.PI < 24);
  assert.ok(Math.abs(((s.lon + 180) % 360 + 360) % 360 - 180) < 5, 'the sun is over the Greenwich meridian');
  assert.equal(isNight(0, 0, s), false);
  assert.equal(isNight(0, 180, s), true);
});

test('the terminator runs the whole width of the world and the night is on the far side', () => {
  const s = sunState(Date.UTC(2026, 11, 22, 6, 40));
  const t = terminator(s);
  assert.equal(t.line.length, 181);
  assert.ok(t.night.length > t.line.length);
  assert.ok(t.line[0].x < 0 && t.line[180].x > 0);
});

test('geoRings draws land three times, shifted a world, and reads real coastline', () => {
  const r = geoRings();
  assert.ok(r.land.length > 100);
  assert.ok(r.borders.length > 100);
  const xs = r.land.flat().map((p) => p.x);
  assert.ok(Math.max(...xs) > WORLD.hx, 'copies reach past the map edge so the world reads across the seam');
  assert.ok(r.land.every((ring) => ring.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))));
});

test('the view fits points, pans and zooms around a fixed point', () => {
  const v = fitView([{ x: -1, y: -0.5 }, { x: 1, y: 0.5 }], 400, 200, 20);
  const a = worldToScreen(v, { x: -1, y: -0.5 }); const b = worldToScreen(v, { x: 1, y: 0.5 });
  assert.ok(a.x >= 19 && b.x <= 381 && a.y <= 181 && b.y >= 19);
  const w = worldView(400, 200);
  const lim = zoomLimits(400, 200);
  const z = zoomAt(w, { x: 100, y: 50 }, 2, lim);
  const before = worldToScreen(w, { x: 0, y: 0 }); const after = worldToScreen(z, { x: 0, y: 0 });
  assert.ok(Math.abs(before.x - after.x) > 1, 'zoom moves the world');
  const p = panBy(w, 10, 0);
  assert.ok(p.cx < w.cx, 'dragging right moves the view west');
  const clamped = zoomAt(w, { x: 0, y: 0 }, 1e6, lim);
  assert.equal(clamped.k, lim.max);
});

test('declutter keeps the highest priority label and drops the ones that overlap it', () => {
  const kept = declutter([
    { x: 0, y: 0, w: 40, h: 14, prio: 1 },
    { x: 10, y: 4, w: 40, h: 14, prio: 5 },
    { x: 200, y: 0, w: 40, h: 14, prio: 0 },
  ]);
  assert.deepEqual(kept.sort(), [1, 2]);
});

test('nearest finds the closest item within the range', () => {
  const r = nearest([{ x: 0, y: 0, id: 'a' }, { x: 30, y: 0, id: 'b' }], { x: 25, y: 2 });
  assert.equal(r.item.id, 'b');
  assert.equal(nearest([], { x: 0, y: 0 }).item, null);
});
