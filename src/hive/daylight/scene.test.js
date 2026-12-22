import test from 'node:test';
import assert from 'node:assert/strict';
import { createScene } from './scene.js';

/* A canvas context that accepts every call, so drawing runs end to end without a browser. */
function stubCtx() {
  const calls = { arc: 0, fillText: [] };
  const grad = { addColorStop() {} };
  const target = { createLinearGradient: () => grad, createRadialGradient: () => grad, createConicGradient: () => grad, createPattern: () => ({}), measureText: (t) => ({ width: String(t).length * 6 }), getImageData: () => ({ data: [] }), createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), arc: () => { calls.arc += 1; }, fillText: (t) => calls.fillText.push(t) };
  return { ctx: new Proxy(target, { get: (t, k) => (k in t ? t[k] : () => {}), set: () => true }), calls };
}
function canvasStub() { const { ctx, calls } = stubCtx(); return { el: { getContext: () => ctx, width: 0, height: 0 }, calls }; }

test('draws a clear midday, a rainy night and a day with no weather', () => {
  const { el, calls } = canvasStub();
  globalThis.document = { createElement: () => canvasStub().el, activeElement: null };
  const sc = createScene(el);
  const place = { key: 'grapevine-tx', lat: 32.93, lon: -97.08, std: -360, tz: 'America/Chicago' };
  sc.layout({ width: 390, height: 700, ratio: 2, cx: 195, cy: 330, R: 170, horizonY: 520 });
  const evs = [{ id: 'a', s: 540, e: 600, lane: 0, sub: 0, cnt: 1, color: '#4a8fc7', title: 'Standup' }, { id: 'b', s: 570, e: 660, lane: 0, sub: 1, cnt: 2, color: '#4a8fc7', title: 'Review' }];
  const clear = Array.from({ length: 24 }, () => [60, 0, null, 0]), rain = Array.from({ length: 24 }, () => [48, 4, 'R', 2]);
  sc.set({ dayKey: '2026-12-22', place, events: undefined, evs, lanes: ['x'], hourly: clear, t: 720, tS: 720, isToday: true, nowMin: 700 });
  assert.ok(calls.arc > 50);
  sc.set({ hourly: rain, t: 1380, tS: 1380, selEv: 'a' });
  sc.set({ hourly: null, t: 360, tS: 360, selEv: null });
  assert.ok(calls.fillText.length > 0);
});

test('hit testing finds the handle, an event arc and the plain ring', () => {
  const { el } = canvasStub();
  globalThis.document = { createElement: () => canvasStub().el, activeElement: null };
  const sc = createScene(el);
  const place = { key: 'grapevine-tx', lat: 32.93, lon: -97.08, std: -360, tz: 'America/Chicago' };
  sc.layout({ width: 400, height: 700, ratio: 1, cx: 200, cy: 300, R: 150, horizonY: 500 });
  sc.set({ dayKey: '2026-12-22', place, evs: [{ id: 'a', s: 0, e: 120, lane: 0, sub: 0, cnt: 1, color: '#4a8fc7', title: 'Night' }], lanes: ['x'], hourly: null, t: 720, tS: 720 });
  const at = (minute, u) => { const a = -Math.PI / 2 + (minute / 1440 - 0.5) * 2 * Math.PI; return [200 + Math.cos(a) * 150 * u, 300 + Math.sin(a) * 150 * u]; };
  assert.equal(sc.hit(...at(720, 0.945)).type, 'handle'); // the needle is at noon, the top
  assert.deepEqual(sc.hit(...at(60, 0.75)), { type: 'event', id: 'a' });
  const ring = sc.hit(...at(300, 0.6));
  assert.equal(ring.type, 'ring');
  assert.ok(Math.abs(ring.minute - 300) <= 2, ring.minute);
  assert.equal(sc.hit(5, 5), null);
});
