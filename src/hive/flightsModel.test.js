import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyVerdicts, conflictKey, airlineCodes, airportCodes, dayTime, fitTrip, flightsLink, names, planLine, proposeTimes, weekendWindows, zoned } from './flightsModel.js';

test('airlines are matched by name or code and unknown ones dropped', () => {
  assert.deepEqual(airlineCodes('American, southwest, DL, Nonexistent Air'), ['AA', 'WN', 'DL']);
  assert.deepEqual(airlineCodes(['aa', 'AA', 'United']), ['AA', 'UA']);
  assert.deepEqual(airlineCodes(''), []);
});

test('airports are three letters, uppercased, deduplicated', () => {
  assert.deepEqual(airportCodes('dfw, DAL dfw, toolong, 12A'), ['DFW', 'DAL']);
  assert.deepEqual(names(' Nate, nate ,Eli '), ['Nate', 'Eli']);
});

test('an event on Saturday and Sunday gets Friday 7 PM out and Monday 8 AM back', () => {
  const t = proposeTimes('2026-12-19', '2026-12-20'); // Sat-Sun
  assert.deepEqual(t, { depart_at: '2026-12-18T19:00', return_at: '2026-12-21T08:00' });
  assert.equal(dayTime(t.depart_at), 'Fri 7:00 PM');
  assert.equal(dayTime(t.return_at), 'Mon 8:00 AM');
  assert.equal(planLine({ who: ['Nate'], ...t }), 'Nate could fly Fri 7:00 PM and be back Mon 8:00 AM.');
  assert.equal(proposeTimes('nope', 'x'), null);
  assert.equal(proposeTimes('2026-12-19', null).return_at, '2026-12-20T08:00');
});

test('weekend windows start on Fridays inside the look-ahead', () => {
  const w = weekendWindows('2026-12-18', { count: 3, daysAhead: 30, minNights: 2, maxNights: 3 }); // today is a Friday: skipped
  assert.deepEqual(w.map((x) => x.out), ['2026-12-25', '2027-01-01', '2027-01-08']);
  assert.equal(w[0].back, '2026-12-27');
  assert.deepEqual(weekendWindows('2026-12-18', { count: 5, daysAhead: 10 }).map((x) => x.out), ['2026-12-25']);
});

test('zoned reads a wall clock in a zone', () => {
  assert.equal(new Date(zoned('2026-12-18T19:00', 'America/Chicago')).toISOString(), '2026-12-19T01:00:00.000Z');
});

const ev = (title, start, end, owner, mine = false, extra = {}) => ({ title, start, end, owner, mine, ...extra });

test('fit: a busy calendar is a conflict, a free one is free, a hidden one is unknown', () => {
  const trip = { depart_at: '2026-12-18T19:00', return_at: '2026-12-21T08:00' };
  const events = [
    ev('Dentist', '2026-12-19T15:00:00Z', '2026-12-19T16:00:00Z', 'Nate Smith'),
    ev('Lunch', '2026-12-22T15:00:00Z', '2026-12-22T16:00:00Z', 'Nate Smith'), // after the trip
    ev('Standup', '2026-12-18T15:00:00Z', '2026-12-18T15:30:00Z', 'Eli Mai', true), // before departure
    ev('Cancelled', '2026-12-19T15:00:00Z', '2026-12-19T16:00:00Z', 'Eli Mai', true, { declined: true }),
  ];
  const nate = fitTrip(trip, ['Nate'], events, { meName: 'Eli Mai' });
  assert.equal(nate.status, 'workable'); // a dentist visit can move
  assert.equal(nate.conflicts[0].title, 'Dentist');
  assert.equal(nate.conflicts[0].severity, 'workable');
  const me = fitTrip(trip, [], events, { meName: 'Eli Mai' });
  assert.equal(me.status, 'free');
  const both = fitTrip(trip, ['me', 'Dana'], events, { meName: 'Eli Mai' });
  assert.equal(both.status, 'unknown'); // Dana's calendar can't be seen, so it is not called free
  assert.deepEqual(both.unknown, ['Dana']);
  assert.equal(fitTrip(trip, ['Dana'], events, { meName: 'Eli Mai' }).status, 'unknown');
});

test('fit: an all-day event inside the trip conflicts', () => {
  const trip = { depart_at: '2026-12-18T19:00', return_at: '2026-12-21T08:00' };
  const f = fitTrip(trip, ['Nate'], [ev('Out of office', '2026-12-20', '2026-12-21', 'Nate Smith', false, { allDay: true })]);
  assert.equal(f.status, 'busy');
});

const Dec = { depart_at: '2026-12-18T19:00', return_at: '2026-12-21T08:00' };

test('fit: visiting someone also checks their calendar, and dinner there still works', () => {
  const events = [
    ev('Dinner with Sam', '2026-12-19T23:00:00Z', '2026-12-20T01:00:00Z', 'Eli Mai', true),
    ev('Free day', '2026-12-30', '2026-12-31', 'Nate Smith', false, { allDay: true }),
  ];
  const f = fitTrip(Dec, ['Nate'], events, { meName: 'Eli Mai', host: 'me' });
  assert.equal(f.status, 'workable');
  assert.equal(f.conflicts[0].who, 'Eli');
  assert.equal(f.conflicts[0].role, 'host');
  assert.equal(f.conflicts[0].severity, 'workable');
  assert.deepEqual(f.checked.sort(), ['Eli', 'Nate']);
});

test('fit: a host who is out of town is strict, so Nate cannot come', () => {
  const events = [
    ev('Nate busy', '2026-12-30T15:00:00Z', '2026-12-30T16:00:00Z', 'Nate Smith'),
    ev('Houston trip', '2026-12-19', '2026-12-22', 'Eli Mai', true, { allDay: true }),
  ];
  const f = fitTrip(Dec, ['Nate'], events, { meName: 'Eli Mai', host: 'me' });
  assert.equal(f.status, 'busy');
  assert.match(f.conflicts[0].reason, /Eli is out of town/);
  // Without saying who is visited, the host's calendar is not read at all.
  assert.equal(fitTrip(Dec, ['Nate'], events, { meName: 'Eli Mai' }).status, 'free');
});

test('fit: a Wander trip blocks even when no calendar is shared', () => {
  const trips = [{ name: 'Colorado', start: '2026-12-20', end: '2026-12-24', names: ['Nate'] }];
  const f = fitTrip(Dec, ['Nate'], [], { meName: 'Eli Mai', trips });
  assert.equal(f.status, 'busy');
  assert.equal(f.conflicts[0].kind, 'trip');
  assert.equal(fitTrip(Dec, ['Nate'], [], { trips: [{ ...trips[0], start: '2027-01-02', end: '2027-01-05' }] }).status, 'unknown');
});

test('fit: firm plans and events on the flight are strict, other meetings are workable', () => {
  const wedding = fitTrip(Dec, ['Nate'], [ev('Cousin’s wedding', '2026-12-19T22:00:00Z', '2026-12-20T02:00:00Z', 'Nate Smith')], { meName: 'Eli' });
  assert.equal(wedding.status, 'busy');
  const onFlight = fitTrip(Dec, ['Nate'], [ev('Team call', '2026-12-19T01:30:00Z', '2026-12-19T02:30:00Z', 'Nate Smith')], { meName: 'Eli' });
  assert.equal(onFlight.status, 'busy'); // 7:30 PM Central, right as the 7 PM flight leaves
  const multi = fitTrip(Dec, ['Nate'], [ev('Family visit', '2026-12-19', '2026-12-22', 'Nate Smith', false, { allDay: true })], { meName: 'Eli' });
  assert.equal(multi.status, 'busy');
});

test('the Google Flights link carries the route and dates', () => {
  const link = flightsLink({ origin: 'DFW', dest: 'FTW', depart_at: '2026-12-18T19:00', return_at: '2026-12-21T08:00' });
  assert.match(decodeURIComponent(link), /DFW to FTW on 2026-12-18 through 2026-12-21/);
});

test('fit: verdicts move only the in-between clashes', () => {
  const events = [ev('Pottery', '2026-12-19T23:00:00Z', '2026-12-20T01:00:00Z', 'Eli Mai', true)];
  const fit = fitTrip(Dec, ['Nate'], events, { meName: 'Eli Mai', host: 'me' });
  assert.equal(fit.status, 'workable');
  const key = conflictKey(fit.conflicts[0]);
  const strict = applyVerdicts(fit, { [key]: { strict: true, reason: 'Eli teaches it.' } });
  assert.equal(strict.status, 'busy');
  assert.equal(strict.conflicts[0].reason, 'Eli teaches it.');
  assert.equal(applyVerdicts(fit, {}).status, 'workable');
  const trip = fitTrip(Dec, ['Nate'], [], { trips: [{ name: 'Colorado', start: '2026-12-20', end: '2026-12-22', names: ['nate'] }] });
  assert.equal(applyVerdicts(trip, { x: { strict: false } }).status, 'busy'); // a trip always blocks
});
