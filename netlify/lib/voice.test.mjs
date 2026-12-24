import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleVoice, voiceRunner, SAVES_AT_ONCE } from './voice.mjs';
import { APPS } from './ask.mjs';

const KEY = `hb_${'a'.repeat(48)}`;
const req = (body, { key = KEY, method = 'POST', type = 'application/json' } = {}) =>
  new Request('https://hive.test/api/brain/voice', { method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), 'content-type': type }, body: method === 'POST' ? body : undefined });
const ctx = (burst = 0) => ({ as: async () => [{ n: burst }] });
const base = (over = {}) => ({
  secret: 's', call: () => {}, personOf: async () => ({ uid: 'u1', name: 'Eli' }), context: () => ctx(), state: async () => ({ today: 0, facts: [] }),
  log: async () => {}, claude: {}, ...over,
});

test('the voice app can only save the three simple adds, and has no deletes, messages or confirm', () => {
  const t = APPS.voice.tools;
  for (const n of SAVES_AT_ONCE) assert.ok(t.includes(n));
  for (const n of t) assert.ok(!/delete|remove|message|confirm|change/.test(n), n);
  assert.deepEqual(t.filter((n) => /_add/.test(n)).sort(), [...SAVES_AT_ONCE].sort());
});

test('a request without a brain key, or with a made-up one, is refused', async () => {
  assert.equal((await handleVoice(req('{"text":"hi"}', { key: null }), base())).status, 401);
  assert.equal((await handleVoice(req('{"text":"hi"}', { key: 'hb_short' }), base())).status, 401);
  assert.equal((await handleVoice(req('x', { method: 'GET' }), base())).status, 405);
});

test('a revoked key is refused and the key is never echoed', async () => {
  const res = await handleVoice(req('{"text":"hi"}'), base({ personOf: async () => { throw Object.assign(new Error('x'), { revoked: true }); } }));
  assert.equal(res.status, 401);
  assert.ok(!(await res.text()).includes(KEY));
});

test('the answer is plain text and the words may come as JSON or as plain text', async () => {
  const seen = [];
  const turn = async (app, msgs) => { seen.push([app, msgs[0].content]); return { reply: 'Added it.', tools: ['task_add'] }; };
  let res = await handleVoice(req('{"text":"add milk"}'), base({ turn }));
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/plain/);
  assert.equal(await res.text(), 'Added it.\n');
  res = await handleVoice(req('add eggs', { type: 'text/plain' }), base({ turn }));
  assert.deepEqual(seen, [['voice', 'add milk'], ['voice', 'add eggs']]);
});

test('too many asks in ten minutes, or in a day, are turned away before Claude is called', async () => {
  const turn = async () => { throw new Error('must not run'); };
  assert.equal((await handleVoice(req('{"text":"hi"}'), base({ turn, context: () => ctx(20) }))).status, 429);
  assert.equal((await handleVoice(req('{"text":"hi"}'), base({ turn, state: async () => ({ today: 150, facts: [] }) }))).status, 429);
});

test('a simple add is confirmed at once; anything else is left alone', async () => {
  const calls = [];
  const run = async (name, input) => {
    calls.push(name);
    return { content: [{ type: 'text', text: name === 'confirm' ? 'Added to Tasks.' : `Draft\n\nDraft id: ${'1'.repeat(8)}-1111-1111-1111-${'1'.repeat(12)}\nnote` }] };
  };
  const r = voiceRunner({ call: 1, h: 2, person: {}, ctx: {}, run });
  assert.equal((await r('task_add', {})).content[0].text, 'Added to Tasks.');
  assert.deepEqual(calls, ['task_add', 'confirm']);
  calls.length = 0;
  await r('task_list', {});
  assert.deepEqual(calls, ['task_list']);
});

test('a failed draft is not confirmed', async () => {
  const calls = [];
  const run = async (name) => { calls.push(name); return { content: [{ type: 'text', text: 'nope' }], isError: true }; };
  await voiceRunner({ run })('note_add', {});
  assert.deepEqual(calls, ['note_add']);
});
