import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brainKey, handleStream, handleInbox, handleMessage, handleReport, hashKey, MAX_BODY_BYTES } from './brain.mjs';

const KEY = 'hb_' + 'a1'.repeat(24);
const req = (body, { key = KEY, method = 'POST' } = {}) => new Request('http://x/api/brain/report', {
  method,
  headers: key ? { authorization: `Bearer ${key}` } : {},
  body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
});
const answer = (status, body) => async () => new Response(JSON.stringify(body), { status });

test('only a well-formed hb_ key is read', () => {
  assert.equal(brainKey(req({})), KEY);
  assert.equal(brainKey(req({}, { key: 'sk-ant-something' })), null);
  assert.equal(brainKey(req({}, { key: null })), null);
});

test('the key itself never leaves: only its SHA-256 goes to the database', async () => {
  let sent;
  const call = async (path, init) => { sent = { path, ...init }; return new Response('{"ok":true,"node":"n1","event":7}', { status: 200 }); };
  const r = await handleReport(req({ node: { key: 'session:s1' } }), call);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, node: 'n1', event: 7 });
  assert.equal(sent.path, '/rest/v1/rpc/report');
  assert.equal(sent.headers['content-profile'], 'brain');
  const body = JSON.parse(sent.body);
  assert.equal(body.key_hash, hashKey(KEY));
  assert.match(body.key_hash, /^[0-9a-f]{64}$/);
  assert.ok(!sent.body.includes(KEY));
  assert.deepEqual(body.p, { node: { key: 'session:s1' } });
});

test('no key, wrong method, bad JSON and oversized bodies are refused before the database', async () => {
  const never = async () => { throw new Error('should not be called'); };
  assert.equal((await handleReport(req({}, { key: null }), never)).status, 401);
  assert.equal((await handleReport(req(null, { method: 'GET' }), never)).status, 405);
  assert.equal((await handleReport(req('{nope'), never)).status, 400);
  assert.equal((await handleReport(req('[1]'), never)).status, 400);
  assert.equal((await handleReport(req('x'.repeat(MAX_BODY_BYTES + 1)), never)).status, 413);
});

test("the database's answers map to HTTP", async () => {
  assert.equal((await handleReport(req({}), answer(403, { code: '42501', message: 'unknown or revoked brain key' }))).status, 401);
  const bad = await handleReport(req({}), answer(400, { code: '22023', message: 'node.key is required' }));
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, 'node.key is required');
  assert.equal((await handleReport(req({}), answer(500, { code: 'XX000', message: 'boom' }))).status, 502);
  assert.equal((await handleReport(req({}), async () => { throw new Error('down'); })).status, 502);
});

test('messages and the inbox go to the database by key hash, with a body required', async () => {
  const seen = [];
  const call = async (path, init) => { seen.push({ path, body: JSON.parse(init.body) }); return new Response('{"id":"m1","to":"Nate"}', { status: 200 }); };
  const r = await handleMessage(req({ to: ' Nate ', body: 'Fence quote is in', from: 'session:s1' }), call);
  assert.equal(r.status, 200);
  assert.equal(seen[0].path, '/rest/v1/rpc/key_send');
  assert.deepEqual(seen[0].body, { key_hash: hashKey(KEY), p: { to: 'Nate', body: 'Fence quote is in', from: 'session:s1' } });
  assert.equal((await handleMessage(req({ to: 'Nate', body: '  ' }), call)).status, 400);
  assert.equal((await handleMessage(req({ body: 'x' }, { key: null }), call)).status, 401);
  assert.equal(seen.length, 1);

  await handleInbox(req(''), call);
  assert.equal(seen[1].path, '/rest/v1/rpc/key_inbox');
  assert.deepEqual(seen[1].body, { key_hash: hashKey(KEY), all_too: false, max_rows: 20 });
});

test('a person\'s prompt from an older reporter is marked as their answer, with a public twin', async () => {
  const { personAnswered } = await import('./brain.mjs');
  const P = (summary, extra = {}) => ({ node: { key: 'session:s' }, event: { type: 'prompt', summary, ...extra } });
  for (const s of ['Done', 'This worked', 'Chose "Link all 16" on the decision card asking "Link the 16?"', 'The messages below are picked by the coordinator session and not necessarily consecutive.']) assert.equal(personAnswered(P(s)), true, s);
  for (const s of ['queued-remote-notifications', 'The note below was written by the coordinator session', 'member_account_id=user_1', 'b7nshd9g6', '[Subagent hand-back] The text below', '<wake reason="x">', '']) assert.equal(personAnswered(P(s)), false, s);
  assert.equal(personAnswered(P('Done', { next_owner: 'you' })), false, 'the reporter already decided');
  assert.equal(personAnswered({ event: { type: 'reply', summary: 'Hi' } }), false);

  const sent = [];
  const call = async (path, init) => { sent.push(JSON.parse(init.body).p); return new Response('{"ok":true}', { status: 200 }); };
  await handleReport(req(P('I did that')), call);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].event.next_owner, 'claude');
  assert.equal(sent[0].event.summary, 'I did that');
  assert.deepEqual(sent[1].event, { type: 'answered', next_owner: 'claude' });
  sent.length = 0;
  await handleReport(req(P('queued-remote-notifications')), call);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].event.next_owner, undefined);
});

test('a stream report goes to report_stream with only the key hash', async () => {
  let sent;
  const call = async (path, init) => { sent = { path, ...init }; return new Response('{"ok":true,"added":2}', { status: 200 }); };
  const items = [{ kind: 'tool', tool: 'Bash', body: 'npm test' }, { kind: 'text', body: 'Running tests' }];
  const r = await handleStream(req({ session: 'session:s1', items }), call);
  assert.equal(r.status, 200);
  assert.equal(sent.path, '/rest/v1/rpc/report_stream');
  const body = JSON.parse(sent.body);
  assert.equal(body.key_hash, hashKey(KEY));
  assert.deepEqual(body.p, { session: 'session:s1', items });
  assert.ok(!sent.body.includes(KEY));
});

test('a stream report without a session or items is refused', async () => {
  const never = async () => { throw new Error('should not be called'); };
  assert.equal((await handleStream(req({ items: [] }), never)).status, 400);
  assert.equal((await handleStream(req({ session: 's' }), never)).status, 400);
  assert.equal((await handleStream(req({ session: 's', items: [] }, { key: null }), never)).status, 401);
});
