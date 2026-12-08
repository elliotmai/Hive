import test from 'node:test';
import assert from 'node:assert/strict';
import { claimTexts, claimRows, embed, checkClaims, addClaims } from './wrenClaims.mjs';

const vec = (x) => Array.from({ length: 384 }, () => x);
const okFetch = (n = 1) => async () => ({ ok: true, json: async () => ({ embeddings: Array.from({ length: n }, () => vec(0.05)) }) });

test('claimTexts accepts strings and objects and cuts length', () => {
  const t = claimTexts(['a fact long enough', { text: 'x'.repeat(900) }, null]);
  assert.equal(t[0], 'a fact long enough');
  assert.equal(t[1].length, 600);
  assert.equal(t[2], '');
});

test('claimRows drops short text, bad links and out-of-range importance', () => {
  const r = claimRows([{ text: 'short' }, { text: 'Cicadas emerge in prime-numbered years.', interest: 'cicadas', urls: ['https://a.org/x', 'javascript:1'], importance: 99 }]);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].urls, ['https://a.org/x']);
  assert.equal(r[0].importance, 10);
});

test('embed needs its secret and checks the shape', async () => {
  delete process.env.WREN_EMBED_SECRET;
  await assert.rejects(embed(['hello there'], okFetch()), /WREN_EMBED_SECRET/);
  process.env.WREN_EMBED_SECRET = 's';
  const e = await embed(['hello there'], okFetch());
  assert.equal(e[0].length, 384);
  await assert.rejects(embed(['a', 'b'], okFetch(1)), /unexpected/);
  await assert.rejects(embed(['a'], async () => ({ ok: false, status: 500 })), /500/);
  delete process.env.WREN_EMBED_SECRET;
});

test('checkClaims and addClaims pass vectors to the database functions', async () => {
  process.env.WREN_EMBED_SECRET = 's';
  const calls = [];
  const rpc = async (fn, args) => { calls.push([fn, args]); return fn.endsWith('near') ? [[{ id: 'x', cos: 0.9 }]] : { added: 1, ids: ['i'] }; };
  const c = await checkClaims({ claims: ['A claim worth checking'], k: 2 }, rpc, 'hash', okFetch());
  assert.equal(JSON.parse(c.body)[0].near[0].cos, 0.9);
  assert.equal(calls[0][1].p.k, 2);
  assert.equal(calls[0][1].p.items[0].embedding.length, 384);
  const a = await addClaims({ origin: 'b1', claims: [{ text: 'A claim worth storing', interest: 'x' }] }, rpc, 'hash', okFetch());
  assert.equal(JSON.parse(a.body).added, 1);
  assert.equal(calls[1][1].p.claims[0].embedding.length, 384);
  assert.ok((await checkClaims({ claims: [] }, rpc, 'h', okFetch())).error);
  delete process.env.WREN_EMBED_SECRET;
});
