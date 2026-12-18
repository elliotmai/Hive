import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLUMNS, LANES, STAGES, STEPS, dropStatus, laneOf, nextLane, stepOf, funnel, nextUp, perWeek, portalGaps, quiet, stats, toList } from './jobsModel.js';

const app = (id, status, extra = {}) => ({ id, company: `Co ${id}`, title: 'Engineer', status, applied_on: null, updated_at: '2026-12-01T12:00:00Z', ...extra });

test('stats count what is live, sent and heard back', () => {
  const apps = [
    app('a', 'applied', { applied_on: '2026-12-01' }), app('b', 'interview', { applied_on: '2026-11-20' }),
    app('c', 'rejected', { applied_on: '2026-11-10' }), app('d', 'preparing'), app('e', 'offer', { applied_on: '2026-11-01' }),
  ];
  const events = [
    { application_id: 'b', status: 'interview', happened_on: '2026-11-30' },
    { application_id: 'c', status: 'rejected', happened_on: '2026-11-15' },
    { application_id: 'e', status: 'screening', happened_on: '2026-11-04' },
  ];
  const s = stats(apps, events, [{ status: 'new', score: 80 }, { status: 'new', score: 40 }, { status: 'new', score: null }], 70);
  assert.equal(s.live, 4);
  assert.equal(s.sent, 4);
  assert.equal(s.conversations, 2);
  assert.equal(s.offers, 1);
  assert.equal(s.rate, 75);          // interview, rejected, offer of 4 sent
  assert.equal(s.medianWait, 5);     // waits 10, 5, 3 → median 5
  assert.equal(s.newMatches, 1);
});

test('stats on nothing do not divide by zero', () => {
  const s = stats([], [], []);
  assert.equal(s.rate, null);
  assert.equal(s.medianWait, null);
});

test('the funnel counts rejections as applied but not as further along', () => {
  const f = funnel([app('a', 'applied'), app('b', 'interview'), app('c', 'rejected'), app('d', 'offer'), app('e', 'withdrawn')]);
  assert.deepEqual(f.map((x) => x.n), [4, 2, 2, 1]);
});

test('every stage lands in exactly one column', () => {
  const all = COLUMNS.flatMap((c) => c.stages);
  assert.equal(new Set(all).size, all.length);
  assert.equal(all.length, STAGES.length);
});

test('applications per week fill empty weeks with zero', () => {
  const w = perWeek([app('a', 'applied', { applied_on: '2026-12-15' }), app('b', 'applied', { applied_on: '2026-12-02' })], 3, new Date(2026, 11, 16));
  assert.deepEqual(w.map((x) => x.n), [1, 0, 1]); // weeks of Nov 30, Dec 7, Dec 14
});

test('quiet means applied or in review with no news for days', () => {
  const q = quiet([app('a', 'applied', { updated_at: '2026-11-20T00:00:00Z' }), app('b', 'applied', { updated_at: '2026-12-15T00:00:00Z' }), app('c', 'interview', { updated_at: '2026-11-01T00:00:00Z' })], 10, new Date(2026, 11, 16));
  assert.deepEqual(q.map((a) => a.id), ['a']);
});

test('next up puts interviews and offers first, then ready packets, matches, quiet ones', () => {
  const items = nextUp({
    applications: [app('q', 'applied', { updated_at: '2026-11-01T00:00:00Z' }), app('r', 'ready'), app('i', 'interview')],
    listings: [{ status: 'new', score: 90 }, { status: 'new', score: 40 }], profile: { min_score: 70 }, today: new Date(2026, 11, 16),
  });
  assert.deepEqual(items.map((x) => x.kind), ['interview', 'ready', 'matches', 'quiet']);
});

test('lists split on lines, commas and semicolons without repeats', () => {
  assert.deepEqual(toList('Austin, TX\nRemote; austin, TX\n\n Dallas'), ['Austin', 'TX', 'Remote', 'austin', 'Dallas']);
});

test('portal gaps: sent applications at companies with no portal link or login', () => {
  const apps = [app(1, 'applied', { company: 'Acme Inc.' }), app(2, 'interview', { company: 'Beta' }), app(3, 'rejected', { company: 'Gone' }), app(4, 'preparing', { company: 'Draft' }), app(5, 'received', { company: 'Acme Inc.' })];
  const vault = [{ company: 'beta', portal_url: null, username: 'u' }];
  assert.deepEqual(portalGaps(apps, vault), [{ company: 'Acme Inc.', missing: 'login' }, { company: 'Beta', missing: 'link' }]);
  assert.deepEqual(portalGaps(apps, [{ company: 'acme inc', portal_url: 'https://a.test' }, { company: 'BETA', portal_url: 'https://b.test' }]), []);
});

test('every stage sits in exactly one lane', () => {
  for (const s of STAGES) assert.equal(LANES.filter((l) => l.stages.includes(s)).length, 1, s);
});

test('a dropped card gets the right stage', () => {
  assert.equal(dropStatus({ status: 'preparing' }, 'applied'), 'applied');
  assert.equal(dropStatus({ status: 'received' }, 'applied'), null);
  assert.equal(dropStatus({ status: 'applied', packet: { cover_letter: 'x' } }, 'interested'), 'ready');
  assert.equal(dropStatus({ status: 'applied' }, 'interested'), 'preparing');
  assert.equal(dropStatus({ status: 'interview' }, 'finished'), 'rejected');
  assert.equal(dropStatus({ status: 'interview' }, 'nowhere'), null);
});

test('Move goes forward one lane and stops at Offer', () => {
  assert.equal(nextLane('ready').id, 'applied');
  assert.equal(nextLane('screening').id, 'offer');
  assert.equal(nextLane('accepted'), null);
  assert.equal(nextLane('rejected'), null);
  assert.equal(laneOf('withdrawn'), 'finished');
});

test('stages map to stepper steps', () => {
  assert.equal(stepOf('received'), 2);
  assert.equal(stepOf('screening'), 3);
  assert.equal(stepOf('rejected'), -1);
  assert.equal(STEPS[stepOf('ready')].status, 'ready');
});
