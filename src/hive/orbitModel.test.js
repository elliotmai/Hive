import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orbitWorld, stateAt, spans, placements, dayBuckets, projectTokens, projectDecisions, projectFacts, MAX_MOONS } from './orbitModel.js';

const NOW = Date.parse('2026-12-18T18:00:00Z');
const at = (min) => new Date(NOW - min * 60_000).toISOString();

const nodes = [
  { id: 'r1', key: 'repo:elliotmai/hive', kind: 'repo', title: 'elliotmai/hive', status: 'working', last_seen_at: at(1) },
  { id: 'r2', key: 'repo:elliotmai/GalaxyFarm', kind: 'repo', title: 'elliotmai/GalaxyFarm', status: 'idle', last_seen_at: at(300) },
  { id: 'r3', key: 'repo:elliotmai/LearnLeaf-Organizer', kind: 'repo', title: 'elliotmai/LearnLeaf-Organizer', status: 'idle', last_seen_at: at(60 * 24 * 5) },
  { id: 's1', key: 'session:1', kind: 'session', title: 'Orbit build', parent_id: 'r1', status: 'working', last_seen_at: at(1) },
  { id: 's2', key: 'session:2', kind: 'session', title: 'Herd cleanup', parent_id: 'r2', status: 'waiting', last_seen_at: at(40) },
  { id: 's3', key: 'session:3', kind: 'session', title: 'Old fix', parent_id: 'r2', status: 'done', last_seen_at: at(600) },
  { id: 's4', key: 'session:4', kind: 'session', title: 'Ancient', parent_id: 'r3', status: 'done', last_seen_at: at(60 * 24 * 5) },
  { id: 'a1', key: 'subagent:1', kind: 'subagent', title: 'Explore', parent_id: 's1', status: 'done', last_seen_at: at(3) },
];
const events = [
  { id: 1, node_id: 's1', at: at(50), type: 'start', tokens: 100 },
  { id: 2, node_id: 's1', at: at(1), type: 'update', summary: 'Drawing moons', tokens: 900 },
  { id: 3, node_id: 's2', at: at(120), type: 'start', tokens: 50 },
  { id: 4, node_id: 's2', at: at(40), type: 'decision', summary: 'Ask before deleting a farm record', tokens: 70 },
  { id: 5, node_id: 's3', at: at(700), type: 'start' },
  { id: 6, node_id: 's3', at: at(600), type: 'done' },
  { id: 7, node_id: 'a1', at: at(3), type: 'subagent_stop' },
  { id: 8, node_id: 's4', at: at(60 * 24 * 5), type: 'done' },
];
const needs = [{ node: nodes[4], planet: nodes[1], line: 'Okay to delete the duplicate?' }];

test('live: needs and working projects ride the inner ring, today the middle, quiet the outer', () => {
  const w = orbitWorld(nodes, events, { now: NOW, needs });
  const by = Object.fromEntries(w.map((p) => [p.id, p]));
  assert.equal(by.r1.ring, 0, 'working');
  assert.equal(by.r2.ring, 0, 'needs you');
  assert.equal(by.r3.ring, 2, 'nothing in the last day');
  assert.equal(by.r2.needs.length, 1);
  assert.deepEqual(by.r2.sessions.map((s) => [s.id, s.state]), [['s2', 'waiting'], ['s3', 'done']]);
  assert.deepEqual(by.r3.sessions, [], 'a session older than a day is not a moon');
  assert.equal(by.r1.sessions[0].last.summary, 'Drawing moons');
  assert.deepEqual(by.r1.sessions[0].subs.map((s) => s.id), ['a1']);
  assert.equal(by.r1.name, 'hive');
});

test('replay: a session was working if it reported shortly before the moment, needs do not glow', () => {
  const tenHoursAgo = NOW - 600 * 60_000 + 5 * 60_000; // five minutes after Old fix finished
  const w = orbitWorld(nodes, events, { now: NOW, at: tenHoursAgo, needs });
  const by = Object.fromEntries(w.map((p) => [p.id, p]));
  assert.deepEqual(by.r2.sessions.map((s) => [s.id, s.state]), [['s3', 'working']]);
  assert.equal(by.r2.needs.length, 0, 'asks only show live');
  assert.equal(by.r1.sessions.length, 0, 'Orbit build had not started');
  const later = orbitWorld(nodes, events, { now: NOW, at: NOW - 25 * 60_000, needs });
  assert.equal(Object.fromEntries(later.map((p) => [p.id, p])).r1.sessions[0].state, 'done', 'quiet for 20+ minutes at that moment');
});

test('stateAt: not started, live statuses, and out of the window', () => {
  const sp = spans(events);
  assert.equal(stateAt(nodes[3], sp.get('s1'), NOW - 120 * 60_000, NOW), 'none');
  assert.equal(stateAt(nodes[3], sp.get('s1'), NOW, NOW), 'working');
  assert.equal(stateAt(nodes[6], sp.get('s4'), NOW, NOW), 'none');
});

test('moons are capped and the rest counted', () => {
  const many = Array.from({ length: MAX_MOONS + 3 }, (_, i) => ({ id: `m${i}`, kind: 'session', title: `S${i}`, parent_id: 'r1', status: 'done', last_seen_at: at(i + 2) }));
  const w = orbitWorld([nodes[0], ...many], [], { now: NOW });
  assert.equal(w[0].sessions.length, MAX_MOONS);
  assert.equal(w[0].more, 3);
});

test('placements spread a ring evenly and stay put when another ring changes', () => {
  const w = orbitWorld(nodes, events, { now: NOW, needs });
  const a = placements(w);
  const ring0 = w.filter((p) => p.ring === 0).map((p) => a.get(p.id));
  assert.equal(Math.round(Math.abs(ring0[0] - ring0[1]) / Math.PI * 100) / 100, 1, 'two planets sit opposite');
  const b = placements(w.filter((p) => p.ring !== 2));
  assert.equal(a.get('r1'), b.get('r1'));
});

test('day buckets, tokens, decisions and facts per project', () => {
  const b = dayBuckets(events, NOW);
  assert.equal(b.length, 48);
  assert.equal(b.reduce((x, y) => x + y, 0), 7, 'the five-day-old event is out');
  assert.equal(b[47], 2, 'the last half hour');
  const w = orbitWorld(nodes, events, { now: NOW, needs });
  const hive = w.find((p) => p.id === 'r1');
  const tok = projectTokens(hive, events, NOW);
  assert.equal(tok.length, 7);
  assert.equal(tok.at(-1).tokens, 1000);
  const farm = w.find((p) => p.id === 'r2');
  assert.deepEqual(projectDecisions(farm, events).map((e) => e.id), [4]);
  const facts = [{ id: 1, subject: 'hive.brain.store', status: 'current' }, { id: 2, subject: 'hive.old', status: 'superseded' }, { id: 3, subject: 'galaxyfarm.tags', status: 'current' }];
  assert.deepEqual(projectFacts(hive, facts).map((k) => k.id), [1]);
  assert.deepEqual(projectFacts(farm, facts).map((k) => k.id), [3]);
});
