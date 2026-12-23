import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sensorRows, combinedList, focusTasks, nextEvent, notePreview, spendBar, todayAgenda, untilLabel, widgetNotes } from './widgetModel.js';

const NOW = new Date(2026, 11, 5, 10, 0);
const at = (h, m = 0, d = 5) => new Date(2026, 11, d, h, m).toISOString();

test('focus tasks: late, then today, then this week; done tasks are left out', () => {
  const t = [
    { id: 1, title: 'a', due: '2026-12-08' }, { id: 2, title: 'b', due: '2026-12-05' }, { id: 3, title: 'c', due: '2026-12-01' },
    { id: 4, title: 'd', due: null }, { id: 5, title: 'e', due: '2026-12-05', done: true }, { id: 6, title: 'f', due: '2027-02-01' },
  ];
  const f = focusTasks(t, '2026-12-05');
  assert.deepEqual(f.list.map((x) => x.id), [3, 2, 1]);
  assert.equal(f.late.length, 1); assert.equal(f.today.length, 1); assert.equal(f.rest, 2); assert.equal(f.open, 5);
});

test('today agenda drops finished events and puts all-day first', () => {
  const ev = [
    { id: 'a', title: 'done', start: at(8), end: at(9) },
    { id: 'b', title: 'now', start: at(9, 30), end: at(10, 30) },
    { id: 'c', title: 'later', start: at(15), end: at(16) },
    { id: 'd', title: 'all day', allDay: true, start: '2026-12-05', end: '2026-12-06' },
    { id: 'e', title: 'tomorrow', start: at(9, 0, 6), end: at(10, 0, 6) },
  ];
  assert.deepEqual(todayAgenda(ev, NOW).map((e) => e.id), ['d', 'b', 'c']);
});

test('next event is the one on now or starting next, never an all-day one', () => {
  const ev = [{ id: 'd', allDay: true, start: '2026-12-05', end: '2026-12-06' }, { id: 'c', start: at(10, 40), end: at(11) }, { id: 'b', start: at(9, 30), end: at(10, 30) }];
  const n = nextEvent(ev, NOW);
  assert.equal(n.event.id, 'b'); assert.equal(n.now, true);
  assert.equal(nextEvent([ev[1]], NOW).mins, 40);
  assert.equal(nextEvent([], NOW), null);
});

test('until labels', () => {
  assert.equal(untilLabel(0, at(10), NOW), 'Now');
  assert.equal(untilLabel(20, at(10, 20), NOW), 'in 20 min');
  assert.equal(untilLabel(90, at(11, 30), NOW), 'in 1.5 hr');
  assert.equal(untilLabel(120, at(12), NOW), 'in 2 hr');
  assert.equal(untilLabel(24 * 60, at(10, 0, 6), NOW), 'Tomorrow');
});

test('note preview, order and archive', () => {
  assert.equal(notePreview({ body: '- [x] eggs\n- [ ] hay' }), '1 of 2 done');
  assert.equal(notePreview({ body: '\nCall Dad about the trailer\nmore' }), 'Call Dad about the trailer');
  const n = [{ id: 1, pinned: false, updated_at: '2026-12-05' }, { id: 2, pinned: true, updated_at: '2026-12-01' }, { id: 3, archived: true, pinned: true, updated_at: '2026-12-05' }];
  assert.deepEqual(widgetNotes(n).map((x) => x.id), [2, 1]);
});

test('spend bar', () => {
  assert.equal(spendBar(null), null);
  const s = spendBar({ today: 0.75, target: 1.5, cap: 5 });
  assert.equal(s.pct, 50); assert.equal(s.label, '$0.75 of $1.50'); assert.equal(s.over, false);
  assert.equal(spendBar({ today: 2, target: 1.5, cap: 5 }).over, true);
});

test('combined list: late first, then today (chores, tasks, school), finished last', () => {
  const rows = combinedList({
    today: '2026-12-05',
    tasks: [{ id: 1, title: 'Order hay', due: '2026-12-05' }, { id: 2, title: 'Vet call', due: '2026-12-03' }],
    chores: [{ id: 'c1', title: 'Feed heifers', done: false }, { id: 'c2', title: 'Eggs', done: true }],
    school: [{ key: 'k1', name: 'Essay draft', n: 0, time: '5 PM' }, { key: 'k2', name: 'Quiz', n: -1 }, { key: 'k3', name: 'Far off', n: 30 }, { key: 'k4', name: 'Done thing', n: 0 }],
    schoolDone: ['k4'],
  });
  assert.deepEqual(rows.map((r) => r.title), ['Vet call', 'Quiz', 'Feed heifers', 'Order hay', 'Essay draft', 'Eggs', 'Done thing']);
  assert.equal(rows[0].sub, 'Task, 2 days late');
  assert.equal(rows[1].sub, 'School, yesterday');
  assert.equal(rows[4].sub, 'School, 5 PM');
  assert.equal(rows.find((r) => r.title === 'Far off'), undefined);
});

test('house sensors: Fahrenheit, switched-off and impossible readings left out, quiet when stale', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const live = { unix_timestamp: now / 1000 - 5 * 60, timestamp: 'x', pool_temp: 25, attic: -200, off_one: 20, outside_temp: 5, count: 3 };
  const cfg = { pool_temp: { displayName: 'Pool' }, off_one: { alive: false } };
  const r = sensorRows(live, cfg, now);
  assert.deepEqual(r.rows.map((x) => [x.name, x.f]), [['Pool', 77]]);
  assert.equal(r.quiet, false); assert.equal(r.mins, 5);
  assert.equal(sensorRows({ ...live, unix_timestamp: now / 1000 - 3 * 3600 }, cfg, now).quiet, true);
  assert.deepEqual(sensorRows(null), { rows: [], quiet: true, mins: null });
});

test('combined list: Google Tasks join once, tickable by key, skipping ones Hive Tasks already holds', () => {
  const rows = combinedList({
    today: '2026-12-05',
    tasks: [{ id: 1, title: 'Order hay', due: '2026-12-05' }],
    google: [{ id: 'a', list: 'L', title: 'order hay', due: '2026-12-05' }, { id: 'b', list: 'L', title: 'Call vet', due: '2026-12-04' }, { id: 'c', list: 'L', title: 'No date' }],
    googleDone: ['g:L:b'],
  });
  assert.deepEqual(rows.map((r) => [r.title, r.kind, r.done]), [['Order hay', 'task', false], ['Call vet', 'google', true]]);
});
