import test from 'node:test';
import assert from 'node:assert/strict';
import { createFoldStore, FOLD_KEY } from './workshopFold.js';

const memory = (seed) => { const m = new Map(seed ? [[FOLD_KEY, JSON.stringify(seed)]] : []); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), dump: () => JSON.parse(m.get(FOLD_KEY) || '{}') }; };

test('a fold uses its default until the person chooses, then remembers', () => {
  const st = memory(); const s = createFoldStore(st);
  assert.equal(s.get('bench:a', true), true);
  s.set('bench:a', false);
  assert.equal(s.get('bench:a', true), false);
  assert.deepEqual(st.dump(), { 'bench:a': false });
  assert.equal(createFoldStore(st).get('bench:a', true), false); // a fresh visit
});

test('expand all and collapse all only touch mounted folds under the prefix', () => {
  const st = memory(); const s = createFoldStore(st);
  s.mount('bench:a', true); s.mount('bench:b', false); s.mount('journal:x', false);
  assert.deepEqual(s.count('bench:'), { open: 1, all: 2 });
  s.setAll('bench:', true);
  assert.deepEqual(s.count('bench:'), { open: 2, all: 2 });
  assert.equal(s.get('journal:x', false), false);
  s.setAll('bench:', false);
  assert.deepEqual(s.count('bench:'), { open: 0, all: 2 });
});

test('subscribers hear about changes, and bad stored data is ignored', () => {
  const s = createFoldStore({ getItem: () => 'not json', setItem() {} });
  let n = 0; s.subscribe(() => { n += 1; });
  s.set('a', true); s.set('a', true);
  assert.equal(n, 1);
});
