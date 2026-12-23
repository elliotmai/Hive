import test from 'node:test';
import assert from 'node:assert/strict';
import { recall, terms } from './wrenRecall.js';
import { noteBlock } from '../../netlify/lib/wrenChat.mjs';

const studies = [
  { slug: 'sourdough', name: 'Sourdough', why: 'bread', known: '', next: '', entries: [], updated: '2026-12-20' },
  { slug: 'periodical-cicadas', name: 'Periodical cicadas', why: 'prime cycles', known: 'Broods emerge every 13 or 17 years', next: '', updated: '2026-12-06',
    entries: [{ date: '2026-12-06', text: 'The Marshall survey visited 92 sites in 2006 and heard cicadas singing at 26 of them.' }, { date: '2026-12-05', text: 'Emergence holes per square meter vary a lot.' }] },
  ...Array.from({ length: 12 }, (_, i) => ({ slug: `s${i}`, name: `Subject ${i}`, why: '', known: '', next: '', entries: [], updated: '2026-12-01' })),
];

test('stems plural and drops filler', () => {
  assert.deepEqual(terms('Why are you so interested in cicadas?'), ['cicada']);
});
test('a question about an older subject finds its notebook even when it is not among the first eight', () => {
  const r = recall('Why are you so interested in cicadas?', [...studies.slice(2), ...studies.slice(0, 2)]);
  assert.equal(r.excerpts[0].name, 'Periodical cicadas');
  assert.match(r.excerpts[0].lines[0], /Marshall survey/);
  assert.ok(r.index.some((l) => /Periodical cicadas \(2 notebook entries/.test(l)));
});
test('nothing matches for a subject Wren never studied, so the index still lets it answer honestly', () => {
  const r = recall('What do you know about volcanoes?', studies);
  assert.deepEqual(r.excerpts, []);
  assert.ok(r.index.length > 0);
});
test('the notes the model sees carry the index and the excerpts', () => {
  const block = noteBlock({ mood: 'curious', recall: recall('cicadas?', studies) });
  assert.match(block, /Every subject I have a notebook on/);
  assert.match(block, /From my notebooks, matching what they just asked/);
  assert.match(block, /92 sites/);
});
