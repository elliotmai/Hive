import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spiral, ringsFor, axialXY, combLayout, boundsOf, cellState, actionOf, glance, ageWords } from './hexModel.js';

const sess = (id, state = 'done', subs = []) => ({ id, state, subs });
const proj = (id, n) => ({ id, sessions: Array.from({ length: n }, (_, i) => sess(`${id}${i}`)) });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('spiral starts in the middle, never repeats and grows ring by ring', () => {
  const s = spiral(19);
  assert.deepEqual(s[0], [0, 0]);
  assert.equal(new Set(s.map((c) => c.join())).size, 19);
  assert.equal(ringsFor(1), 0);
  assert.equal(ringsFor(7), 1);
  assert.equal(ringsFor(8), 2);
  assert.equal(ringsFor(19), 2);
  // ring 1 cells all touch the middle (center distance sqrt(3) cell radii)
  for (const [q, r] of s.slice(1, 7)) assert.ok(Math.abs(dist(axialXY(q, r), { x: 0, y: 0 }) - Math.sqrt(3)) < 1e-9);
});

test('every project cell sits in the middle of its sessions, and no two cells overlap', () => {
  const world = [proj('a', 5), proj('b', 8), proj('c', 0), proj('d', 3), proj('e', 1)];
  const cells = combLayout(world);
  assert.equal(cells.length, 5 + 8 + 0 + 3 + 1 + world.length);
  assert.equal(new Set(cells.map((c) => c.id)).size, cells.length);
  for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) assert.ok(dist(cells[i], cells[j]) > Math.sqrt(3) - 1e-9, `${cells[i].id} touches ${cells[j].id}`);
  for (const p of world) {
    const mid = cells.find((c) => c.id === `p:${p.id}`);
    const kids = cells.filter((c) => c.kind === 'session' && c.projectId === p.id);
    assert.equal(kids.length, p.sessions.length);
    for (const k of kids) assert.ok(dist(mid, k) <= 2 * Math.sqrt(3) + 1e-9, 'a cluster stays together');
  }
  // the first project takes the middle of the whole comb
  assert.deepEqual([cells[0].x, cells[0].y], [0, 0]);
});

test('clusters keep apart by more than one empty cell', () => {
  const cells = combLayout([proj('a', 6), proj('b', 6), proj('c', 6)]);
  const of = (id) => cells.filter((c) => c.projectId === id);
  for (const a of of('a')) for (const b of of('b')) assert.ok(dist(a, b) >= 2 * Math.sqrt(3) - 1e-9);
});

test('layout is stable and an empty world is safe', () => {
  const w = [proj('a', 2), proj('b', 4)];
  assert.deepEqual(combLayout(w), combLayout(w));
  assert.deepEqual(combLayout([]), []);
  const b = boundsOf(combLayout([]));
  assert.ok(b.x1 > b.x0 && b.y1 > b.y0);
});

test('cell state: waiting or asked is needs, a hold is held, running is work', () => {
  assert.equal(cellState(sess('s', 'working')), 'work');
  assert.equal(cellState(sess('s', 'done')), 'done');
  assert.equal(cellState(sess('s', 'waiting')), 'needs');
  assert.equal(cellState(sess('s', 'working'), new Set(['s'])), 'needs');
  assert.equal(cellState(sess('s', 'done', [{ id: 'x' }]), new Set(['x'])), 'needs');
  assert.equal(cellState(sess('s', 'done'), new Set(), new Set(['s'])), 'held');
  assert.equal(cellState(sess('s', 'working'), new Set(['s']), new Set(['s'])), 'needs');
});

test('action words come from the step kind and the tool', () => {
  assert.equal(actionOf({ kind: 'tool', tool: 'Bash' }), 'Running');
  assert.equal(actionOf({ kind: 'tool', tool: 'Read' }), 'Reading');
  assert.equal(actionOf({ kind: 'tool', tool: 'Edit' }), 'Editing');
  assert.equal(actionOf({ kind: 'tool', tool: 'WebFetch' }), 'Searching');
  assert.equal(actionOf({ kind: 'tool', tool: 'Agent' }), 'Delegating');
  assert.equal(actionOf({ kind: 'tool', tool: 'mcp__x__y' }), 'Using a tool');
  assert.equal(actionOf({ kind: 'thought' }), 'Thinking');
  assert.equal(actionOf({ kind: 'text' }), 'Saying');
  assert.equal(actionOf(null), 'Working');
});

test('a glance shows the newest step and goes quiet after five minutes', () => {
  const now = Date.parse('2026-12-22T15:00:00Z');
  const at = (s) => new Date(now - s * 1000).toISOString();
  const fresh = glance({ id: 'r1', kind: 'tool', tool: 'Bash', body: 'npm test', at: at(12) }, null, now);
  assert.deepEqual([fresh.text, fresh.action, fresh.age, fresh.quiet, fresh.key], ['npm test', 'Running', 12, false, 'r1']);
  const old = glance({ id: 'r2', kind: 'tool', tool: 'Bash', body: 'npm test', at: at(301) }, null, now);
  assert.deepEqual([old.action, old.quiet], ['Quiet', true]);
  const none = glance(null, { text: 'Opened a pull request', when: at(90) }, now);
  assert.deepEqual([none.text, none.action, none.age], ['Opened a pull request', 'Working', 90]);
  const blank = glance(null, null, now);
  assert.deepEqual([blank.text, blank.age, blank.quiet], ['Starting up', null, false]);
});

test('age in words', () => {
  assert.equal(ageWords(null), '');
  assert.equal(ageWords(3), 'just now');
  assert.equal(ageWords(42), '42s ago');
  assert.equal(ageWords(420), '7m ago');
  assert.equal(ageWords(7300), '2h ago');
});
