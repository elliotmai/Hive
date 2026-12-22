import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accessToken, authUrl, clean, digest, emailFromIdToken, exchangeCode, keyFor, makeState, messageText, monthly, readState, runScan, scanKeyOk, scanKey, seal, senderOf, unseal,
} from './finances.mjs';
import { handle, callback, finish } from '../functions/finances.mjs';
import { GOOGLE_CLIENT_ID } from '../../src/config/google.js';

process.env.HIVE_SIGNING_KEY = 'test-signing-key-for-finances';
process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
const UID = '11111111-2222-3333-4444-555555555555';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

test('tokens seal and unseal, and a tampered or foreign one is refused', () => {
  const s = seal('1//refresh-token');
  assert.notEqual(s.includes('refresh'), true);
  assert.equal(unseal(s), '1//refresh-token');
  const parts = s.split('.');
  parts[3] = Buffer.from('x').toString('base64url') + parts[3].slice(2);
  assert.throws(() => unseal(parts.join('.')), /reconnect/);
  assert.throws(() => unseal(s, 'another key'), /reconnect/);
});

test('the OAuth state names the person, and expires', () => {
  const st = makeState(UID, { now: 1000 });
  assert.equal(readState(st, { now: 2000 }), UID);
  assert.throws(() => readState(st, { now: 1000 + 16 * 60 * 1000 }), /too long/);
  const [body] = st.split('.');
  const forged = `${b64({ u: '99999999-2222-3333-4444-555555555555', x: 9e15, n: 'a' })}.${st.split('.')[1]}`;
  assert.throws(() => readState(forged), /broken/);
  assert.throws(() => readState(`${body}.AAAA`), /broken/);
});

test('the consent URL asks only for read-only Gmail and email, offline', () => {
  const u = new URL(authUrl(UID, { hint: 'me@example.com' }));
  assert.equal(u.searchParams.get('scope'), 'openid email https://www.googleapis.com/auth/gmail.readonly');
  assert.equal(u.searchParams.get('access_type'), 'offline');
  assert.match(u.searchParams.get('redirect_uri'), /\/api\/finances\/google\/callback$/);
  assert.equal(readState(u.searchParams.get('state')), UID);
  assert.equal(u.searchParams.get('login_hint'), 'me@example.com');
});

test('exchangeCode needs Gmail read, a refresh token, and an email for our client', async () => {
  const idt = `x.${b64({ aud: GOOGLE_CLIENT_ID, email: 'Me@Gmail.com', email_verified: true })}.y`;
  const f = (scope, refresh = 'r-token') => async () => new Response(JSON.stringify({ scope, refresh_token: refresh, id_token: idt }), { status: 200 });
  assert.deepEqual(await exchangeCode('a-long-code-123', { f: f('openid email https://www.googleapis.com/auth/gmail.readonly') }), { email: 'me@gmail.com', refreshToken: 'r-token' });
  await assert.rejects(exchangeCode('a-long-code-123', { f: f('openid email') }), /Read your email/);
  await assert.rejects(exchangeCode('a-long-code-123', { f: f('https://www.googleapis.com/auth/gmail.readonly', null) }), /lasting key/);
  assert.equal(emailFromIdToken(`x.${b64({ aud: 'someone-else', email: 'a@b.c' })}.y`), null);
});

test('without a secret on Hive, Our Den does the Google steps', async () => {
  const saved = process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.GOOGLE_CLIENT_SECRET;
  try {
    const idt = `x.${b64({ aud: GOOGLE_CLIENT_ID, email: 'me@gmail.com', email_verified: true })}.y`;
    const asked = [];
    const den = async (body) => { asked.push(body); return body.action === 'exchange'
      ? { status: 200, body: { scope: 'openid email https://www.googleapis.com/auth/gmail.readonly', refresh_token: 'r-token', id_token: idt } }
      : { status: 200, body: { access_token: 'fresh' } }; };
    const google = async () => { throw new Error('Hive must not call Google’s token endpoint itself'); };
    assert.deepEqual(await exchangeCode('a-long-code-123', { f: google, den }), { email: 'me@gmail.com', refreshToken: 'r-token' });
    assert.equal(asked[0].action, 'exchange');
    assert.match(asked[0].redirectUri, /\/api\/finances\/google\/callback$/);
    assert.equal(await accessToken('1//refresh', { f: google, den }), 'fresh');
    await assert.rejects(accessToken('1//refresh', { den: async () => ({ status: 409, body: { error: 'revoked', revoked: true } }) }), (e) => e.revoked === true);
    await assert.rejects(accessToken('1//refresh', {}), /can’t reach/);
  } finally { process.env.GOOGLE_CLIENT_SECRET = saved; }
});

test('email text: plain first, HTML stripped, links dropped', () => {
  const enc = (s) => Buffer.from(s).toString('base64url');
  assert.equal(messageText({ mimeType: 'text/html', body: { data: enc('<style>x{}</style><p>Total&nbsp;<b>$9.99</b></p><a href="https://x.y/z">https://x.y/z</a>') } }), 'Total $9.99');
  const plain = 'Your Netflix plan renews on Dec 14 for $15.49. '.repeat(3);
  assert.equal(messageText({ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: enc(plain) } }, { mimeType: 'text/html', body: { data: enc('<p>x</p>') } }] }), plain.trim());
  assert.equal(senderOf('Netflix <Info@Mailer.Netflix.com>'), 'info@mailer.netflix.com');
});

test('clean keeps only known shapes, within limits', () => {
  const out = clean({
    recurring: [
      { merchant: ' Netflix ', amount: 15.49, currency: 'usd', cadence: 'monthly', status: 'active', account: 'ME@gmail.com', evidence: ['abc', 'bad id!'], next_charge: '2026-12-14' },
      { merchant: 'netflix', amount: 1, currency: 'USD', cadence: 'monthly', status: 'active' },
      { merchant: 'Gym', amount: -5, currency: 'EURO', cadence: 'daily', status: 'weird', account: 'stranger@x.com', last_charged: 'yesterday' },
      { merchant: '' },
    ],
    ideas: [{ kind: 'duplicate', title: 'Two streaming services', detail: 'Hulu and Netflix overlap.', merchants: ['Netflix', 'Hulu'], monthly_savings: 7.991, currency: 'USD' }, { kind: 'x', title: '', detail: 'y', merchants: [] }],
  }, { emails: ['me@gmail.com'] });
  assert.equal(out.recurring.length, 2);
  const [n, g] = out.recurring;
  assert.deepEqual([n.key, n.merchant, n.currency, n.account, n.evidence, n.next_charge], ['sub:netflix', 'Netflix', 'USD', 'me@gmail.com', ['abc'], '2026-12-14']);
  assert.deepEqual([g.amount, g.currency, g.cadence, g.status, g.account, g.last_charged], [null, 'USD', 'irregular', 'active', null, null]);
  assert.equal(out.ideas.length, 1);
  assert.equal(out.ideas[0].key, 'save:duplicate - hulu+netflix');
  assert.equal(out.ideas[0].monthly_savings, 7.99);
  assert.match(keyFor('sub', 'Disney+ / Hulu™'), /^(sub|save):[a-z0-9 ._&+-]{1,120}$/);
  assert.equal(monthly({ amount: 120, cadence: 'yearly' }), 10);
});

test('the digest groups senders and fences each email', () => {
  const text = digest([{ email: 'me@gmail.com', heads: [{ id: 'a1', from: 'Netflix <n@netflix.com>', subject: 'Receipt', date: '2026-11-14', account: 'me@gmail.com' }], full: [{ id: 'a1', from: 'n@netflix.com', subject: 'Receipt', date: '2026-11-14', account: 'me@gmail.com', text: '$15.49' }] }], '2026-12-02');
  assert.match(text, /n@netflix\.com \(1\):\n {2}2026-11-14 \[a1\]/);
  assert.match(text, /<email id="a1">[\s\S]*\$15\.49\n<\/email>/);
});

test('the scan key is Hive’s own', () => {
  assert.equal(scanKeyOk(scanKey()), true);
  assert.equal(scanKeyOk('nope'), false);
  assert.equal(scanKeyOk(undefined), false);
});

/** A context whose database answers from a script of handlers, in order. */
function fakeCtx(answers) {
  const calls = [];
  const tx = (strings, ...values) => { calls.push(strings.join('?')); const a = answers.shift(); return Promise.resolve(typeof a === 'function' ? a(values) : a ?? []); };
  tx.json = (v) => v;
  return { calls, ctx: { person: { uid: UID }, as: (fn) => fn(tx) } };
}

test('runScan reads each account, asks Claude once, and saves only what it found', async () => {
  const sealed = seal('refresh-1');
  let saved;
  const { ctx } = fakeCtx([
    [{ id: 'acc', email: 'me@gmail.com', token_cipher: sealed }], // accounts
    [], // clear last_error
    (v) => { saved = v; return []; }, // save scan
  ]);
  const enc = (s) => Buffer.from(s).toString('base64url');
  const f = async (url) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 'at' }));
    if (u.includes('/messages?')) return new Response(JSON.stringify({ messages: [{ id: 'm1' }] }));
    if (u.includes('format=metadata')) return new Response(JSON.stringify({ id: 'm1', internalDate: String(Date.UTC(2026, 10, 14)), snippet: 's', payload: { headers: [{ name: 'From', value: 'Netflix <n@netflix.com>' }, { name: 'Subject', value: 'Your receipt' }] } }));
    if (u.includes('format=full')) return new Response(JSON.stringify({ id: 'm1', payload: { mimeType: 'text/plain', body: { data: enc('Netflix Standard $15.49 billed monthly, renews Dec 14. Thanks for being a member.') } } }));
    throw new Error(`unexpected ${u}`);
  };
  let asked;
  const claude = { beta: { messages: { create: async (req) => { asked = req; return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'record_findings', input: { recurring: [{ merchant: 'Netflix', amount: 15.49, currency: 'USD', cadence: 'monthly', status: 'active' }], ideas: [] } }] }; } } } };
  const sent = [];
  const out = await runScan(ctx, 'scan-1', { claude, f, now: new Date('2026-12-02T12:00:00Z'), send: async (to, n) => sent.push([to, n]) });
  assert.deepEqual(out, { ok: true, found: { recurring: 1, ideas: 0 } });
  assert.equal(asked.tool_choice.type, 'auto'); // forced tool_choice is a 400 on this model
  assert.match(asked.messages[0].content, /record_findings/);
  assert.match(asked.messages[0].content, /Netflix Standard \$15\.49/);
  const result = saved.find((x) => x && typeof x === 'object' && x.recurring);
  assert.equal(result.recurring[0].merchant, 'Netflix');
  assert.equal(JSON.stringify(result).includes('Thanks for being a member'), false);
  assert.equal(sent.length, 1);
  assert.equal(/15\.49|Netflix/.test(JSON.stringify(sent[0][1])), false);
});

test('runScan marks a revoked account for reconnecting', async () => {
  const updates = [];
  const { ctx } = fakeCtx([
    [{ id: 'acc', email: 'me@gmail.com', token_cipher: seal('r') }],
    (v) => { updates.push(v); return []; },
    (v) => { updates.push(v); return []; },
  ]);
  const f = async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
  const out = await runScan(ctx, 'scan-1', { claude: null, f });
  assert.equal(out.ok, false);
  assert.equal(updates[0][0], 'reconnect');
});

test('the API refuses strangers and household screens, and checks marks', async () => {
  const req = (path, init = {}) => new Request(`https://hive.test${path}`, { ...init, headers: { authorization: 'Bearer t', ...(init.headers || {}) } });
  assert.equal((await handle(req('/api/finances'), {}, { verify: async () => { throw new Error('no'); } })).status, 401);
  assert.equal((await handle(req('/api/finances'), {}, { verify: async () => ({ uid: UID, screen: 'h1' }) })).status, 403);
  const me = { verify: async () => ({ uid: UID }), context: () => ({ as: async () => [] }) };
  assert.equal((await handle(req('/api/finances/marks', { method: 'POST', body: JSON.stringify({ key: 'drop table', mark: 'hidden' }) }), {}, me)).status, 400);
  assert.equal((await handle(req('/api/finances/marks', { method: 'POST', body: JSON.stringify({ key: 'sub:netflix', mark: 'delete' }) }), {}, me)).status, 400);
  assert.equal((await handle(req('/api/finances/marks', { method: 'POST', body: JSON.stringify({ key: 'sub:netflix', mark: 'canceled' }) }), {}, me)).status, 200);
  assert.equal((await handle(req('/api/finances/accounts/not-an-id', { method: 'DELETE' }), { id: 'not-an-id' }, me)).status, 404);
});

test('Google’s callback saves nothing and hands the code back to the page', async () => {
  const st = makeState(UID);
  const res = callback(new URL(`https://hive.test/api/finances/google/callback?code=abcdefghijk&state=${encodeURIComponent(st)}`));
  assert.equal(res.status, 302);
  const loc = new URL(res.headers.get('location'));
  assert.equal(loc.searchParams.get('finances'), 'finish');
  assert.equal(loc.searchParams.get('fcode'), 'abcdefghijk');
  assert.equal(loc.hash, '#finances');
  const bad = callback(new URL('https://hive.test/api/finances/google/callback?code=abcdefghijk&state=forged.state'));
  assert.match(bad.headers.get('location'), /finances=error/);
});

test('finish keeps the account only for the person the state names', async () => {
  const kept = [];
  const kicked = [];
  const deps = {
    ctx: { who: 'me' },
    exchange: async () => ({ email: 'me@gmail.com', refreshToken: 'r' }),
    save: async (ctx, email) => kept.push([ctx.who, email]), start: async () => 'scan-9', kick: async (uid, scan) => kicked.push([uid, scan]),
  };
  assert.deepEqual(await finish({ uid: UID }, { code: 'abcdefghijk', state: makeState(UID) }, deps), { ok: true, email: 'me@gmail.com' });
  assert.deepEqual(kept, [['me', 'me@gmail.com']]);
  assert.deepEqual(kicked, [[UID, 'scan-9']]);
  // A link started by someone else's account: nothing is exchanged or kept.
  const other = makeState('99999999-2222-3333-4444-555555555555');
  await assert.rejects(finish({ uid: UID }, { code: 'abcdefghijk', state: other }, { ...deps, exchange: async () => { throw new Error('should not exchange'); } }), /someone else/);
  assert.equal(kept.length, 1);
});

test('gmailRefusal: a missing permission asks for a reconnect, rate limits retry', async () => {
  const { gmailRefusal } = await import('./finances.mjs');
  const scope = gmailRefusal(403, 'insufficientPermissions');
  assert.equal(scope.reconnect, true);
  assert.match(scope.message, /Connect it again/);
  assert.equal(gmailRefusal(403, '').reconnect, true);
  assert.equal(gmailRefusal(403, 'userRateLimitExceeded').retry, true);
  assert.equal(gmailRefusal(429, 'RESOURCE_EXHAUSTED').retry, true);
  assert.match(gmailRefusal(403, 'accessNotConfigured').message, /API is turned off/);
  assert.match(gmailRefusal(400, 'failedPrecondition').message, /isn’t turned on/);
  assert.equal(gmailRefusal(403, 'accessNotConfigured').reconnect, undefined);
});

test('listIds retries a rate-limited call, then reads', async () => {
  const { listIds } = await import('./finances.mjs');
  let calls = 0;
  const f = async () => {
    calls++;
    if (calls === 1) return new Response(JSON.stringify({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }), { status: 403 });
    return new Response(JSON.stringify({ messages: [{ id: 'abc' }] }), { status: 200 });
  };
  assert.deepEqual(await listIds('t', { f, max: 5 }), ['abc']);
  assert.equal(calls, 2);
});

test('keyFor: every key fits money.marks, including savings ideas and non-Latin names', async () => {
  const { keyFor, fixKey, KEY_RE, clean } = await import('./finances.mjs');
  const out = clean({
    recurring: [{ merchant: 'Netflix', amount: 15.49, currency: 'USD', cadence: 'monthly', status: 'active' }, { merchant: 'ネットフリックス', amount: 9, currency: 'USD', cadence: 'monthly', status: 'active' }],
    ideas: [{ kind: 'cancel', title: 'Drop the duplicate: music', detail: 'x', merchants: ['Spotify', 'Apple Music'] }, { kind: 'switch', title: 'Café plan', detail: 'y', merchants: [] }],
  });
  const keys = [...out.recurring, ...out.ideas].map((x) => x.key);
  assert.ok(keys.length >= 3);
  for (const k of keys) assert.match(k, KEY_RE);
  assert.match(keyFor('sub', '日本'), KEY_RE);
  assert.match(fixKey('save:cancel:apple music+spotify'), KEY_RE);
  assert.equal(fixKey('sub:netflix'), 'sub:netflix');
});

test('end to end: every finding a scan makes, and every one an older scan saved, can be marked', async () => {
  const { analyze } = await import('./finances.mjs');
  const claude = { beta: { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'record_findings', input: {
    recurring: [{ merchant: 'Spotify', amount: 11.99, currency: 'USD', cadence: 'monthly', status: 'active' }, { merchant: 'Ünïcode Gym', amount: 30, currency: 'USD', cadence: 'monthly', status: 'trial' }],
    ideas: [{ kind: 'duplicate', title: 'Two music apps', detail: 'Pick one.', merchants: ['Spotify', 'Apple Music'] }, { kind: 'annual', title: 'Pay yearly', detail: 'Cheaper.', merchants: [] }],
  } }] }) } } };
  const found = await analyze('digest', { claude, today: '2026-12-02', emails: [] });
  const old = { recurring: [{ key: 'sub:netflix' }], ideas: [{ key: 'save:duplicate:apple music+spotify' }] };
  const req = (body) => new Request('https://hive.test/api/finances/marks', { method: 'POST', body: JSON.stringify(body), headers: { authorization: 'Bearer t' } });
  const saved = [];
  const scanRow = { id: 's', result: old };
  const me = { verify: async () => ({ uid: UID }), context: () => ({ as: async (fn) => fn(Object.assign(async (strings, ...vals) => {
    const q = strings.join('?');
    if (q.includes('insert into money.marks')) { saved.push(vals[0]); return []; }
    if (q.includes("status = 'done'")) return [structuredClone(scanRow)];
    return [];
  }, { json: (v) => v })) }) };
  const res = await handle(new Request('https://hive.test/api/finances', { headers: { authorization: 'Bearer t' } }), {}, me);
  const got = (await res.json()).scan.result;
  const keys = [...found.recurring, ...found.ideas, ...got.recurring, ...got.ideas].map((x) => x.key);
  assert.equal(keys.length, 6);
  for (const key of keys) assert.equal((await handle(req({ key, mark: 'hidden' }), {}, me)).status, 200, key);
  assert.equal(saved.length, 6);
});

test('a dev deploy’s state names its origin, and only dev origins are handed on', async () => {
  const { stateDevOrigin } = await import('./finances.mjs');
  const save = { ...process.env };
  Object.assign(process.env, { HIVE_CHANNEL: 'dev', DEPLOY_PRIME_URL: 'https://dev--fridge-board-7u23.netlify.app', HIVE_DEV_SIGNING_KEY: 'k' });
  delete process.env.HIVE_SIGNING_KEY;
  try {
    assert.equal(stateDevOrigin(makeState(UID)), 'https://dev--fridge-board-7u23.netlify.app');
    const evil = `${Buffer.from(JSON.stringify({ u: UID, o: 'https://evil.example' })).toString('base64url')}.x`;
    assert.equal(stateDevOrigin(evil), null);
    assert.equal(stateDevOrigin('garbage'), null);
  } finally { process.env = save; }
  assert.equal(stateDevOrigin(makeState(UID, { secret: 'k' })), null);
});
