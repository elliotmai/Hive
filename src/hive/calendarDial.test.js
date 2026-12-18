import { test } from 'node:test';
import assert from 'node:assert/strict';
import { angleOf, arcPath, centerOf, daylight, dialArcs, minuteAt, untilLabel } from './calendarDial.js';
import { fetchRange } from './calendarModel.js';

const ev = (title, start, end, extra = {}) => ({ key: title, title, start, end, allDay: false, owner: '', ...extra });

test('midnight is at the top and the day runs clockwise', () => {
  assert.equal(angleOf(0), 0);
  assert.equal(angleOf(360), 90); // 6 AM, right
  assert.equal(angleOf(720), 180); // noon, bottom
  assert.equal(angleOf(1080), 270); // 6 PM, left
  assert.equal(minuteAt(100, 0, 100, 100), 0);
  assert.equal(minuteAt(200, 100, 100, 100), 360);
  assert.equal(minuteAt(100, 200, 100, 100), 720);
  assert.equal(minuteAt(0, 100, 100, 100), 1080);
});

test('overlapping events move to inner lanes; past three they share the last', () => {
  const day = new Date(2026, 11, 18);
  const arcs = dialArcs([
    ev('a', '2026-12-18T09:00:00', '2026-12-18T11:00:00'),
    ev('b', '2026-12-18T09:30:00', '2026-12-18T10:00:00'),
    ev('c', '2026-12-18T09:45:00', '2026-12-18T10:30:00'),
    ev('d', '2026-12-18T09:50:00', '2026-12-18T10:15:00'),
    ev('e', '2026-12-18T14:00:00', '2026-12-18T15:00:00'),
  ], day);
  const by = Object.fromEntries(arcs.map((x) => [x.event.title, x]));
  assert.equal(by.a.lane, 0);
  assert.equal(by.b.lane, 1);
  assert.equal(by.c.lane, 2);
  assert.equal(by.d.lane, 2);
  assert.equal(by.d.crowded, true);
  assert.equal(by.e.lane, 0);
  assert.equal(by.a.a0, angleOf(540));
});

test('an event crossing midnight is clipped to the day', () => {
  const arcs = dialArcs([ev('late', '2026-12-18T23:00:00', '2026-12-19T01:00:00')], new Date(2026, 11, 18));
  assert.equal(arcs[0].start, 1380);
  assert.equal(arcs[0].end, 1440);
});

test('arc paths are well formed and use the big-arc flag past half a turn', () => {
  assert.match(arcPath(100, 100, 50, 60, 0, 90), /^M100 40A60 60 0 0 1 160 100L150 100A50 50 0 0 0 100 50Z$/);
  assert.match(arcPath(100, 100, 50, 60, 0, 200), /A60 60 0 1 1/);
});

test('the middle of the dial says what is now, next, or done', () => {
  const day = new Date(2026, 11, 18);
  const list = [
    ev('Vet', '2026-12-18T11:00:00', '2026-12-18T12:00:00'),
    ev('Pickup', '2026-12-18T14:30:00', '2026-12-18T15:00:00'),
    { key: 'b', title: 'Birthday', allDay: true, start: '2026-12-18', end: '2026-12-19' },
  ];
  assert.deepEqual(centerOf(list, day, new Date(2026, 11, 18, 11, 30)).event.title, 'Vet');
  assert.equal(centerOf(list, day, new Date(2026, 11, 18, 11, 30)).kind, 'now');
  const next = centerOf(list, day, new Date(2026, 11, 18, 13, 10));
  assert.equal(next.kind, 'next');
  assert.equal(next.in, '1 h 20 m');
  assert.equal(next.count, 3);
  assert.equal(centerOf(list, day, new Date(2026, 11, 18, 20)).kind, 'done');
  const other = centerOf(list, day, new Date(2026, 11, 17, 9));
  assert.equal(other.kind, 'day');
  assert.equal(other.event.title, 'Vet');
});

test('until labels read naturally', () => {
  assert.equal(untilLabel(45 * 6e4), '45 m');
  assert.equal(untilLabel(120 * 6e4), '2 h');
  assert.equal(untilLabel(80 * 6e4), '1 h 20 m');
});

test('daylight is roughly right and day is shorter in December than June', () => {
  const dec = daylight(new Date(2026, 11, 18), 30, -97.7);
  const jun = daylight(new Date(2026, 5, 18), 30, -97.7);
  assert.ok(dec.set - dec.rise < jun.set - jun.rise);
  assert.ok(dec.rise < dec.set);
  assert.equal(daylight(new Date(2026, 11, 18), 80, 0), null); // polar night
});

test('the day view fetches its whole week', () => {
  const r = fetchRange('day', new Date(2026, 11, 18));
  assert.equal(r.from, '2026-12-13');
  assert.equal(r.to, '2026-12-20');
});
