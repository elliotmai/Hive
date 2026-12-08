import test from 'node:test';
import assert from 'node:assert/strict';
import { onProd } from './shared.mjs';
import { actorDb } from './actions/person.mjs';

const withContext = (ctx, fn) => {
  const was = process.env.CONTEXT, prod = process.env.HIVE_ACTOR_DATABASE_URL;
  if (ctx === undefined) delete process.env.CONTEXT; else process.env.CONTEXT = ctx;
  process.env.HIVE_ACTOR_DATABASE_URL = 'postgres://prod-only';
  delete process.env.HIVE_DEV_ACTOR_DATABASE_URL;
  try { return fn(); } finally {
    if (was === undefined) delete process.env.CONTEXT; else process.env.CONTEXT = was;
    if (prod === undefined) delete process.env.HIVE_ACTOR_DATABASE_URL; else process.env.HIVE_ACTOR_DATABASE_URL = prod;
  }
};

test('production and local runs count as prod; branch deploys and previews do not', () => {
  assert.equal(withContext(undefined, onProd), true);
  assert.equal(withContext('production', onProd), true);
  assert.equal(withContext('branch-deploy', onProd), false);
  assert.equal(withContext('deploy-preview', onProd), false);
});

test('HIVE_CHANNEL=dev marks a branch deploy even when CONTEXT is not visible', () => {
  process.env.HIVE_CHANNEL = 'dev';
  try { assert.equal(withContext(undefined, onProd), false); } finally { delete process.env.HIVE_CHANNEL; }
});

test('a branch deploy never falls back to production\'s actor database', () => {
  assert.throws(() => withContext('branch-deploy', () => actorDb()), /HIVE_DEV_ACTOR_DATABASE_URL/);
});
