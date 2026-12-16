import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveSessions, streamOf, lastStep, mergeStream, withGaps, span, QUIET_MS } from './liveModel.js';

const now = Date.parse('2026-12-16T18:00:00Z');
const ago = (ms) => new Date(now - ms).toISOString();
const node = (id, o = {}) => ({ id, key: `session:${id}`, kind: 'session', title: `Thread ${id}`, owner_id: 'me', status: 'working', attrs: {}, last_seen_at: ago(60_000), ...o });

test('liveSessions: my sessions only, running first, a thread and its twin are one', () => {
  const nodes = [
    node('a', { status: 'idle', last_seen_at: ago(60_000) }),
    node('b', { attrs: { url: 'https://claude.ai/code/project/x?thread=1' }, last_seen_at: ago(120_000) }),
    node('c', { attrs: { url: 'https://claude.ai/code/project/x?thread=1' }, last_seen_at: ago(30_000), kind: 'session' }),
    node('d', { owner_id: 'someone' }),
    node('e', { last_seen_at: ago(30 * 3_600_000) }),
    node('f', { kind: 'chat' }),
  ];
  const out = liveSessions(nodes, [], 'me', now);
  assert.deepEqual(out.map((s) => s.id), ['c', 'a']);
  assert.deepEqual(out[0].ids.sort(), ['b', 'c']);
  assert.equal(out[0].running, true);
  assert.equal(liveSessions(nodes, [], null, now).length, 0);
});

test('liveSessions: working with no word for a while reads as quiet', () => {
  const [s] = liveSessions([node('a', { last_seen_at: ago(QUIET_MS + 1000) })], [], 'me', now);
  assert.equal(s.quiet, true);
  const [t] = liveSessions([node('a')], [], 'me', now);
  assert.equal(t.quiet, false);
});

test('stream rows: per session, oldest first, merged by id, newest step found', () => {
  const rows = [{ id: 3, node_id: 'a', body: 'c' }, { id: 1, node_id: 'a', body: 'a' }, { id: 2, node_id: 'b', body: 'b' }];
  assert.deepEqual(streamOf(rows, ['a']).map((r) => r.id), [1, 3]);
  assert.equal(lastStep(rows, ['a', 'b']).id, 3);
  assert.equal(lastStep(rows, ['z']), null);
  assert.deepEqual(mergeStream(rows, [{ id: 2, node_id: 'b', body: 'B' }, { id: 4, node_id: 'a', body: 'd' }]).map((r) => r.id), [1, 2, 3, 4]);
  assert.equal(mergeStream(rows, []), rows);
});

test('withGaps marks long pauses only; span reads them', () => {
  const rows = [{ id: 1, at: ago(100_000) }, { id: 2, at: ago(95_000) }, { id: 3, at: ago(30_000) }];
  assert.deepEqual(withGaps(rows).map((r) => r.gap), [0, 0, 65]);
  assert.equal(span(45), '45s');
  assert.equal(span(65), '1m');
  assert.equal(span(3900), '1h 5m');
});
