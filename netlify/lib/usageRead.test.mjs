import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanRead, countsFor, readInsights } from './usageRead.mjs';

const D = {
  totals: { sessions: 4, taps: 30, people: 2 },
  friction: [{ kind: 'dead_tap', app: 'land', screen: 'app/land', target: 'filter-chip', n: 11, people: 2 }],
  forms: [], faded: [], slow: [], screens: [{ app: 'land', screen: 'app/land', views: 9, people: 2 }],
};

test('countsFor keeps counts and names only, never people', () => {
  const c = countsFor({ ...D, people: [{ user_id: 'u1' }] }, 7);
  assert.equal(c.days, 7);
  assert.equal(c.trouble[0].target, 'filter-chip');
  assert.equal(JSON.stringify(c).includes('u1'), false);
  assert.equal(countsFor(null, 7), null);
});

test('cleanRead drops empty reads and odd values', () => {
  assert.equal(cleanRead({ title: '', read: 'x' }), null);
  const r = cleanRead({ title: 'Filters look tappable', read: 'Only Apply works.', fix: 'Make the chip a button.', kind: 'weird', app: 'Land!', screen: 'app/land', target: 'filter-chip' });
  assert.equal(r.kind, 'other');
  assert.equal(r.app, '');
});

test('readInsights asks Claude for JSON and keeps at most three reads', async () => {
  let sent;
  const claude = { messages: { create: async (p) => { sent = p; return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ reads: Array.from({ length: 5 }, (_, i) => ({ title: `T${i}`, read: 'r', fix: 'f', kind: 'dead_tap', app: 'land', screen: 'app/land', target: 'filter-chip' })) }) }] }; } } };
  const out = await readInsights(D, { days: 7, question: 'Why do people stop?', claude });
  assert.equal(out.reads.length, 3);
  assert.equal(sent.output_config.format.type, 'json_schema');
  assert.match(sent.messages[0].content, /^Question: Why do people stop\?/);
});

test('readInsights is quiet on nothing to read, a refusal or bad JSON', async () => {
  assert.deepEqual(await readInsights({ ...D, friction: [] }, { claude: {} }), { reads: [] });
  const refuse = { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } };
  assert.deepEqual(await readInsights(D, { claude: refuse }), { reads: [] });
  const junk = { messages: { create: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] }) } };
  assert.deepEqual(await readInsights(D, { claude: junk }), { reads: [] });
});
