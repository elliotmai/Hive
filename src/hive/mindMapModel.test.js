import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMap, defaultCollapsed, visible, neighbors, trailSteps, clusterNames } from './mindMapModel.js';
import { claudeNotes, graphInfo, mindInfo, streamLines } from './workshopModel.js';

const entry = (slug, date, text) => ({ slug, date, text, sources: [], id: `${slug}${date}` });
const studies = [
  { slug: 'cicadas', name: 'Periodical cicadas', level: 48, why: 'Prime numbers hiding in a bug.', known: 'k', next: 'n', category: 'Science', sub: 'Nature', updated: '2026-12-05', entries: [entry('cicadas', '2026-12-04', 'A long note that must stay whole. '.repeat(40)), entry('cicadas', '2026-12-05', 'second')], topics: [] },
  { slug: 'primes', name: 'Prime numbers', level: 20, why: '', known: '', next: '', category: 'Science', sub: 'Math', updated: '2026-12-03', entries: [entry('primes', '2026-12-03', 'p')] },
];
const mind = { wants: [
  { id: 'w1', text: 'Find out if prime cycles were ever checked against field data', kind: 'study', p: 70, days: 2, why: 'It would settle a story I keep repeating.', status: 'active', trail: [], note: '' },
  { id: 'w2', text: 'A sign-in for the weather station', kind: 'ask', p: 55, days: 1, why: 'Only Eli can do it.', status: 'active', trail: [], ask: { type: 'do', ask: 'a', blocked: 'b', status: 'open' } },
] };
const t0 = Date.parse('2026-12-04T12:00:00Z');
const graph = { moods: [{ id: 'mood:1', word: 'bright', why: 'The study landed.', at: t0 + 5e6, valence: 40, arousal: 30 }], edges: [
  { id: 'e1', a: 'interest:primes', b: 'interest:cicadas', kind: 'connects', why: 'The cycles are prime.', at: t0 },
  { id: 'e2', a: 'note:cicadas:2026-12-04', b: 'want:w1', kind: 'led_to', why: 'The note raised the field data question.', at: t0 + 1e6 },
  { id: 'e3', a: 'want:w1', b: 'mood:1', kind: 'felt', why: 'Progress felt good.', at: t0 + 2e6 },
  { id: 'e4', a: 'want:w1', b: 'idea:gone', kind: 'spawned', why: 'its end does not exist', at: t0 },
] };
const ideas = [{ key: 'cicada-map', title: 'A map of brood emergence years', pitch: 'p', status: 'brainstorming', created_at: '2026-12-05T10:00:00Z' }];

test('every kind of thing becomes a node, with Wren’s links and the plain structure, and a link to nothing is dropped', () => {
  const map = buildMap({ studies, mind, ideas, graph, now: t0 + 86400000 });
  const kinds = new Set(map.nodes.map((n) => n.kind));
  for (const k of ['interest', 'note', 'want', 'ask', 'idea', 'mood']) assert.ok(kinds.has(k), k);
  assert.equal(map.byId.get('want:w2').kind, 'ask');
  assert.equal(map.byId.get('want:w1').p, 70);
  assert.equal(map.trail.length, 3);                                       // e4 points at nothing
  assert.ok(map.edges.some((e) => e.structural && e.a === 'note:cicadas:2026-12-04' && e.b === 'interest:cicadas'));
  assert.equal(map.byId.get('note:cicadas:2026-12-04').text.length, studies[0].entries[0].text.length, 'a note is kept whole');
  assert.equal(map.byId.get('interest:cicadas').cluster, 'Science / Nature');
});

test('the trail is Wren’s own links in time order, and neighbors say what led where', () => {
  const map = buildMap({ studies, mind, ideas, graph });
  assert.deepEqual(trailSteps(map).map((s) => s.id), ['e1', 'e2', 'e3']);
  assert.deepEqual(neighbors(map, 'want:w1').from.map((e) => e.id), ['e2']);
  assert.deepEqual(neighbors(map, 'want:w1').to.map((e) => e.id), ['e3']);
});

test('collapsing folds a cluster into one node, merges and hides edges, and expands back', () => {
  const map = buildMap({ studies, mind, ideas, graph });
  const open = visible(map);
  const folded = visible(map, { collapsed: new Set(['Science / Nature']) });
  assert.ok(folded.nodes.find((n) => n.id === 'cl:Science / Nature' && n.count === 3));   // the interest and its two notes
  assert.ok(!folded.nodes.some((n) => n.id === 'interest:cicadas'));
  assert.ok(folded.edges.some((e) => e.a === 'cl:Science / Nature' || e.b === 'cl:Science / Nature'));
  assert.ok(!folded.edges.some((e) => e.a === e.b));
  assert.ok(open.nodes.length > folded.nodes.length);
  assert.equal(visible(map, { kinds: new Set(['interest']) }).nodes.every((n) => n.kind === 'interest'), true);
});

test('walking the trail in time shows only what existed by then', () => {
  const map = buildMap({ studies, mind, ideas, graph, now: t0 + 86400000 });
  const early = visible(map, { until: t0 + 1e6 + 1, structure: false });
  assert.ok(early.edges.some((e) => e.edgeId === 'e2')); assert.ok(!early.edges.some((e) => e.edgeId === 'e3'));
  assert.ok(!early.nodes.some((n) => n.id === 'mood:1'));
});

test('a big map starts folded except around the newest thing; a small one starts open', () => {
  assert.equal(defaultCollapsed(buildMap({ studies, mind, ideas, graph })).size, 0);
  const many = Array.from({ length: 70 }, (_, i) => ({ slug: `s${i}`, name: `S ${i}`, level: 1, category: i % 2 ? 'Tech' : 'Science', sub: i % 2 ? '' : 'Nature', updated: '2026-12-01', entries: [] }));
  const big = buildMap({ studies: many, mind: null, ideas: [], graph: { edges: [], moods: [] } });
  const shut = defaultCollapsed(big);
  assert.equal(shut.size, 1); assert.ok(clusterNames(big).includes('Tech'));
});

test('the graph facts are read whole from every month and merged by id', () => {
  const rows = [
    { subject: 'claude.graph.2026-11', status: 'current', body: JSON.stringify({ edges: [{ id: 'a', a: 'interest:x', b: 'want:w1', kind: 'led_to', why: 'w'.repeat(1500), at: 100 }], moods: [] }) },
    { subject: 'claude.graph.2026-12', status: 'current', body: JSON.stringify({ edges: [{ id: 'b', a: 'want:w1', b: 'interest:x', kind: 'led_to', why: 'y', at: 200 }], moods: [{ id: 'mood:1', word: 'even', why: 'quiet', at: 300 }] }) },
    { subject: 'claude.graph.2026-12', status: 'superseded', body: '{"edges":[{"id":"zz","a":"x","b":"y"}]}' },
  ];
  const g = graphInfo(rows);
  assert.deepEqual(g.edges.map((e) => e.id), ['a', 'b']); assert.equal(g.edges[0].why.length, 1500); assert.equal(g.moods[0].at, 300000);
  assert.equal(claudeNotes(rows).graph.edges.length, 2);
});

test('reasons and long lines come through whole', () => {
  const m = mindInfo(JSON.stringify({ at: 1, mood: { word: 'even', valence: 0, arousal: 40 }, needs: { curiosity: 50 }, why: { mood: 'A calm day, nothing pulling.', needs: { curiosity: 'I have not studied since morning.' } }, wants: [{ id: 'w1', text: 't', kind: 'study', p: 40, why: 'because '.repeat(80) }] }));
  assert.equal(m.moodWhy, 'A calm day, nothing pulling.');
  assert.equal(m.needs.find((n) => n.id === 'curiosity').why, 'I have not studied since morning.');
  assert.equal(m.wants[0].why.length, 'because '.repeat(80).length);
  const line = `2026-12-05T10:00:00Z | ${'long thought '.repeat(60)}`;
  assert.equal(streamLines(line)[0].text.length, 'long thought '.repeat(60).trim().length);
});
