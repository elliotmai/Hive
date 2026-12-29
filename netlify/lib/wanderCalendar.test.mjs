import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEvents, legsOf, staysOf, syncPerson } from './wanderCalendar.mjs';
import { cleanChoices } from '../functions/wander-calendar.mjs';

const UID = 'u1';
const trip = { id: 'T1', name: 'Tampa', cover_emoji: '🌴', start_date: '2027-01-02', end_date: '2027-01-06', timezone: 'America/New_York', travelers: [{ id: UID, name: 'Eli Mai' }, { id: 'u2', name: 'Zane Q' }] };
const rows = [
  { collection: 'trip_legs', id: 'L1', trip_id: 'T1', data: { traveler_ids: [UID, 'u2'], transport: 'flight', number: 'DL12', from: 'DFW', to: 'TPA', depart_at: '2027-01-02T08:00', arrive_at: '2027-01-02T11:30' } },
  { collection: 'trip_accommodations', id: 'A1', trip_id: 'T1', data: { traveler_ids: [UID], name: 'Hotel', check_in: '2027-01-02', check_out: '2027-01-05' } },
  { collection: 'trip_accommodations', id: 'A2', trip_id: 'T1', data: { traveler_ids: ['u2'], name: 'Zane only', check_in: '2027-01-02', check_out: '2027-01-03' } },
  { collection: 'itinerary_events', id: 'E1', trip_id: 'T1', data: { date: '2027-01-03', time: '18:00', title: 'Dinner' } },
  { collection: 'itinerary_events', id: 'E2', trip_id: 'T1', data: { date: '2027-01-03', title: 'Surprise', visibility: 'secret' } },
];
const nameOf = { [UID]: 'Eli Mai', u2: 'Zane Q' };

test('events: private ones are flagged, stay ends the last night, flight has both zones', () => {
  const out = buildEvents({ trip, events: rows.filter((r) => r.collection === 'itinerary_events').map((r) => ({ id: r.id, ...r.data })), legs: legsOf(rows, nameOf), stays: staysOf(rows, nameOf).filter((a) => a.traveler_ids.includes(UID)), includeTripName: true });
  assert.deepEqual(out.map((e) => e.key).sort(), ['event-E1', 'event-E2', 'leg-L1', 'stay-A1', 'trip']);
  assert.equal(out.find((e) => e.key === 'event-E2').private, true);
  assert.equal(out.find((e) => e.key === 'event-E1').private, undefined);
  assert.equal(out.find((e) => e.key === 'stay-A1').end, '2027-01-04');
  assert.match(out.find((e) => e.key === 'leg-L1').title, /DL12 · Eli & Zane: DFW → TPA/);
  assert.equal(out.find((e) => e.key === 'event-E1').end, '2027-01-03T19:00');
});

/** A fake Google that remembers what each source holds. */
function world(tripsNow, visibleRows = rows.filter((r) => r.id !== 'E2'), sharing = { shared: false, who: [] }) {   // default: the person may not see E2
  const calendars = {};   // `${cal}|${source}` -> event keys
  const calls = [];
  const sync = async (_ctx, input) => {
    calls.push(input);
    const k = `${input.calendarId}|${input.source}`;
    const had = calendars[k] || [];
    const keys = input.events.map((e) => e.key);
    if (keys.length) calendars[k] = keys; else delete calendars[k];
    return { added: keys.filter((x) => !had.includes(x)).length, updated: keys.filter((x) => had.includes(x)).length, removed: had.filter((x) => !keys.includes(x)).length };
  };
  return { calendars, calls, sync, share: async () => sharing, read: async () => tripsNow.map((t) => ({ trip: t, rows: visibleRows })) };
}
const ctx = { person: { uid: UID } };
const base = { today: '2027-01-01', now: 1000 };

test('automatic: puts the trip on the calendar once and skips it when nothing changed', async () => {
  const w = world([trip]);
  const settings = { auto: { accountId: 'acc', calendarId: 'cal' } };
  const a = await syncPerson(ctx, settings, { ...base, ...w });
  assert.equal(a.summary.trips, 1);
  assert.equal(w.calls.length, 1);
  assert.deepEqual(w.calendars['cal|wander:t1'].sort(), ['event-E1', 'leg-L1', 'stay-A1', 'trip']);
  const b = await syncPerson(ctx, { ...settings, synced: a.synced }, { ...base, now: 2000, ...w });
  assert.equal(w.calls.length, 1, 'unchanged trip is not sent again');
  assert.equal(b.summary.trips, 1);
});

test('moving the automatic calendar takes the trip off the old one first', async () => {
  const w = world([trip]);
  const a = await syncPerson(ctx, { auto: { accountId: 'acc', calendarId: 'old' } }, { ...base, ...w });
  const b = await syncPerson(ctx, { auto: { accountId: 'acc', calendarId: 'new' }, synced: a.synced }, { ...base, now: 2000, ...w });
  assert.deepEqual(Object.keys(w.calendars), ['new|wander:t1']);
  assert.equal(b.synced.T1.calendarId, 'new');
});

test('a deleted trip, or one taken off on purpose, comes off the calendar', async () => {
  const w = world([trip]);
  const a = await syncPerson(ctx, { auto: { accountId: 'acc', calendarId: 'cal' } }, { ...base, ...w });
  const off = await syncPerson(ctx, { auto: { accountId: 'acc', calendarId: 'cal' }, trips: { T1: { off: true } }, synced: a.synced }, { ...base, now: 2000, ...w });
  assert.deepEqual(w.calendars, {});
  assert.deepEqual(off.synced, {});
  const w2 = world([trip]);
  const b = await syncPerson(ctx, { auto: { accountId: 'acc', calendarId: 'cal' } }, { ...base, ...w2 });
  w2.read = async () => [];
  await syncPerson(ctx, { auto: { accountId: 'acc', calendarId: 'cal' }, synced: b.synced }, { ...base, now: 2000, ...w2 });
  assert.deepEqual(w2.calendars, {});
});

test('switching automatic off leaves what is there alone', async () => {
  const w = world([trip]);
  const a = await syncPerson(ctx, { auto: { accountId: 'acc', calendarId: 'cal' } }, { ...base, ...w });
  const b = await syncPerson(ctx, { auto: null, synced: a.synced }, { ...base, now: 2000, ...w });
  assert.equal(Object.keys(w.calendars).length, 1);
  assert.deepEqual(b.synced, {});
});

test('old trips are not added automatically, but a trip you chose by hand stays in step', async () => {
  const old = { ...trip, id: 'T0', start_date: '2026-01-02', end_date: '2026-01-06' };
  const w = world([old]);
  await syncPerson(ctx, { auto: { accountId: 'acc', calendarId: 'cal' } }, { ...base, ...w });
  assert.equal(w.calls.length, 0);
  await syncPerson(ctx, { trips: { T0: { accountId: 'acc', calendarId: 'mine', travelerIds: null } } }, { ...base, ...w });
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].calendarId, 'mine');
});

test('one trip failing does not stop the others, and says why', async () => {
  const t2 = { ...trip, id: 'T2' };
  const w = world([trip, t2]);
  const sync = async (c, input) => { if (input.source === 'wander:t1') throw new Error('Google won’t let that calendar be changed.'); return w.sync(c, input); };
  const r = await syncPerson(ctx, { auto: { accountId: 'acc', calendarId: 'cal' } }, { ...base, ...w, sync });
  assert.equal(r.summary.failed, 1);
  assert.match(r.summary.problem, /won’t let/);
  assert.deepEqual(Object.keys(r.synced), ['T2']);
});

test('saved choices are cleaned', () => {
  const c = cleanChoices({ auto: { accountId: 'a1', calendarId: 'c@x', includeTripName: false, junk: 1 }, trips: { T1: { off: true }, 'bad id': { off: true }, T2: { accountId: 'a1', calendarId: 'c', travelerIds: ['u1', 5] }, T3: { accountId: 'a1' } } });
  assert.deepEqual(c.auto, { accountId: 'a1', calendarId: 'c@x', includeTripName: false });
  assert.deepEqual(Object.keys(c.trips).sort(), ['T1', 'T2']);
  assert.deepEqual(c.trips.T2.travelerIds, ['u1']);
});

const auto = { auto: { accountId: 'acc', calendarId: 'cal' } };

test('private events: reach a person who can see them, not one who cannot, never a shared calendar', async () => {
  // Eli may see E2 (their rows include it); Zane's rows do not.
  const eli = world([trip], rows);
  const a = await syncPerson(ctx, auto, { ...base, ...eli });
  assert.ok(eli.calendars['cal|wander:t1'].includes('event-E2'));
  assert.ok(eli.calls[0].events.every((e) => !('private' in e)), 'the flag is not sent to Google');
  assert.equal(a.summary.held, null);
  const zane = world([trip]);
  await syncPerson({ person: { uid: 'u2' } }, auto, { ...base, ...zane });
  assert.ok(!zane.calendars['cal|wander:t1'].includes('event-E2'));
  // A calendar others can open: private events are held back and the person is told who sees it.
  const shared = world([trip], rows, { shared: true, who: ['mj@example.com'] });
  const b = await syncPerson(ctx, auto, { ...base, ...shared });
  assert.ok(!shared.calendars['cal|wander:t1'].includes('event-E2'));
  assert.deepEqual(b.summary.held, { calendarId: 'cal', who: ['mj@example.com'], unknown: false });
  // Losing access later takes it off their calendar.
  const lost = world([trip], rows);
  const c = await syncPerson(ctx, auto, { ...base, ...lost });
  lost.read = async () => [{ trip, rows: rows.filter((r) => r.id !== 'E2') }];
  await syncPerson(ctx, { ...auto, synced: c.synced }, { ...base, now: 9e9, ...lost });
  assert.ok(!lost.calendars['cal|wander:t1'].includes('event-E2'));
});
