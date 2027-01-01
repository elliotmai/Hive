import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { X509Certificate, createSign } from 'node:crypto';
import { certUrlOk, chainOk, clearCertCache, verifyAlexa, Refused } from './alexaVerify.mjs';

const URL_OK = 'https://s3.amazonaws.com/echo.api/echo-api-cert-12.pem';
const SKILL = 'amzn1.ask.skill.test';
let pki;

// A made-up root and a leaf for echo-api.amazon.com, built with openssl.
before(() => {
  const d = mkdtempSync(join(tmpdir(), 'alexa-'));
  const sh = (...a) => execFileSync('openssl', a, { cwd: d, stdio: 'pipe' });
  const make = (name, days, san) => {
    sh('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.pem`, '-days', String(days), '-subj', `/CN=${name}`);
    return san;
  };
  make('root', 30);
  sh('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'leaf.key', '-out', 'leaf.csr', '-subj', '/CN=echo-api.amazon.com');
  writeFileSync(join(d, 'ext.cnf'), 'subjectAltName=DNS:echo-api.amazon.com\n');
  sh('x509', '-req', '-in', 'leaf.csr', '-CA', 'root.pem', '-CAkey', 'root.key', '-CAcreateserial', '-out', 'leaf.pem', '-days', '30', '-extfile', 'ext.cnf');
  sh('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'bad.key', '-out', 'bad.csr', '-subj', '/CN=example.com');
  writeFileSync(join(d, 'ext2.cnf'), 'subjectAltName=DNS:example.com\n');
  sh('x509', '-req', '-in', 'bad.csr', '-CA', 'root.pem', '-CAkey', 'root.key', '-CAcreateserial', '-out', 'bad.pem', '-days', '30', '-extfile', 'ext2.cnf');
  const rd = (f) => readFileSync(join(d, f), 'utf8');
  pki = { leafPem: rd('leaf.pem'), rootPem: rd('root.pem'), leafKey: rd('leaf.key'), badPem: rd('bad.pem'), badKey: rd('bad.key') };
});

const stamp = (ms = 0) => new Date(Date.now() + ms).toISOString();
const sign = (key, body) => createSign('RSA-SHA256').update(body).sign(key, 'base64');
const bodyOf = (over = {}) => JSON.stringify({ session: { application: { applicationId: SKILL } }, request: { type: 'LaunchRequest', timestamp: stamp(), ...over } });
const mk = (raw, { sig, url = URL_OK } = {}) => new Request('https://hive.test/api/alexa', { method: 'POST', headers: { signaturecertchainurl: url, ...(sig ? { 'signature-256': sig } : {}) }, body: raw });
const fetcher = (pem) => async () => ({ ok: true, text: async () => pem });

test('only Amazon\'s certificate address is accepted', () => {
  assert.ok(certUrlOk(URL_OK));
  assert.ok(certUrlOk('https://S3.AMAZONAWS.COM:443/echo.api/x.pem'));
  for (const bad of ['http://s3.amazonaws.com/echo.api/x.pem', 'https://s3.amazonaws.com:8443/echo.api/x.pem', 'https://s3.amazonaws.com/EcHo.api/x.pem', 'https://s3.amazonaws.com/echo.api/../evil/x.pem', 'https://evil.com/echo.api/x.pem', 'https://s3.amazonaws.com.evil.com/echo.api/x.pem', 'https://user@s3.amazonaws.com/echo.api/x.pem', 'nonsense']) assert.ok(!certUrlOk(bad), bad);
});

test('a good request from our skill passes', async () => {
  clearCertCache();
  const raw = bodyOf();
  const out = await verifyAlexa(mk(raw, { sig: sign(pki.leafKey, raw) }), raw, { skillId: SKILL, fetcher: fetcher(pki.leafPem), roots: [new X509Certificate(pki.rootPem)] });
  assert.equal(out.request.type, 'LaunchRequest');
});

const refuses = async (raw, opts, status) => {
  clearCertCache();
  await assert.rejects(() => verifyAlexa(mk(raw, opts.req), raw, opts.v), (e) => e instanceof Refused && (!status || e.status === status));
};
const good = () => ({ skillId: SKILL, fetcher: fetcher(pki.leafPem), roots: [new X509Certificate(pki.rootPem)] });

test('a request for another skill is refused', async () => {
  const raw = JSON.stringify({ session: { application: { applicationId: 'amzn1.ask.skill.other' } }, request: { type: 'LaunchRequest', timestamp: stamp() } });
  await refuses(raw, { req: { sig: sign(pki.leafKey, raw) }, v: good() }, 403);
});

test('with no skill id set, everything is refused', async () => {
  const raw = bodyOf();
  await refuses(raw, { req: { sig: sign(pki.leafKey, raw) }, v: { ...good(), skillId: '' } }, 503);
});

test('a changed body, a wrong signature or a missing signature is refused', async () => {
  const raw = bodyOf();
  await refuses(raw, { req: { sig: sign(pki.leafKey, `${raw} `) }, v: good() }, 400);
  await refuses(raw, { req: { sig: sign(pki.badKey, raw) }, v: good() }, 400);
  await refuses(raw, { req: {}, v: good() }, 400);
});

test('an old or future timestamp is refused', async () => {
  for (const ms of [-151000, 151000]) {
    const raw = bodyOf({ timestamp: stamp(ms) });
    await refuses(raw, { req: { sig: sign(pki.leafKey, raw) }, v: good() }, 400);
  }
  const raw = bodyOf({ timestamp: undefined });
  await refuses(raw, { req: { sig: sign(pki.leafKey, raw) }, v: good() }, 400);
});

test('a certificate for another name, or from an unknown root, or out of date, is refused', async () => {
  const raw = bodyOf();
  await refuses(raw, { req: { sig: sign(pki.badKey, raw) }, v: { ...good(), fetcher: fetcher(pki.badPem) } }, 400);
  await refuses(raw, { req: { sig: sign(pki.leafKey, raw) }, v: { ...good(), roots: [] } }, 400);
  clearCertCache();
  const later = Date.now() + 90 * 86400000;
  const lateRaw = bodyOf({ timestamp: stamp(90 * 86400000) });
  await assert.rejects(() => verifyAlexa(mk(lateRaw, { sig: sign(pki.leafKey, lateRaw) }), lateRaw, { ...good(), now: later }), (e) => e instanceof Refused && /certificate/i.test(e.message));
});

test('chainOk wants a chain', () => {
  assert.equal(chainOk([], Date.now(), []), false);
});
