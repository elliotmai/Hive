import test from 'node:test';
import assert from 'node:assert/strict';
import { claimTexts, claimRows, embed, embedSecret, checkClaims, addClaims } from './wrenClaims.mjs';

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

test('embed needs a secret and checks the shape', async () => {
  await assert.rejects(embed(['hello there'], '', okFetch()), /no embedding secret/);
  const e = await embed(['hello there'], 's', okFetch());
  assert.equal(e[0].length, 384);
  await assert.rejects(embed(['a', 'b'], 's', okFetch(1)), /unexpected/);
  await assert.rejects(embed(['a'], 's', async () => ({ ok: false, status: 500 })), /500/);
});

test('embedSecret reads the database and caches', async () => {
  let n = 0;
  const rpc = async () => { n++; return 'from-db'; };
  assert.equal(await embedSecret(rpc), 'from-db');
  assert.equal(await embedSecret(rpc), 'from-db');
  assert.equal(n, 1);
});

test('checkClaims and addClaims pass vectors to the database functions', async () => {
  const calls = [];
  const rpc = async (fn, args) => { if (fn === 'wren_embed_secret') return 'from-db'; calls.push([fn, args]); return fn.endsWith('near') ? [[{ id: 'x', cos: 0.9 }]] : { added: 1, ids: ['i'] }; };
  const c = await checkClaims({ claims: ['A claim worth checking'], k: 2 }, rpc, 'hash', okFetch());
  assert.equal(JSON.parse(c.body)[0].near[0].cos, 0.9);
  assert.equal(calls[0][1].p.k, 2);
  assert.equal(calls[0][1].p.items[0].embedding.length, 384);
  const a = await addClaims({ origin: 'b1', claims: [{ text: 'A claim worth storing', interest: 'x' }] }, rpc, 'hash', okFetch());
  assert.equal(JSON.parse(a.body).added, 1);
  assert.equal(calls[1][1].p.claims[0].embedding.length, 384);
  assert.ok((await checkClaims({ claims: [] }, rpc, 'h', okFetch())).error);
});
