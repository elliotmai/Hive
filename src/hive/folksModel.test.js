import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  daysBetween, filterPeople, folksEvents, gapLabel, initials, milestone, nextOccurrence, pingsFor, reachOuts, todayIn, upcoming, weekOf,
} from './folksModel.js';

const people = [
  { id: 'p1', name: 'Mark Waller', relationship: 'friend', reach_every_days: 60, last_talked: '2026-09-01', archived: false },
  { id: 'p2', name: 'Grandma June', relationship: 'family', reach_every_days: 30, last_talked: null, created_at: '2026-10-01T00:00:00Z', archived: false },
  { id: 'p3', name: 'Old Boss', relationship: '', reach_every_days: null, last_talked: null, archived: true },
];
const dates = [
  { id: 'd1', person_id: 'p1', kind: 'birthday', label: '', month: 12, day: 13, year: 1986 },
  { id: 'd2', person_id: 'p2', kind: 'birthday', label: '', month: 12, day: 7, year: null },
  { id: 'd3', person_id: 'p3', kind: 'birthday', label: '', month: 12, day: 8, year: null },
  { id: 'd4', person_id: 'p1', kind: 'anniversary', label: '', month: 2, day: 29, year: 2010 },
];

test('days between and today in a zone', () => {
  assert.equal(daysBetween('2026-12-06', '2026-12-13'), 7);
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
  assert.equal(todayIn('America/Chicago', new Date('2026-12-06T03:00:00Z')), '2026-12-05');
});

test('next occurrence wraps the year and handles Feb 29', () => {
  assert.deepEqual(nextOccurrence({ month: 12, day: 6 }, '2026-12-06'), { date: '2026-12-06', days: 0, year: 2026 });
  assert.equal(nextOccurrence({ month: 1, day: 2 }, '2026-12-06').date, '2027-01-02');
  assert.equal(nextOccurrence({ month: 2, day: 29 }, '2026-12-06').date, '2027-02-28');
  assert.equal(nextOccurrence({ month: 2, day: 29 }, '2027-12-06').date, '2028-02-29');
});

test('milestones', () => {
  assert.equal(milestone({ kind: 'birthday', year: 1986 }, 2026), 'turning 40');
  assert.equal(milestone({ kind: 'anniversary', year: 2010 }, 2027), '17 years');
  assert.equal(milestone({ kind: 'birthday', year: null }, 2026), '');
});

test('upcoming skips archived people, sorts soonest first', () => {
  const u = upcoming(people, dates, '2026-12-06', 30);
  assert.deepEqual(u.map((d) => [d.id, d.days]), [['d2', 1], ['d1', 7]]);
  assert.equal(u[1].note, 'turning 40');
});

test('reach-outs: overdue only, never-talked counts from when you added them', () => {
  const r = reachOuts(people, '2026-12-06');
  assert.deepEqual(r.map((x) => x.person.id), ['p2', 'p1']);
  assert.equal(r[1].since, 96);
});

test('gap labels', () => {
  assert.equal(gapLabel(1), '1 day');
  assert.equal(gapLabel(21), '3 weeks');
  assert.equal(gapLabel(150), '5 months');
  assert.equal(gapLabel(400), 'a year');
});

test('search and initials', () => {
  assert.deepEqual(filterPeople(people, { query: 'FAMILY' }).map((p) => p.id), ['p2']);
  assert.deepEqual(filterPeople(people, { archived: true }).map((p) => p.id), ['p3']);
  assert.equal(initials('Mark Waller'), 'MW');
  assert.equal(initials('Cher'), 'C');
});

test('pings: 7 and 1 days ahead, counts gift ideas without naming them, once per key', () => {
  const gifts = [{ person_id: 'p1', status: 'idea', title: 'Secret boots' }, { person_id: 'p1', status: 'given', title: 'x' }];
  const p = pingsFor({ people, dates, gifts }, '2026-12-06');
  assert.equal(p.length, 2);
  const mark = p.find((x) => x.key.startsWith('date:d1'));
  assert.match(mark.message, /Mark Waller's birthday is in 7 days \(turning 40\)\. You saved 1 gift idea\./);
  assert.ok(!JSON.stringify(p).includes('boots'));
  assert.match(p.find((x) => x.key.startsWith('date:d2')).message, /birthday is tomorrow/);
  assert.deepEqual(pingsFor({ people, dates, gifts }, '2026-12-06').map((x) => x.key), p.map((x) => x.key));
});

test('Monday gets one gentle reach-out note, other days none', () => {
  assert.equal(weekOf('2026-12-06'), '2026-11-30');
  const mon = pingsFor({ people, dates: [], gifts: [] }, '2026-12-07');
  assert.equal(mon.length, 1);
  assert.equal(mon[0].key, 'reach:2026-12-07');
  assert.match(mon[0].message, /Grandma June \(\d+ (weeks|months)\)/);
  assert.equal(pingsFor({ people, dates: [], gifts: [] }, '2026-12-08').length, 0);
});

test('calendar events: all-day, read-only, in range, skipping archived people', () => {
  const ev = folksEvents(people, dates, '2026-12-01', '2026-12-10');
  assert.deepEqual(ev.map((e) => [e.title, e.start, e.end]), [["Grandma June's birthday", '2026-12-07', '2026-12-08']]);
  assert.equal(ev[0].canWrite, false);
  assert.equal(ev[0].accountId, 'folks');
  const wide = folksEvents(people, dates, '2026-12-01', '2027-03-01');
  assert.deepEqual(wide.map((e) => e.start), ['2026-12-07', '2026-12-13', '2027-02-28']);
  assert.equal(wide[1].title, "Mark Waller's birthday (turning 40)");
});

test('sky layout: closer is more recent, rings, soon, and a cap', async () => {
  const { skyLayout, skyFocus, nextLine } = await import('./folksModel.js');
  const ps = [
    { id: 'a', name: 'Ann', last_talked: '2026-12-05', archived: false },
    { id: 'b', name: 'Bo', last_talked: '2026-11-20', archived: false },
    { id: 'c', name: 'Cy', last_talked: null, archived: false },
    { id: 'z', name: 'Zed', last_talked: '2026-12-06', archived: true },
  ];
  const ds = [{ id: 'd', person_id: 'c', kind: 'birthday', label: '', month: 12, day: 7, year: 1948 }];
  const { stars, hidden } = skyLayout(ps, ds, '2026-12-06');
  assert.equal(hidden, 0);
  assert.equal(stars.length, 3);
  const by = Object.fromEntries(stars.map((s) => [s.person.id, s]));
  assert.equal(by.a.ring, 0);
  assert.equal(by.b.ring, 1);
  assert.equal(by.c.ring, 3);
  assert.ok(by.a.radius < by.b.radius && by.b.radius < by.c.radius);
  assert.equal(by.c.soon, true);
  assert.equal(by.a.soon, false);
  for (const s of stars) assert.ok(Math.hypot(s.x, s.y) <= 0.93);
  assert.equal(skyFocus(stars), 'c');
  assert.equal(nextLine(by.c.next), 'Birthday tomorrow, turning 78');
  const many = Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, last_talked: '2026-12-01', archived: false }));
  const capped = skyLayout(many, [], '2026-12-06', { max: 36 });
  assert.ok(capped.stars.length >= 5 && capped.stars.length < 12, 'the inner ring holds only a few');
  assert.equal(capped.stars.length + capped.hidden, 50);
  const spread = Array.from({ length: 60 }, (_, i) => ({ id: `q${i}`, name: `Q${i}`, last_talked: i % 4 === 3 ? null : `2026-${String(12 - (i % 4) * 2).padStart(2, '0')}-01`, archived: false }));
  const big = skyLayout(spread, [], '2026-12-06', { max: 36 });
  assert.ok(big.stars.length <= 36);
  assert.equal(big.stars.length + big.hidden, 60);
  for (const a of big.stars) for (const b of big.stars) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) * 165 >= 45.9, 'stars never overlap');
  assert.equal(skyFocus([]), null);
});
