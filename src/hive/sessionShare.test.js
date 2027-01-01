import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionValue, withoutRefresh, faceCookieValue } from './sessionShare.js';

const enc = (o) => 'base64-' + Buffer.from(JSON.stringify(o)).toString('base64url');
const session = { access_token: 'a.b.c', refresh_token: 'r123', expires_at: 2000000000, user: { id: 'u1', email: 'e@x.com' } };

test('chunks of the session cookie are joined in order', () => {
  const v = enc(session);
  const cut = Math.floor(v.length / 2);
  const jar = `x=1; hive-auth.1=${encodeURIComponent(v.slice(cut))}; hive-auth.0=${encodeURIComponent(v.slice(0, cut))}; hive-auth-flows-code-verifier=zzz`;
  assert.equal(sessionValue(jar), v);
  assert.equal(sessionValue(`hive-auth=${encodeURIComponent(v)}`), v);
  assert.equal(sessionValue('a=b'), null);
});

test('the copy for an app has no refresh token', () => {
  const out = withoutRefresh(enc(session));
  const back = JSON.parse(Buffer.from(out.slice(7), 'base64url').toString());
  assert.equal(back.refresh_token, '');
  assert.equal(back.access_token, 'a.b.c');
  assert.equal(back.user.id, 'u1');
});

test('anything that is not a session is refused', () => {
  assert.equal(withoutRefresh(null), null);
  assert.equal(withoutRefresh('nope'), null);
  assert.equal(withoutRefresh('base64-!!!'), null);
  assert.equal(withoutRefresh(enc({ access_token: 'x' })), null);
});

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => `${b64({ alg: 'ES256' })}.${b64(claims)}.sig`;

test('a face sign-in becomes a cookie value with no refresh token and the person in it', () => {
  const v = faceCookieValue({ access_token: jwt({ sub: 'u-1', email: 'a@b.c', exp: 4102444800 }), refresh_token: 'secret' });
  assert.ok(v.startsWith('base64-'));
  const s = JSON.parse(Buffer.from(v.slice(7), 'base64url').toString());
  assert.equal(s.refresh_token, '');
  assert.equal(s.user.id, 'u-1');
  assert.ok(!JSON.stringify(s).includes('secret'));
});

test('an unreadable face token gives nothing', () => {
  assert.equal(faceCookieValue({ access_token: 'nope' }), null);
  assert.equal(faceCookieValue(null), null);
});
