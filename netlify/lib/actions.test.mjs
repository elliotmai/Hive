import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimsFor } from './actions/person.mjs';
import { draftKey, draftText, ACTION_TOOLS } from './actions/index.mjs';
import { isDate, isLocalDateTime, isTime, isTimeZone, listOf, todayIn } from './actions/util.mjs';
import { commitRows, detailText, planEvent, planIdea, planStay, planTravel, planTrip, resolveTravelers, tripRows, tripsList } from './actions/wander.mjs';
import { recipeSummary } from './actions/kitchen.mjs';

const ELI = 'u-eli', NATE = 'u-nate', OBI = 'u-obi';
const trip = {
  id: 't1', name: 'Lisbon', destination: 'Lisbon, Portugal', start_date: '2027-03-12', end_date: '2027-03-19', timezone: 'Europe/Lisbon',
  travelers: [{ id: ELI, name: 'Eli Mai' }, { id: NATE, name: 'Nate' }], observers: [{ id: OBI, name: 'Obi' }],
};
const trips = [trip, { ...trip, id: 't0', name: 'Old', start_date: '2025-01-01', end_date: '2025-01-05' }];

test('checks for dates, times, zones and lists', () => {
  assert.ok(isDate('2027-02-28'));
  assert.ok(!isDate('2027-02-30'));
  assert.ok(isTime('07:05') && !isTime('24:00') && !isTime('7:05'));
  assert.ok(isLocalDateTime('2027-03-12T07:05'));
  assert.ok(!isLocalDateTime('2027-03-12 07:05') && !isLocalDateTime('2027-03-12T07:05:00Z'));
  assert.ok(isTimeZone('Europe/Lisbon') && !isTimeZone('Mars/Olympus'));
  assert.deepEqual(listOf('me'), ['me']);
  assert.deepEqual(listOf(undefined), []);
  assert.equal(todayIn('UTC', Date.UTC(2026, 10, 30, 1)), '2026-11-30');
});

test('a person acts with the claims Supabase would give them', () => {
  assert.deepEqual(claimsFor({ uid: ELI, email: 'e@x.com' }), { sub: ELI, role: 'authenticated', aud: 'authenticated', email: 'e@x.com', is_anonymous: false });
});

test('trips: upcoming first, past ones only when asked, filtered by words', () => {
  assert.deepEqual(tripsList(trips, { today: '2026-11-30' }).map((t) => t.id), ['t1']);
  assert.deepEqual(tripsList(trips, { today: '2026-11-30', includePast: true }).map((t) => t.id), ['t0', 't1']);
  assert.deepEqual(tripsList(trips, { today: '2026-11-30', query: 'portugal' }).map((t) => t.id), ['t1']);
});

test('travelers by first name, full name or "me"; unknown names are refused with the list', () => {
  assert.deepEqual(resolveTravelers(trip, ['me', 'nate'], ELI).ids, [ELI, NATE]);
  assert.deepEqual(resolveTravelers(trip, ['Eli Mai'], NATE).ids, [ELI]);
  assert.deepEqual(resolveTravelers(trip, [], NATE).ids, [NATE]);
  assert.match(resolveTravelers(trip, ['Zed'], ELI).error, /No traveler.*Eli Mai, Nate/);
});

const flight = { trip_id: 't1', travelers: ['me', 'Nate'], number: 'AA 1234', from: 'DFW', to: 'LIS', depart_at: '2027-03-12T07:05', depart_tz: 'America/Chicago', arrive_at: '2027-03-12T21:40', arrive_tz: 'Europe/Lisbon', notes: 'Record ABC123' };

test('a flight drafts in exactly the shape Wander writes', () => {
  const out = planTravel(flight, { trips, uid: ELI });
  assert.equal(out.error, undefined);
  assert.deepEqual(out.plan.data, {
    trip_id: 't1', traveler_ids: [ELI, NATE], transport: 'flight', number: 'AA 1234', from: 'DFW', to: 'LIS',
    depart_at: '2027-03-12T07:05', arrive_at: '2027-03-12T21:40', depart_tz: 'America/Chicago', arrive_tz: 'Europe/Lisbon', notes: 'Record ABC123',
  });
  assert.match(out.summary, /"Lisbon", travel for Eli Mai, Nate/);
  assert.match(out.summary, /Flight AA 1234: DFW → LIS/);
  assert.deepEqual(out.warnings, []);
});

test('a flight already on the trip, or far outside it, is flagged', () => {
  const existing = [{ number: 'AA1234', depart_at: '2027-03-12T07:05' }];
  assert.match(planTravel(flight, { trips, uid: ELI, existing }).warnings[0], /already has AA 1234/);
  assert.match(planTravel({ ...flight, depart_at: '2027-04-01T07:05' }, { trips, uid: ELI }).warnings[0], /after the trip ends/);
});

test('bad flight input is refused with a reason', () => {
  assert.match(planTravel({ ...flight, depart_at: '12 March 7am' }, { trips, uid: ELI }).error, /YYYY-MM-DDTHH:mm/);
  assert.match(planTravel({ ...flight, depart_tz: 'CST' }, { trips, uid: ELI }).error, /IANA/);
  assert.match(planTravel({ ...flight, depart_at: undefined }, { trips, uid: ELI }).error, /depart_at is needed/);
  assert.match(planTravel({ ...flight, trip_id: 'nope' }, { trips, uid: ELI }).error, /No trip/);
});

test('someone who only follows a trip cannot add to it, but can float an idea', () => {
  assert.match(planTravel(flight, { trips, uid: OBI }).error, /follow "Lisbon" but don't travel/);
  assert.match(planEvent({ trip_id: 't1', date: '2027-03-13', title: 'Tram 28' }, { trips, uid: OBI }).error, /don't travel/);
  assert.equal(planIdea({ trip_id: 't1', title: 'Fado night' }, { trips, uid: OBI }).error, undefined);
});

test('stays and events: dates checked, everyone by default, outside-the-trip flagged', () => {
  assert.match(planStay({ trip_id: 't1', name: 'Hotel', check_in: '2027-03-19', check_out: '2027-03-12' }, { trips, uid: ELI }).error, /before check_in/);
  const stay = planStay({ trip_id: 't1', name: 'Memmo Alfama', check_in: '2027-03-12', check_in_time: '15:00', check_out: '2027-03-19' }, { trips, uid: ELI });
  assert.deepEqual(stay.plan.data.traveler_ids, [ELI]);
  const ev = planEvent({ trip_id: 't1', date: '2027-03-25', title: 'Sintra', time: '09:00' }, { trips, uid: ELI });
  assert.deepEqual(ev.plan.data.assigned_to, ['__all__']);
  assert.equal(ev.plan.data.timezone, 'Europe/Lisbon');
  assert.match(ev.warnings[0], /outside the trip/);
  assert.deepEqual(planEvent({ trip_id: 't1', date: '2027-03-13', title: 'Surf', for: ['Nate'] }, { trips, uid: ELI }).plan.data.assigned_to, [NATE]);
});

test('private events: just theirs unless people are named, said plainly, marked when read back', () => {
  const at = { trip_id: 't1', date: '2027-03-13', title: 'Surf' };
  assert.equal('visibility' in planEvent(at, { trips, uid: ELI }).plan.data, false);
  assert.equal('visibility' in planEvent({ ...at, visibility: 'everyone' }, { trips, uid: ELI }).plan.data, false);
  const mine = planEvent({ ...at, visibility: 'people' }, { trips, uid: ELI });
  assert.deepEqual([mine.plan.data.visibility, mine.plan.data.assigned_to], ['people', [ELI]]);
  const cake = planEvent({ ...at, visibility: 'secret', for: ['Nate'] }, { trips, uid: ELI });
  assert.deepEqual(cake.plan.data.assigned_to, [NATE]);
  assert.match(cake.summary, /Secret: only you, Nate can see it/);
  assert.match(detailText(trip, [{ collection: 'itinerary_events', id: 'e9', data: cake.plan.data }]), /PRIVATE/);
});

test('a confirmed plan writes the record and a History entry that can undo it', () => {
  const { plan } = planTravel(flight, { trips, uid: ELI });
  const rows = commitRows(plan, { key: 'k'.repeat(20), uid: ELI, actorName: 'Eli Mai', now: 1000 });
  assert.equal(rows.record.collection, 'trip_legs');
  assert.equal(rows.record.id, 'k'.repeat(20));
  assert.deepEqual(rows.record.data.created_at, { $ts: 1000 });
  assert.equal(rows.record.data.created_by, ELI);
  assert.equal(rows.activity.collection, 'trip_activity');
  assert.deepEqual(rows.activity.data.undo, { ops: [{ op: 'delete', collection: 'trip_legs', docId: 'k'.repeat(20) }] });
  assert.match(rows.activity.data.summary, /Added Flight AA 1234 DFW → LIS \(via Hive chat\)/);
  const idea = commitRows(planIdea({ trip_id: 't1', title: 'Fado' }, { trips, uid: ELI }).plan, { key: 'i'.repeat(20), uid: ELI, now: 1 });
  assert.deepEqual(idea.record.data.liked_by, [ELI]);
});

test("a trip's detail lists every traveler's legs in order, legacy ones too", () => {
  const out = detailText(trip, [
    { collection: 'trip_legs', data: { transport: 'flight', number: 'TP2', from: 'LIS', to: 'DFW', depart_at: '2027-03-19T10:00', traveler_ids: [NATE] } },
    { collection: 'travel_details', data: { user_id: ELI, legs: [{ transport: 'flight', number: 'AA1', from: 'DFW', to: 'LIS', depart_at: '2027-03-12T07:05' }] } },
    { collection: 'itinerary_events', data: { date: '2027-03-13', title: 'Tram 28', time: '10:00' } },
  ]);
  assert.ok(out.indexOf('AA1') < out.indexOf('TP2'));
  assert.match(out, /AA1 DFW → LIS.*Eli Mai/);
  assert.match(out, /2027-03-13 10:00 · Tram 28/);
});

test('a recipe draft says what KitchenHub would save, and flags one it already has', () => {
  const r = { name: 'Garlic Shrimp', servings: 2, prepTime: 10, cookTime: 75, difficulty: 'easy', ingredients: [{ text: '1 lb shrimp' }], instructions: ['Cook.'], tags: ['seafood'], sourceUrl: 'https://instagram.com/reel/x' };
  const { summary, warnings } = recipeSummary(r, { id: 'a', name: 'Garlic shrimp' });
  assert.match(summary, /serves 2 · prep 10m, cook 1h 15m · easy/);
  assert.match(summary, /1 ingredient: 1 lb shrimp/);
  assert.match(warnings[0], /already has "Garlic shrimp"/);
});

test('drafts: a stable key per draft, and the text tells Claude to wait for a yes', () => {
  const id = '11111111-2222-3333-4444-555555555555';
  assert.equal(draftKey(id), draftKey(id));
  assert.match(draftKey(id), /^[0-9a-f]{20}$/);
  const t = draftText({ id }, { summary: 'Add X', warnings: ['Careful'] });
  assert.match(t, /Check: Careful/);
  assert.match(t, new RegExp(`Draft id: ${id}`));
  assert.match(t, /only after they say yes/);
  const writeTool = ACTION_TOOLS.find((x) => x.name === 'wander_add_travel');
  assert.match(writeTool.description, /only a draft/);
  assert.equal(ACTION_TOOLS.at(-1).name, 'confirm');
});

test('a new trip drafts as Wander makes one, with named friends as travelers', () => {
  const people = [{ id: NATE, name: 'Nate' }, { id: OBI, name: 'Obi Wan' }];
  const out = planTrip({ name: 'Austin', destination: 'Austin, TX', start_date: '2026-12-05', end_date: '2026-12-07', travelers: ['me', 'nate', 'Obi'] }, { uid: ELI, people, trips });
  assert.equal(out.error, undefined);
  assert.deepEqual(out.plan.member_ids, [NATE, OBI]);
  assert.equal(out.plan.data.timezone, 'America/Chicago');
  assert.match(out.summary, /Travelers: you \(owner\), Nate, Obi Wan/);
  assert.match(planTrip({ name: 'X', destination: 'Y', travelers: ['Zed'] }, { uid: ELI, people, trips }).error, /No Wander friend called "Zed".*Nate, Obi Wan/);
  assert.match(planTrip({ name: 'X', destination: 'Y', start_date: '2026-12-07', end_date: '2026-12-05' }, { uid: ELI }).error, /before start_date/);
  assert.match(planTrip({ name: 'X', destination: 'Y', timezone: 'CST' }, { uid: ELI }).error, /IANA/);
  assert.match(planTrip({ name: 'lisbon', destination: 'Lisbon', start_date: '2027-03-12' }, { uid: ELI, trips }).warnings[0], /already have a trip called "Lisbon"/);

  const rows = tripRows(out.plan, { key: 'k'.repeat(20), uid: ELI, actorName: 'Eli', now: 5 });
  assert.deepEqual(rows.map((r) => `${r.collection}/${r.id}`), ['trips/' + 'k'.repeat(20), `trip_members/${'k'.repeat(20)}m0`, `trip_members/${'k'.repeat(20)}m1`, `trip_members/${'k'.repeat(20)}m2`, `trip_activity/${'k'.repeat(20)}a`]);
  assert.equal(rows[0].data.created_by, ELI);
  assert.equal(rows[1].data.role, 'owner');
  assert.deepEqual(rows[2].data, { trip_id: 'k'.repeat(20), user_id: NATE, role: 'member', created_at: { $ts: 5 } });
});

import { changeActivity, planChange, summaryText } from './actions/wander.mjs';
import { mealChange, mealLine, mealsList } from './actions/kitchen.mjs';
import { choresText } from './actions/farm.mjs';
import { busyOf, freeSlots, zonedInstant } from './actions/calendar.mjs';
import { decisionsText } from './actions/decisions.mjs';
import { decisionFrom } from './brainMcp.mjs';

test('a change to a Wander record lists old → new and logs an undo of just those fields', () => {
  const item = { collection: 'itinerary_events', id: 'e1', data: { trip_id: 't1', date: '2027-03-13', title: 'Tram 28', time: '10:00' } };
  const out = planChange({ id: 'e1', changes: { time: '11:30', title: 'Tram 28 to Alfama' } }, { item, trip, uid: ELI });
  assert.deepEqual(out.plan.patch, { time: '11:30', title: 'Tram 28 to Alfama' });
  assert.deepEqual(out.plan.prev, { time: '10:00', title: 'Tram 28' });
  assert.match(out.summary, /time: 10:00 → 11:30/);
  const act = changeActivity(out.plan, { key: 'k'.repeat(20), uid: ELI, actorName: 'Eli', now: 9 });
  assert.deepEqual(act.data.undo, { ops: [{ op: 'update', collection: 'itinerary_events', docId: 'e1', data: { time: '10:00', title: 'Tram 28' } }] });
  assert.equal(act.data.action, 'update');

  assert.match(planChange({ id: 'e1', changes: { color: 'red' } }, { item, trip, uid: ELI }).error, /isn't something the chat can change/);
  assert.match(planChange({ id: 'e1', changes: { time: '25:00' } }, { item, trip, uid: ELI }).error, /isn't valid/);
  assert.match(planChange({ id: 'e1', changes: { title: '' } }, { item, trip, uid: ELI }).error, /can't be cleared/);
  assert.match(planChange({ id: 'e1', changes: { time: '10:00' } }, { item, trip, uid: ELI }).error, /changes nothing/);
  assert.match(planChange({ id: 'e1', changes: { time: '11:00' } }, { item, trip, uid: OBI }).error, /don't travel/);
});

test('removing a record logs a set-back undo; a trip is only removed when empty', () => {
  const item = { collection: 'trip_accommodations', id: 's1', data: { trip_id: 't1', name: 'Memmo', check_in: '2027-03-12', check_out: '2027-03-19' } };
  const out = planChange({ id: 's1', remove: true }, { item, trip, uid: ELI });
  const act = changeActivity(out.plan, { key: 'k'.repeat(20), uid: ELI, now: 1 });
  assert.deepEqual(act.data.undo.ops[0], { op: 'set', collection: 'trip_accommodations', docId: 's1', data: item.data });
  const t = { collection: 'trips', id: 't1', data: { name: 'Lisbon' } };
  assert.match(planChange({ id: 't1', remove: true }, { item: t, trip, uid: ELI }).error, /still has travel/);
  assert.equal(planChange({ id: 't1', remove: true }, { item: t, trip, uid: ELI, empty: true }).plan.kind, 'item-remove');
  const legItem = { collection: 'trip_legs', id: 'l1', data: { trip_id: 't1', traveler_ids: [ELI], depart_at: '2027-03-12T07:05' } };
  assert.deepEqual(planChange({ id: 'l1', travelers: ['me', 'Nate'] }, { item: legItem, trip, uid: ELI }).plan.patch, { traveler_ids: [ELI, NATE] });
});

test('a trip summary shows arrivals, nights with no stay and empty days', () => {
  const t = { ...trip, start_date: '2027-03-12', end_date: '2027-03-15' };
  const out = summaryText(t, [
    { collection: 'trip_legs', data: { transport: 'flight', number: 'AA1', from: 'DFW', to: 'LIS', depart_at: '2027-03-11T18:00', arrive_at: '2027-03-12T09:00', traveler_ids: [ELI] } },
    { collection: 'trip_accommodations', data: { name: 'Memmo', check_in: '2027-03-12', check_out: '2027-03-14' } },
    { collection: 'itinerary_events', data: { date: '2027-03-13', title: 'Tram 28', time: '10:00' } },
    { collection: 'brainstorm_ideas', data: { title: 'Fado', liked_by: [ELI, NATE] } },
  ], { today: '2027-03-01' });
  assert.match(out, /3 nights, starts in 11 days/);
  assert.match(out, /Eli Mai: arrives with flight AA1 DFW → LIS at 2027-03-12 09:00; no return added yet/);
  assert.match(out, /Nate: no travel added yet/);
  assert.match(out, /Nights with no stay: 2027-03-14/);
  assert.match(out, /2027-03-12: nothing planned/);
  assert.match(out, /2027-03-13: 10:00 Tram 28/);
  assert.match(out, /Fado \(2\)/);
});

test('meals: in day and sitting order, and a change says what it does', () => {
  const ms = mealsList([{ id: 'b', date: '2026-12-02', mealType: 'dinner', recipeName: 'Chili' }, { id: 'a', date: '2026-12-02', mealType: 'lunch', recipeName: 'Soup' }]);
  assert.deepEqual(ms.map((m) => m.id), ['a', 'b']);
  assert.match(mealLine({ ...ms[1], servings: 4 }), /2026-12-02 Wed dinner: Chili \(serves 4\) · id b/);
  const c = mealChange({ date: '2026-12-02', mealType: 'dinner', servings: 4, status: 'planned' }, { date: '2026-12-03', servings: 6 });
  assert.deepEqual(c.patch, { date: '2026-12-03', servings: 6 });
  assert.match(c.said.join('; '), /move it from 2026-12-02 to 2026-12-03; serve 6 instead of 4/);
  assert.equal(mealChange({ date: '2026-12-02', mealType: 'dinner' }, { date: '2026-12-02' }), null);
});

test('chores by time of day', () => {
  const t = choresText([{ id: 'c1', title: 'Let the hens out', slot: 'morning', done: true }, { id: 'c2', title: 'Close the coop', slot: 'evening' }]);
  assert.match(t, /1 of 2 chores still to do/);
  assert.match(t, /Morning:\n- \[x\] Let the hens out · id c1/);
  assert.match(t, /Evening:\n- \[ \] Close the coop · id c2/);
});

test('free time together: waking hours, clear of both calendars', () => {
  const tz = 'America/Chicago';
  assert.equal(new Date(zonedInstant('2026-12-01', '08:00', tz)).toISOString(), '2026-12-01T14:00:00.000Z');
  assert.equal(new Date(zonedInstant('2027-07-01', '08:00', tz)).toISOString(), '2027-07-01T13:00:00.000Z');
  const busy = [
    ...busyOf([{ start: '2026-12-01T09:00:00-06:00', end: '2026-12-01T17:00:00-06:00' }], { tz }),
    ...busyOf([{ start: '2026-12-01T18:00:00-06:00', end: '2026-12-01T19:30:00-06:00' }, { allDay: true, start: '2026-12-02', end: '2026-12-03' }], { tz }),
  ];
  const slots = freeSlots(busy, { from: '2026-12-01', days: 2, tz, minutes: 60, now: Date.parse('2026-12-01T06:00:00Z') });
  assert.deepEqual(slots.map(([s, e]) => [new Date(s).toISOString(), new Date(e).toISOString()]), [
    ['2026-12-01T14:00:00.000Z', '2026-12-01T15:00:00.000Z'],
    ['2026-12-01T23:00:00.000Z', '2026-12-02T00:00:00.000Z'],
    ['2026-12-02T01:30:00.000Z', '2026-12-02T04:00:00.000Z'],
    ['2026-12-02T14:00:00.000Z', '2026-12-03T04:00:00.000Z'],
  ]);
  const allDay = busyOf([{ allDay: true, start: '2026-12-02', end: '2026-12-03' }], { tz, allDay: true });
  assert.equal(freeSlots(allDay, { from: '2026-12-02', days: 1, tz, now: 0 }).length, 0);
});

test('decisions: recorded ones first, then the moments; decide files under decision.<topic>', () => {
  assert.equal(decisionsText([], []), 'No decisions recorded yet.');
  assert.match(decisionsText([{ title: 'Two more goats', body: 'In spring', subject: 'decision.goats', at: '2026-11-30T00:00:00Z', who: 'Eli' }], []), /Two more goats \(2026-11-30, Eli\)/);
  const d = decisionFrom({ decision: 'Lisbon in March', topic: 'Lisbon Trip!' });
  assert.equal(d.subject, 'decision.lisbon-trip');
  assert.equal(d.p.event.type, 'decision');
  assert.deepEqual(d.p.knowledge[0], { subject: 'decision.lisbon-trip', title: 'Lisbon in March', body: 'Lisbon in March', source_url: undefined });
  assert.match(decisionFrom({ decision: 'x' }).error, /topic/);
});

import { actions as farmActions, commitFarmWrite, groupsText, pickGroup } from './actions/farm.mjs';

const GROUPS = {
  today: '2026-12-01',
  groups: [
    { id: 'G1', name: 'December Group', startsOn: '2026-12-02', phase: 'before', day: -1, current: true, headCount: 3, ours: [{ id: 'a1', tag: 'Y12', status: 'active' }], owners: [{ dropOffId: 'd1', ownerId: 'C1', owner: 'Butch Walker', service: 'Everything here', droppedOffOn: '2026-12-02', cows: [{ id: 'a2', tag: 'B7', status: 'expected' }, { id: 'a3', tag: 'B9', status: 'boarding' }] }, { dropOffId: 'd2', ownerId: 'C2', owner: 'Edwin Ruiz', service: 'Everything here', droppedOffOn: '2026-12-02', head: 3, cows: [] }] },
    { id: 'G2', name: 'February Group', startsOn: '2027-02-03', phase: 'before', day: -64, current: false, headCount: 0, ours: [], owners: [] },
  ],
  customers: [{ id: 'C1', name: 'Butch Walker', phone: '940 555 0101' }],
};

test('the breeding groups read as who is coming, with ids', () => {
  const out = groupsText(GROUPS);
  assert.match(out, /December Group \[current\]: starts 2026-12-02 \(in 1 day\), 3 head · id G1/);
  assert.match(out, /- Ours: Y12 \(active\)/);
  assert.match(out, /- Butch Walker \(2 head, Everything here; drop-off 2026-12-02\): B7, B9 \(boarding\) · owner id C1/);
  assert.match(out, /- Edwin Ruiz \(3 head, Everything here; drop-off 2026-12-02\): not identified yet · owner id C2/);
  assert.match(out, /February Group: .*\n- Nobody added yet\./);
  assert.match(out, /Customers on file: Butch Walker \(id C1\)/);
  assert.match(groupsText({ groups: [] }), /No open breeding groups/);
});

test('a group is picked by name or id, else the next to start', () => {
  assert.equal(pickGroup(GROUPS.groups, undefined, '2026-12-01').group.id, 'G1');
  assert.equal(pickGroup(GROUPS.groups, undefined, '2026-12-05').group.id, 'G2');
  assert.equal(pickGroup(GROUPS.groups, 'feb', '2026-12-01').group.id, 'G2');
  assert.equal(pickGroup(GROUPS.groups, 'G1', '2026-12-01').group.id, 'G1');
  assert.match(pickGroup(GROUPS.groups, 'group', '2026-12-01').error, /More than one group/);
  assert.match(pickGroup(GROUPS.groups, 'May', '2026-12-01').error, /No open group matches "May"/);
  assert.match(pickGroup([], undefined, '2026-12-01').error, /farm_new_group/);
});

function farmCtx(answer) {
  const calls = [];
  return {
    calls,
    ctx: {
      tz: 'America/Chicago',
      now: () => Date.parse('2026-12-01T17:00:00Z'),
      async fetchApp(app, path, { method = 'GET', body } = {}) {
        calls.push({ app, path, method, body });
        if (method === 'GET') return { status: 200, body: GROUPS };
        return answer(path, body);
      },
    },
  };
}

test('adding an owner drafts from the dry run and saves the same write with the key', async () => {
  const action = farmActions.find((a) => a.name === 'farm_group_add_owner');
  const result = (body) => ({ group: { id: 'G1', name: 'December Group' }, owner: { id: 'C9', name: 'Edwin Ruiz', new: true }, dropOff: { id: 'd9', new: true, droppedOffOn: '2026-12-02', service: 'Everything here' }, added: [], already: [], unmatched: ['E1'], headCount: 2, saved: !body.dryRun, ok: true });
  const { ctx, calls } = farmCtx((path, body) => ({ status: 200, body: result(body) }));
  const out = await action.prepare(ctx, { owner: 'Edwin Ruiz', tags: ['E1'], head: 2, phone: '512 555 0199' });
  assert.equal(calls[1].path, '/api/board/v1/groups/G1/owners');
  assert.deepEqual(calls[1].body, { ownerName: 'Edwin Ruiz', phone: '512 555 0199', tags: ['E1'], head: 2, dryRun: true });
  assert.match(out.summary, /Add to December Group: Edwin Ruiz \(new customer\)/);
  assert.match(out.summary, /Bringing 2 head/);
  assert.match(out.summary, /Not in their herd yet: E1\. These are identified when they arrive/);
  assert.match(out.warnings[0], /new customer is made/);
  const saved = await commitFarmWrite(ctx, out.plan, 'k'.repeat(20));
  assert.deepEqual(calls[2].body, { ownerName: 'Edwin Ruiz', phone: '512 555 0199', tags: ['E1'], head: 2, key: 'k'.repeat(20), at: Date.parse('2026-12-01T17:00:00Z') });
  assert.match(saved, /Edwin Ruiz is bringing 2 head to December Group\. Pick which cattle came/);

  assert.match((await action.prepare(ctx, { owner: 'X' })).error, /how many head they are bringing/);
  assert.match((await action.prepare(ctx, { head: 2 })).error, /whose cattle/);
  const refused = farmCtx(() => ({ status: 403, body: { error: 'forbidden' } }));
  assert.match((await action.prepare(refused.ctx, { owner: 'X', head: 1 })).error, /owner or member/);
  await assert.rejects(commitFarmWrite(refused.ctx, out.plan, 'k'.repeat(20)), /owner or member/);
});

test('heats are logged at the farm time given, and nothing-to-do is said plainly', async () => {
  const action = farmActions.find((a) => a.name === 'farm_log_breeding');
  const { ctx, calls } = farmCtx((path, body) => ({ status: 200, body: { ok: true, saved: !body.dryRun, group: 'December Group', logged: ['Y12'], skipped: [], unknown: ['Q1'], when: body.when } }));
  const out = await action.prepare(ctx, { kind: 'heat', tags: ['Y12', 'Q1'], when: '2026-12-11T07:30' });
  assert.equal(calls[0].body.when, '2026-12-11T13:30:00.000Z');
  assert.equal(calls[0].body.standing, true);
  assert.match(out.summary, /December Group: Standing heat at 2026-12-11 07:30 for Y12\./);
  assert.match(out.warnings[0], /Not in December Group: Q1/);
  assert.match(await commitFarmWrite(ctx, out.plan, 'k'.repeat(20)), /Logged heat for Y12/);
  assert.match((await action.prepare(ctx, { kind: 'heat', tags: ['Y12'], when: 'tuesday' })).error, /YYYY-MM-DDTHH:mm/);
  const none = farmCtx(() => ({ status: 200, body: { ok: true, saved: false, group: 'December Group', logged: [], skipped: ['Y12 (already bred or carrying)'], unknown: [] } }));
  assert.match((await action.prepare(none.ctx, { kind: 'bred', tags: ['Y12'] })).error, /Nothing to log\. Skipped: Y12/);
});

test('farm_animal gives a named animal with sire and age', async () => {
  const action = farmActions.find((a) => a.name === 'farm_animal');
  const calls = [];
  const ctx = { async fetchApp(app, path) { calls.push(path); return { status: 200, body: { ok: true, animal: { name: 'Andromeda 6001A', species: 'cattle', sex: 'female', status: 'active', born: '2020-01-01', tags: ['Green 6001A'], registrations: [], sire: { name: 'ZNT Montego Bay', regNumber: '123', onFarm: false }, calves: ['Nova (2026-03-01)'] } } }; } };
  const out = await action.run(ctx, { animal: 'Andromeda' });
  assert.equal(calls[0], '/api/board/v1/animal?animal=Andromeda');
  assert.match(out, /Andromeda 6001A · cattle, female, active/);
  assert.match(out, /Sire: ZNT Montego Bay \(123\) \[not ours\]/);
  assert.match(out, /Dam: not on file/);
  assert.match(out, /years old/);
});

test('farm_sires lists the bulls for a cow, blocked ones with why, and asks when a name is ambiguous', async () => {
  const action = farmActions.find((a) => a.name === 'farm_sires');
  const calls = [];
  const answer = { status: 200, body: {
    ok: true,
    cow: { id: 'A1', name: 'Waller 52', owner: 'Edwin Waller' },
    breed: 'Maine-Anjou',
    pedigreeGaps: ['No sire or dam on file for Waller 52, so kinship can\'t be checked for her.'],
    sires: [
      { name: 'Waller Clean Up', standing: 'unproven', breeds: ['Maine-Anjou'], straws: 4, where: ['Gold tank, canister 6'], theirOwnSemen: true, problems: [], cautions: ['No defect results on file'] },
      { name: 'ZNT Montego Bay', standing: 'pick', breeds: ['Maine-Anjou'], straws: 102, where: ['Willis tank, canister 1'], theirOwnSemen: false, problems: [], cautions: [] },
    ],
    blocked: [{ name: 'Black Hawk 112P', standing: 'blocked', breeds: ['Chianina'], straws: 3, where: [], theirOwnSemen: false, problems: ['Carries PHA'], cautions: [] }],
    moreOnFile: 2,
  } };
  const ctx = { async fetchApp(app, path) { calls.push({ app, path }); return answer; } };
  const out = await action.run(ctx, { cow: 'Waller 52', breed: 'Maine-Anjou' });
  assert.equal(calls[0].path, '/api/board/v1/sires?cow=Waller+52&breed=Maine-Anjou');
  assert.match(out, /Bulls for Waller 52 \(Edwin Waller's\), Maine-Anjou only:/);
  assert.match(out, /- Waller Clean Up: not proven .*their own semen, Maine-Anjou, 4 straws in Gold tank, canister 6\. No defect results on file/);
  assert.match(out, /- ZNT Montego Bay: tested clean, Maine-Anjou, 102 straws/);
  assert.match(out, /Blocked, never to be used for her:\n- Black Hawk 112P: blocked.*Carries PHA/);
  assert.match(out, /2 more bulls on file/);

  answer.status = 409;
  answer.body = { ok: false, error: 'ambiguous', detail: 'More than one cow matches "waller". Name one.', matches: [{ id: 'A1', name: 'Waller 52' }, { id: 'A2', name: 'Waller 61' }] };
  assert.match(await action.run(ctx, { cow: 'waller' }), /Name one\.\n- Waller 52 · id A1\n- Waller 61 · id A2/);
  assert.equal(await action.run(ctx, {}), 'Name the cow.');
});

test('farm_tank, farm_tank_matches and farm_tank_link: the tank, who a bull could be, and a drafted link', async () => {
  const find = (name) => farmActions.find((a) => a.name === name);
  const calls = [];
  const answers = {
    '/api/board/v1/tank?unlinked=1': { bulls: [{ sire: 'Montego Bay', breeds: ['Maine-Anjou'], straws: 29, lines: [{ id: 'S1', straws: 20, where: 'Gold tank, canister 1' }, { id: 'S2', straws: 9 }], partlyLinked: false }], lines: 2, linked: 0, unlinked: 1, breeds: ['Maine-Anjou'] },
    '/api/board/v1/tank/matches?sire=Montego': { catalog: 'searched', notLookedUp: [], bulls: [{ sire: 'Montego Bay', breeds: ['Maine-Anjou'], straws: 29, otherBreeds: ['Montego Bay (Angus)'], matches: [{ source: 'catalog', association: 'Maine-Anjou', regNumber: 'MA400001', name: 'ZNT Montego Bay', breeds: ['Maine-Anjou'], confidence: 'likely', reason: 'Same name apart from a herd prefix.', tests: ['TH free'] }] }] },
    '/api/board/v1/tank/link': { ok: true, saved: false, sire: 'Montego Bay', bull: { id: 'E1', name: 'ZNT Montego Bay', regNumber: 'MA400001' }, lines: [{ id: 'S1', straws: 20 }, { id: 'S2', straws: 9 }], linkedElsewhere: [], created: ['Old Sire (sire)', 'ZNT Montego Bay'], reused: [], suggested: [] },
  };
  const ctx = { now: () => 1000, async fetchApp(app, path, opts) { calls.push({ path, opts }); return { status: 200, body: answers[path] }; } };

  const tank = await find('farm_tank').run(ctx, { unlinked_only: true });
  assert.match(tank, /- Montego Bay: 29 straws \(20 in Gold tank, canister 1; 9\), Maine-Anjou; not linked/);

  const matches = await find('farm_tank_matches').run(ctx, { sire: 'Montego' });
  assert.equal(calls.at(-1).opts.timeoutMs, 20000);
  assert.match(matches, /- likely: ZNT Montego Bay \[catalog, Maine-Anjou MA400001\], Maine-Anjou\. Same name apart from a herd prefix\. Tests: TH free\./);
  assert.match(matches, /Left out, other breeds: Montego Bay \(Angus\)/);
  answers['/api/board/v1/tank/matches?sire=Montego'] = { catalog: 'partial', notLookedUp: [], bulls: [{ sire: 'Montego Bay', breeds: [], straws: 29, otherBreeds: [], matches: [], catalogSearched: false }] };
  const partial = await find('farm_tank_matches').run(ctx, { sire: 'Montego' });
  assert.match(partial, /catalog was slow/);
  assert.match(partial, /Montego Bay \(29 straws\), on file only:/);

  const link = find('farm_tank_link');
  assert.match((await link.prepare(ctx, { sire: 'Montego Bay' })).error, /either id/);
  const draft = await link.prepare(ctx, { sire: 'Montego Bay', association: 'Maine-Anjou', reg_number: 'MA400001' });
  assert.deepEqual(calls.at(-1).opts.body, { sire: 'Montego Bay', association: 'Maine-Anjou', regNumber: 'MA400001', dryRun: true });
  assert.match(draft.summary, /Link 2 straw lines of Montego Bay \(29 straws\) to ZNT Montego Bay \(MA400001\)\.\nBring across from the catalog: Old Sire \(sire\), ZNT Montego Bay\./);

  answers['/api/board/v1/tank/link'] = { ...answers['/api/board/v1/tank/link'], saved: true };
  const done = await commitFarmWrite(ctx, draft.plan, 'draft-key-1');
  assert.deepEqual(calls.at(-1).opts.body, { sire: 'Montego Bay', association: 'Maine-Anjou', regNumber: 'MA400001', key: 'draft-key-1', at: 1000 });
  assert.equal(calls.at(-1).opts.timeoutMs, 20000);
  assert.equal(done, 'Linked 2 straw lines of Montego Bay to ZNT Montego Bay, and brought 2 records across from the catalog.');
});

import { choreListText, dayNumbers } from './actions/farm.mjs';

const CHORE_LIST = {
  date: '2026-12-03',
  repeating: [
    { id: '01ARZ3NDEKTSV4RRFFQ69G5FT1', title: 'Clean troughs', detail: null, repeat: 'weekly', days: [1, 4], when: 'Every Monday, Thursday', timeOfDay: 'evening', weather: null, zone: 'Show Barn', active: true },
    { id: '01ARZ3NDEKTSV4RRFFQ69G5FT2', title: 'Covers on tanks', detail: null, repeat: 'daily', days: [], when: 'Every day', timeOfDay: null, weather: 'freeze_tonight', zone: null, active: false },
  ],
  oneOff: [{ id: '01ARZ3NDEKTSV4RRFFQ69G5FT3', title: 'Fix the gate latch', detail: 'North gate', dueOn: '2026-12-04', timeOfDay: 'morning', zone: null, assignedTo: { id: 'S', name: 'Sam' }, done: false }],
  people: [{ id: 'E', name: 'Eli', role: 'owner' }, { id: 'S', name: 'Sam', role: 'member' }],
  zones: [{ id: 'Z', name: 'Show Barn' }],
};

function choreCtx(answer) {
  const calls = [];
  return {
    calls,
    ctx: {
      tz: 'America/Chicago',
      now: () => Date.parse('2026-12-03T17:00:00Z'),
      async fetchApp(app, path, { method = 'GET', body } = {}) {
        calls.push({ app, path, method, body });
        if (method === 'GET') return { status: 200, body: CHORE_LIST };
        return answer(path, body);
      },
    },
  };
}

test('farm_chore_list reads repeating and one-off chores with ids, people and places', async () => {
  const out = choreListText(CHORE_LIST);
  assert.match(out, /- Clean troughs: Every Monday, Thursday, evening, Show Barn · id 01ARZ3NDEKTSV4RRFFQ69G5FT1/);
  assert.match(out, /- Covers on tanks: Every day, only freeze tonight, PAUSED · id/);
  assert.match(out, /- Fix the gate latch \(North gate\): due 2026-12-04 morning, for Sam · id 01ARZ3NDEKTSV4RRFFQ69G5FT3/);
  assert.match(out, /People a one-off chore can be given to: Eli \(owner\), Sam \(member\)/);
  assert.match(out, /Feed page/);
  const action = farmActions.find((a) => a.name === 'farm_chore_list');
  const { ctx, calls } = choreCtx(() => ({ status: 500 }));
  assert.match(await action.run(ctx), /Repeating chores \(2\)/);
  assert.equal(calls[0].path, '/api/board/v1/chore-list');
});

test('adding a chore drafts from the dry run and saves the same write with the key', async () => {
  const action = farmActions.find((a) => a.name === 'farm_add_chore');
  const one = { kind: 'oneOff', chore: { id: 'X', title: 'Haul hay', detail: null, dueOn: '2026-12-05', timeOfDay: 'midday', zone: 'Show Barn', assignedTo: { name: 'Sam' }, done: false } };
  const { ctx, calls } = choreCtx((path, body) => ({ status: 200, body: { ok: true, saved: !body.dryRun, ...one } }));
  const out = await action.prepare(ctx, { title: 'Haul hay', due_on: '2026-12-05', time_of_day: 'midday', place: 'show barn', assign_to: 'Sam' });
  assert.deepEqual(calls[0].body, { title: 'Haul hay', dueOn: '2026-12-05', timeOfDay: 'midday', zone: 'show barn', assignee: 'Sam', dryRun: true });
  assert.match(out.summary, /Add a one-off chore to GalaxyFarm:\n- Haul hay: due 2026-12-05 midday, Show Barn, for Sam/);
  const saved = await commitFarmWrite(ctx, out.plan, 'k'.repeat(20));
  assert.deepEqual(calls[1].body, { title: 'Haul hay', dueOn: '2026-12-05', timeOfDay: 'midday', zone: 'show barn', assignee: 'Sam', key: 'k'.repeat(20), at: Date.parse('2026-12-03T17:00:00Z') });
  assert.match(saved, /^Added to GalaxyFarm: Haul hay/);

  // Weekday names become numbers; GalaxyFarm's refusal comes back as the reason.
  assert.deepEqual(dayNumbers(['Mon', 'thursday', '6', 0]), [1, 4, 6, 0]);
  const refused = choreCtx(() => ({ status: 409, body: { error: 'refused', detail: 'Say which weekdays (0 is Sunday).' } }));
  assert.equal((await action.prepare(refused.ctx, { title: 'Trim', repeat: 'weekly' })).error, 'Say which weekdays (0 is Sunday).');
  assert.match((await action.prepare(ctx, { title: '' })).error, /title/);
  assert.match((await action.prepare(ctx, { title: 'x', due_on: 'friday' })).error, /YYYY-MM-DD/);
  const forbidden = choreCtx(() => ({ status: 403, body: { error: 'forbidden' } }));
  assert.match((await action.prepare(forbidden.ctx, { title: 'x' })).error, /owner or member/);
});

test('changing a chore sends only what changes, "" clears, and a resend says it is already so', async () => {
  const action = farmActions.find((a) => a.name === 'farm_change_chore');
  const id = '01ARZ3NDEKTSV4RRFFQ69G5FT3';
  const answer = (saved) => ({ ok: true, saved, removed: false, changed: ['day', 'assignee'], kind: 'oneOff', chore: { ...CHORE_LIST.oneOff[0], dueOn: '2026-12-06', assignedTo: null } });
  const { ctx, calls } = choreCtx((path, body) => ({ status: 200, body: answer(!body.dryRun) }));
  const out = await action.prepare(ctx, { id: id.toLowerCase(), due_on: '2026-12-06', assign_to: '' });
  assert.equal(calls[0].path, `/api/board/v1/chore-list/${id}`);
  assert.deepEqual(calls[0].body, { dueOn: '2026-12-06', assignee: null, dryRun: true });
  assert.match(out.summary, /\(day, assignee\)\. It will read:\n- Fix the gate latch \(North gate\): due 2026-12-06 morning/);
  assert.match(await commitFarmWrite(ctx, out.plan, 'k'.repeat(20)), /^Changed in GalaxyFarm/);
  assert.deepEqual(calls[1].body, { dueOn: '2026-12-06', assignee: null });

  const again = choreCtx(() => ({ status: 200, body: answer(false) }));
  assert.match(await commitFarmWrite(again.ctx, out.plan, 'k'.repeat(20)), /^Already that way/);
  assert.match((await action.prepare(ctx, { id })).error, /what to change/);
  assert.match((await action.prepare(ctx, { id: '../../x', title: 'y' })).error, /chore id/);
  const gone = choreCtx(() => ({ status: 404, body: { error: 'not_found' } }));
  assert.match((await action.prepare(gone.ctx, { id, title: 'y' })).error, /isn't on the farm's list/);
});

test('deleting chores drafts each one by title, and an already-deleted one is fine on confirm', async () => {
  const action = farmActions.find((a) => a.name === 'farm_delete_chores');
  const ids = ['01ARZ3NDEKTSV4RRFFQ69G5FT1', '01ARZ3NDEKTSV4RRFFQ69G5FT3'];
  const titles = { [ids[0]]: ['Clean troughs', 'repeating'], [ids[1]]: ['Fix the gate latch', 'oneOff'] };
  let n = 0;
  const { ctx, calls } = choreCtx((path, body) => {
    const id = path.split('/').pop();
    if (!body.dryRun && n++ === 0) return { status: 404, body: { error: 'not_found' } };
    return { status: 200, body: { ok: true, saved: !body.dryRun, removed: true, changed: [], kind: titles[id][1], chore: { title: titles[id][0] } } };
  });
  const out = await action.prepare(ctx, { ids });
  assert.deepEqual(calls.map((c) => c.body), [{ remove: true, dryRun: true }, { remove: true, dryRun: true }]);
  assert.match(out.summary, /- Clean troughs \(repeating\)\n- Fix the gate latch$/);
  assert.match(out.warnings[0], /stops coming round/);
  assert.equal(await commitFarmWrite(ctx, out.plan, 'k'.repeat(20)), 'Deleted from GalaxyFarm: Clean troughs, Fix the gate latch.');
  assert.match((await action.prepare(ctx, { ids: ['nope'] })).error, /chore ids/);
});
