import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { handleCoopCount, parseCount, MODEL } from './coopCount.mjs';

const KEY = 'k'.repeat(32);
const env = { COOP_COUNT_KEY_HASH: createHash('sha256').update(KEY).digest('hex'), ANTHROPIC_API_KEY: 'x' };
const IMG = `/9j/${'A'.repeat(100)}`;
const req = (body, { key = KEY, method = 'POST' } = {}) => new Request('https://x.test/api/coop-count', { method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}) }, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
const claudeSaying = (text, seen = []) => ({ messages: { create: async (a) => { seen.push(a); return { stop_reason: 'end_turn', content: [{ type: 'text', text }] }; } } });
const ok = async () => true;

test('parseCount sums the areas and rejects bad answers', () => {
  const r = parseCount('Here: {"by_area":{"upper_roost":1,"main_roost":4,"floor":1},"confident":true,"note":"ok"}');
  assert.equal(r.count, 6); assert.equal(r.confident, true);
  assert.throws(() => parseCount('no json'), /no answer/);
  assert.throws(() => parseCount('{"by_area":{"upper_roost":1}}'), /main_roost/);
  assert.throws(() => parseCount('{"by_area":{"upper_roost":1,"main_roost":-2,"floor":0}}'), /main_roost/);
  assert.equal(parseCount('{"by_area":{"upper_roost":0,"main_roost":0,"floor":0},"confident":"yes"}').confident, false);
});

test('needs the key, a POST, and setup', async () => {
  const c = claudeSaying('');
  assert.equal((await handleCoopCount(req({}, { key: 'wrong' }), { env, tick: ok, claude: c })).status, 401);
  assert.equal((await handleCoopCount(req({}, { key: null }), { env, tick: ok, claude: c })).status, 401);
  assert.equal((await handleCoopCount(req({}), { env: {}, tick: ok, claude: c })).status, 503);
  assert.equal((await handleCoopCount(req(null, { method: 'GET' }), { env, tick: ok, claude: c })).status, 405);
});

test('checks the picture before spending anything', async () => {
  let ticks = 0;
  const tick = async () => { ticks += 1; return true; };
  for (const body of ['nope', { image_base64: '' }, { image_base64: 'iVBORw0KGgo=' }, { image_base64: '/9j/ bad!' }]) {
    assert.equal((await handleCoopCount(req(body), { env, tick, claude: claudeSaying('') })).status, 400);
  }
  assert.equal((await handleCoopCount(req(`{"image_base64":"/9j/${'A'.repeat(1_700_000)}"}`), { env, tick, claude: claudeSaying('') })).status, 413);
  assert.equal(ticks, 0);
});

test('counts, never tells the model the expected number, stores nothing', async () => {
  const seen = [];
  const r = await handleCoopCount(req({ image_base64: IMG, expected: 6, areas: ['upper_roost'] }), { env, tick: ok, claude: claudeSaying('{"by_area":{"upper_roost":1,"main_roost":3,"floor":2},"confident":true,"note":"six birds"}', seen) });
  assert.deepEqual(await r.json(), { count: 6, by_area: { upper_roost: 1, main_roost: 3, floor: 2 }, confident: true, note: 'six birds' });
  const sent = JSON.stringify(seen[0].messages) .replace(IMG, '') + seen[0].system;
  assert.doesNotMatch(sent, /\b6\b|six|expected/i);
  assert.equal(seen[0].model, MODEL);
});

test('a failure is an error, never a made-up count', async () => {
  const bad = await handleCoopCount(req({ image_base64: IMG }), { env, tick: ok, claude: claudeSaying('I see some chickens') });
  assert.equal(bad.status, 502); assert.equal((await bad.json()).count, undefined);
  const boom = await handleCoopCount(req({ image_base64: IMG }), { env, tick: ok, claude: { messages: { create: async () => { throw new Error('upstream secret detail'); } } } });
  assert.equal(boom.status, 502); assert.doesNotMatch(await boom.text(), /secret/);
  const refused = await handleCoopCount(req({ image_base64: IMG }), { env, tick: ok, claude: { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } } });
  assert.equal(refused.status, 502);
});

test('the daily limit answers 429 and a broken limiter fails closed', async () => {
  assert.equal((await handleCoopCount(req({ image_base64: IMG }), { env, tick: async () => false, claude: claudeSaying('') })).status, 429);
  assert.equal((await handleCoopCount(req({ image_base64: IMG }), { env, tick: async () => { throw new Error('db'); }, claude: claudeSaying('') })).status, 502);
});

test('coop-flock: same key, one number, errors never guesses', async () => {
  const { handleCoopFlock } = await import('./coopCount.mjs');
  const get = (key = KEY, method = 'GET') => new Request('https://x.test/api/coop-flock', { method, headers: key ? { authorization: `Bearer ${key}` } : {} });
  const good = async () => ({ name: 'Chickens', count: 6, updated: '2026-12-16 22:34:34.358+00' });
  const r = await handleCoopFlock(get(), { env, flock: good });
  assert.deepEqual(await r.json(), { name: 'Chickens', count: 6, updated: '2026-12-16T22:34:34.358Z' });
  assert.equal((await handleCoopFlock(get('wrong'), { env, flock: good })).status, 401);
  assert.equal((await handleCoopFlock(get(null), { env, flock: good })).status, 401);
  assert.equal((await handleCoopFlock(get(KEY, 'POST'), { env, flock: good })).status, 405);
  assert.equal((await handleCoopFlock(get(), { env: {}, flock: good })).status, 503);
  const amb = await handleCoopFlock(get(), { env, flock: async () => ({ error: 'More than one laying flock is kept in the coop.' }) });
  assert.equal(amb.status, 409); assert.match((await amb.json()).error, /More than one/);
  for (const bad of [async () => { throw new Error('relation does not exist'); }, async () => ({ name: 'x', count: 'six', updated: 'now' }), async () => null]) {
    const e = await handleCoopFlock(get(), { env, flock: bad });
    assert.equal(e.status, 502); const b = await e.json(); assert.equal(b.count, undefined); assert.doesNotMatch(JSON.stringify(b), /relation/);
  }
});
