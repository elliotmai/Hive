import test from 'node:test';
import assert from 'node:assert/strict';
import { faceSession, sessionIdOf, MAX_PER_HOUR } from './faceSession.mjs';

const P = '11111111-1111-1111-1111-111111111111', S = '22222222-2222-2222-2222-222222222222';
const SID = '33333333-3333-3333-3333-333333333333';
const jwt = `x.${Buffer.from(JSON.stringify({ session_id: SID })).toString('base64url')}.y`;
const screen = { uid: S, screen: 'H' };
const members = async () => [{ id: P, email: 'p@example.com' }, { id: 'someone-else', email: '' }];
const fake = (recent = []) => {
  const seen = [];
  const call = async (path, init = {}) => {
    seen.push([path, init.method || 'GET']);
    if (path.startsWith('/rest/v1/face_sessions?')) return recent;
    if (path.includes('generate_link')) return { hashed_token: 'tok' };
    if (path.includes('/verify')) return { access_token: jwt, refresh_token: 'r', expires_in: 3600 };
    return null;
  };
  return { call, seen };
};

test('reads the session id from a token', () => assert.equal(sessionIdOf(jwt), SID));
test('a person (not a screen) is refused', async () => {
  await assert.rejects(faceSession({ uid: P }, P, { call: fake().call, members }), { status: 403 });
});
test('someone outside the household is refused', async () => {
  await assert.rejects(faceSession(screen, '44444444-4444-4444-4444-444444444444', { call: fake().call, members }), { status: 403 });
});
test('too many in an hour is refused', async () => {
  await assert.rejects(faceSession(screen, P, { call: fake(new Array(MAX_PER_HOUR).fill({})).call, members }), { status: 429 });
});
test('records the session before handing it out', async () => {
  const f = fake();
  const out = await faceSession(screen, P, { call: f.call, members });
  assert.equal(out.refresh_token, 'r');
  assert.deepEqual(f.seen.at(-1), ['/rest/v1/face_sessions', 'POST']);
});
test('a session that cannot be recorded is not handed out', async () => {
  const f = fake();
  const call = (p, i) => (i?.method === 'POST' && p === '/rest/v1/face_sessions' ? Promise.reject(new Error('no')) : f.call(p, i));
  await assert.rejects(faceSession(screen, P, { call, members }), { status: 502 });
});

import { isFaceSession } from './faceSession.mjs';
const res = (rows, ok = true) => async () => ({ ok, status: ok ? 200 : 500, json: async () => rows });
const env2 = { url: 'http://x', key: 'k' };
test('a recorded session is a face', async () => assert.equal(await isFaceSession({ session_id: 'a1' }, { ...env2, fetcher: res([{ session_id: 'a1' }]) }), true));
test('an ordinary session is not', async () => assert.equal(await isFaceSession({ session_id: 'a2' }, { ...env2, fetcher: res([]) }), false));
test('a failed check counts as a face', async () => assert.equal(await isFaceSession({ session_id: 'a3' }, { ...env2, fetcher: res([], false) }), true));
test('a screen is never a face', async () => assert.equal(await isFaceSession({ session_id: 'a4', screen: 'H' }, { ...env2, fetcher: res([{}]) }), false));
