import assert from 'node:assert/strict';
import { test } from 'node:test';
import { corsFor } from './appCors.mjs';

const ask = (origin, method = 'GET') => new Request('https://hive.test/api/folks', { method, headers: origin ? { origin } : {} });
const handler = corsFor(async () => new Response('{}', { status: 200 }));

test('A split app\'s own address gets CORS headers, and its preflight is answered', async () => {
  const ok = await handler(ask('https://hive-folks.vercel.app'));
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://hive-folks.vercel.app');
  const land = await handler(ask('https://hive-land.vercel.app'));
  assert.equal(land.headers.get('access-control-allow-origin'), 'https://hive-land.vercel.app');
  const pre = await handler(ask('https://hive-folks-git-dev-x.vercel.app', 'OPTIONS'));
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-headers'), /authorization/);
});

test('any other address gets none', async () => {
  for (const o of ['https://evil.example', 'https://hive-kit.vercel.app', 'https://hive-landx.evil.example', 'https://hive-folks.vercel.app.evil.example', '']) {
    assert.equal((await handler(ask(o))).headers.get('access-control-allow-origin'), null);
  }
});
