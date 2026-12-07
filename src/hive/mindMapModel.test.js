import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMap, layoutMap, neighbors, searchNodes, shownIds, trailSteps, clusterNames } from './mindMapModel.js';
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

test('kinds, range and replay decide what is shown, and links follow their ends', () => {
  const map = buildMap({ studies, mind, ideas, graph, now: t0 + 86400000 });
  const all = shownIds(map);
  assert.equal(all.nodes.size, map.nodes.length);
  assert.ok(all.edges.has('e1') && all.edges.has('e3'));
  const onlyInterests = shownIds(map, { kinds: new Set(['interest']) });
  assert.ok([...onlyInterests.nodes].every((id) => id.startsWith('interest:')));
  assert.ok(!onlyInterests.edges.has('e2'));                                  // its end is hidden
  const early = shownIds(map, { until: t0 + 1e6 + 1 });
  assert.ok(early.edges.has('e2')); assert.ok(!early.edges.has('e3')); assert.ok(!early.nodes.has('mood:1'));
  const recent = shownIds(map, { since: t0 + 1.5e6 });
  assert.ok(recent.nodes.has('mood:1') && recent.nodes.has('want:w1'));      // want:w1 is touched by a link recorded since
  assert.ok(!recent.edges.has('e1'));
});

test('search needs every word, ranks names first, and looks inside reasons and notes', () => {
  const map = buildMap({ studies, mind, ideas, graph });
  assert.equal(searchNodes(map, '').length, 0);
  assert.equal(searchNodes(map, 'prime numbers')[0].id, 'interest:primes');
  assert.ok(searchNodes(map, 'prime').some((n) => n.id === 'want:w1'));
  assert.ok(searchNodes(map, 'hiding bug').some((n) => n.id === 'interest:cicadas'));   // from its reason
  assert.equal(searchNodes(map, 'zzzz').length, 0);
});

test('the layout puts every node somewhere, groups apart, notes by their interest, and ignores filters', () => {
  const map = buildMap({ studies, mind, ideas, graph });
  const a = layoutMap(map); const b = layoutMap(map);
  assert.equal(a.pos.size, map.nodes.length);
  assert.deepEqual([...a.pos], [...b.pos]);                                   // same picture every time
  for (const p of a.pos.values()) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  for (let i = 0; i < a.halos.length; i++) for (let j = i + 1; j < a.halos.length; j++) {
    const h = a.halos[i]; const k = a.halos[j];
    assert.ok(Math.hypot(h.x - k.x, h.y - k.y) >= h.r + k.r, `${h.cluster} and ${k.cluster} do not overlap`);
  }
  const d = (x, y) => Math.hypot(a.pos.get(x).x - a.pos.get(y).x, a.pos.get(x).y - a.pos.get(y).y);
  assert.ok(d('note:cicadas:2026-12-04', 'interest:cicadas') < 120);
  const ids = [...a.pos.keys()];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) assert.ok(d(ids[i], ids[j]) > 30, `${ids[i]} and ${ids[j]} are apart`);
});

test('a big map still lays out apart and inside its groups', () => {
  const many = Array.from({ length: 90 }, (_, i) => ({ slug: `s${i}`, name: `S ${i}`, level: 1, category: ['Tech', 'Science', 'Farm'][i % 3], sub: i % 2 ? '' : 'Nature', updated: '2026-12-01', entries: [{ slug: `s${i}`, date: '2026-12-01', text: 't', sources: [] }, { slug: `s${i}`, date: '2026-12-02', text: 't', sources: [] }] }));
  const map = buildMap({ studies: many, mind: null, ideas: [], graph: { edges: [], moods: [] } });
  const { pos, halos } = layoutMap(map);
  assert.equal(pos.size, map.nodes.length);
  const byCluster = new Map(halos.map((h) => [h.cluster, h]));
  for (const n of map.nodes) { const h = byCluster.get(n.cluster); const p = pos.get(n.id); assert.ok(Math.hypot(p.x - h.x, p.y - h.y) <= h.r, `${n.id} inside ${n.cluster}`); }
  assert.ok(clusterNames(map).includes('Tech'));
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
