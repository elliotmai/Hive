import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanFilters, clock, hoursOf, left, packBelt, passes, beltPos } from './auctionsModel.js';

const now = Date.parse('2026-12-22T21:00:00Z');
const lot = (o) => ({ id: 'a', site: 'nellis', cond: 'New', place: 'Katy, TX', price: 20, specs: [], closes_at: '2026-12-22T23:00:00Z', ...o });

test('filters are cleaned and unknown keys dropped', () => {
  assert.deepEqual(cleanFilters({ nellis: { cond: ['New', 'Bogus'], within: 24, loc: ' TX ', price: '$150', evil: 1 }, nope: { cond: ['New'] } }), { nellis: { cond: ['New'], within: 24, loc: 'TX', price: 150 } });
  assert.deepEqual(cleanFilters({ nellis: { within: 5 } }), {});
});
test('a lot passes only its own site filters', () => {
  const f = { nellis: { cond: ['Used'] }, bigiron: { price: 10 } };
  assert.equal(passes(lot({ cond: 'New' }), f, now), false);
  assert.equal(passes(lot({ cond: 'Used' }), f, now), true);
  assert.equal(passes(lot({ site: 'bigiron', price: 5 }), f, now), true);
  assert.equal(passes(lot({ site: 'bigiron', price: 50 }), f, now), false);
});
test('closes within, location and hours', () => {
  assert.equal(passes(lot(), { nellis: { within: 3 } }, now), true);
  assert.equal(passes(lot(), { nellis: { within: 1 } }, now), false);
  assert.equal(passes(lot({ closes_at: null }), { nellis: { within: 24 } }, now), false);
  assert.equal(passes(lot(), { nellis: { loc: 'az' } }, now), false);
  assert.equal(passes(lot({ site: 'bigiron', specs: ['4WD', '1,240 hours'] }), { bigiron: { hours: 1000 } }, now), false);
  assert.equal(passes(lot({ site: 'bigiron', specs: ['4WD'] }), { bigiron: { hours: 1000 } }, now), true);
});
test('hours, clock and left read plainly', () => {
  assert.equal(hoursOf(['75 hp', '1,240 hours']), 1240);
  assert.equal(hoursOf(['Black']), 0);
  assert.equal(clock(1.7992), '1:47:57');
  assert.equal(left(0.6), '36m');
  assert.equal(left(20.999), '21h 00m');
  assert.equal(left(50), '2d 2h');
  assert.equal(left(-1), 'Closed');
});
test('the belt packs boxes in rows without overlap', () => {
  const lots = [0.5, 0.6, 3, 4, 40].map((h, i) => lot({ id: `l${i}`, closes_at: new Date(now + h * 3600000).toISOString() }));
  const { rows, byId } = packBelt(lots, 700, { now });
  assert.ok(rows >= 2);
  const byRow = {};
  for (const l of lots) (byRow[byId[l.id].row] ||= []).push(byId[l.id].x);
  for (const xs of Object.values(byRow)) { xs.sort((a, b) => a - b); for (let i = 1; i < xs.length; i += 1) assert.ok(xs[i] - xs[i - 1] >= 168); }
  assert.ok(beltPos(0) === 0 && beltPos(1000) === 1);
});

test('allowed locations: a lot must be in one of the picked places', () => {
  const now = Date.parse('2026-12-22T21:00:00Z');
  const lot = (place) => ({ site: 'nellis', place, closes_at: '2026-12-23T00:00:00Z', specs: [] });
  assert.deepEqual(cleanFilters({ nellis: { places: ['Katy, TX', ' Katy, TX ', '', 'Houston, TX'] } }), { nellis: { places: ['Katy, TX', 'Houston, TX'] } });
  const f = { nellis: { places: ['Katy, TX', 'Houston, TX'] } };
  assert.equal(passes(lot('Katy, TX'), f, now), true);
  assert.equal(passes(lot('Houston, TX'), f, now), true);
  assert.equal(passes(lot('Austin, TX'), f, now), false);
  assert.equal(passes(lot('Austin, TX'), { nellis: {} }, now), true);
});
