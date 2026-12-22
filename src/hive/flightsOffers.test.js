import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airportFor, airportSuggest } from './flightsAirports.js';
import { offersByChance, priceStats, searchStatus, watchSearchable } from './flightsModel.js';

test('a price has a usual only from three stored checks; under that the screen says so', () => {
  assert.equal(priceStats([{ at: 'a', low: 100 }, { at: 'b', low: 120 }], 110), null);
  assert.equal(priceStats(null, 110), null);
});

test('a price is judged against the stored checks: lowest, good, usual or high', () => {
  const h = [100, 110, 120, 130, 140, 150, 160, 170].map((low, i) => ({ at: `2026-12-0${i + 1}`, low }));
  assert.equal(priceStats(h, 99).verdict, 'lowest');
  assert.equal(priceStats(h, 115).verdict, 'good');
  assert.equal(priceStats(h, 135).verdict, 'usual');
  assert.equal(priceStats(h, 168).verdict, 'high');
  const s = priceStats(h, 135);
  assert.equal(s.low, 100); assert.equal(s.high, 170); assert.equal(s.count, 8);
  assert.deepEqual(s.usual, [118, 153]);
});

const row = (dedupe, batch, seen, price, extra = {}) => ({ dedupe, batch, seen_at: seen, price, airline: 'American', number: 'AA 1', origin: 'DFW', dest: 'DEN', depart_at: '2026-12-25T12:00', arrive_at: '2026-12-25T14:00', stops: 0, ...extra });

test('offers come from the latest search run, cheapest first, and history is one low per run', () => {
  const rows = [
    row('fare:x', 'b1', '2026-12-20T10:00:00.000Z', 150),
    row('fare:x', 'b1', '2026-12-20T10:00:00.000Z', 120, { number: 'WN 9', stops: 1 }),
    row('fare:x', 'b2', '2026-12-21T10:00:00.000Z', 130),
    row('fare:x', 'b2', '2026-12-21T10:00:00.000Z', 118, { number: 'F9 3790' }),
    row('event:y', 'b2', '2026-12-21T10:00:00.000Z', 300),
  ];
  const got = offersByChance(rows);
  assert.deepEqual(got.get('fare:x').offers.map((o) => o.price), [118, 130]);
  assert.equal(got.get('fare:x').offers[0].number, 'F9 3790');
  assert.deepEqual(got.get('fare:x').history.map((h) => h.low), [120, 118]);
  assert.equal(got.get('event:y').history.length, 1);
  assert.equal(got.get('nope'), undefined);
});

test('search is refused with a reason: no key, the cap used, a look running', () => {
  assert.deepEqual(searchStatus({ live: true, used: 3, cap: 240 }), { ok: true, reason: '' });
  assert.equal(searchStatus({ live: false, used: 0, cap: 240 }).ok, false);
  assert.match(searchStatus({ live: false, used: 0, cap: 240 }).reason, /SerpApi key/);
  const capped = searchStatus({ live: true, used: 240, cap: 240 });
  assert.equal(capped.ok, false);
  assert.match(capped.reason, /240 searches/);
  assert.equal(searchStatus({ live: true, used: 0, cap: 240 }, { running: true }).ok, false);
});

test('a watch can be searched only with a home airport and a destination', () => {
  assert.equal(watchSearchable({ from_airports: ['DFW'], to_airports: ['DEN'] }).ok, true);
  assert.match(watchSearchable({ from_airports: ['DFW'], to_airports: [] }).reason, /destination/);
  assert.match(watchSearchable({ from_airports: [], to_airports: ['DEN'] }).reason, /fly from/);
});

test('airport suggestions match codes first, then city words, accents ignored', () => {
  assert.equal(airportSuggest('den')[0].code, 'DEN');
  assert.ok(airportSuggest('lond').some((a) => a.code === 'LHR'));
  assert.ok(airportSuggest('zurich').some((a) => a.code === 'ZRH'));
  assert.deepEqual(airportSuggest('   '), []);
  assert.equal(airportFor('dfw').city, 'Dallas Fort Worth');
  assert.equal(airportFor('ZZZ'), null);
});
