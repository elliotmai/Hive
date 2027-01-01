/*
 * Is this request really from Alexa, for our skill? (Amazon's rules:
 * https://developer.amazon.com/docs/custom-skills/host-a-custom-skill-as-a-web-service.html)
 *
 *   1. SignatureCertChainUrl is https://s3.amazonaws.com/echo.api/..., port 443 if any.
 *   2. That file is a PEM chain whose first certificate is in date, names
 *      echo-api.amazon.com, and chains up to a public root.
 *   3. Signature-256 is that certificate's RSA-SHA256 signature over the raw body.
 *   4. The request's timestamp is within 150 seconds.
 *   5. The application id is OUR skill's (ALEXA_SKILL_ID). Without one set,
 *      every request is refused: a skill that answers anyone is not ours.
 *
 * Everything that touches the network or the clock is a parameter, so the
 * tests run with made-up certificates.
 */
import { X509Certificate, createVerify } from 'node:crypto';
import { rootCertificates } from 'node:tls';

export const MAX_AGE_SECONDS = 150;
const CERT_HOST = 's3.amazonaws.com';
const CERT_SAN = 'echo-api.amazon.com';
const CERT_TTL_MS = 60 * 60 * 1000;

export class Refused extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/** True for https://s3.amazonaws.com[:443]/echo.api/... with no userinfo and no dot-dot tricks. */
export function certUrlOk(raw) {
  let u;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'https:' || u.hostname.toLowerCase() !== CERT_HOST) return false;
  if (u.port && u.port !== '443') return false;
  if (u.username || u.password) return false;
  return u.pathname.startsWith('/echo.api/');
}

const cache = new Map();
const pemChain = (text) => (text.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || []).map((p) => new X509Certificate(p));

const publicRoots = () => rootCertificates.map((p) => new X509Certificate(p));

/** The chain must be in date, each certificate issued by the next, and the last one by a public root. */
export function chainOk(chain, now = Date.now(), roots = publicRoots()) {
  if (!chain.length) return false;
  const [leaf] = chain;
  if (!leaf.checkHost(CERT_SAN)) return false;
  for (const c of chain) {
    if (now < Date.parse(c.validFrom) || now > Date.parse(c.validTo)) return false;
  }
  for (let i = 0; i < chain.length - 1; i += 1) {
    if (!chain[i].checkIssued(chain[i + 1]) || !chain[i].verify(chain[i + 1].publicKey)) return false;
  }
  const top = chain[chain.length - 1];
  return roots.some((r) => (top.fingerprint256 === r.fingerprint256) || (top.checkIssued(r) && top.verify(r.publicKey)));
}

async function loadChain(url, fetcher, now, roots) {
  const hit = cache.get(url);
  if (hit && now - hit.at < CERT_TTL_MS && chainOk(hit.chain, now, roots)) return hit.chain;
  const res = await fetcher(url);
  if (!res.ok) throw new Refused('Could not read the certificate.');
  const chain = pemChain(await res.text());
  if (!chainOk(chain, now, roots)) throw new Refused('Untrusted certificate.');
  cache.set(url, { chain, at: now });
  return chain;
}

/**
 * Returns the parsed request body, or throws Refused (400 for a bad request,
 * 403 for a request that is not ours).
 */
export async function verifyAlexa(req, rawBody, {
  skillId, now = Date.now(), fetcher = (u) => fetch(u, { signal: AbortSignal.timeout(4000) }), roots,
} = {}) {
  if (!skillId) throw new Refused('The skill is not set up.', 503);
  const url = req.headers.get('signaturecertchainurl') || '';
  const sig = req.headers.get('signature-256') || '';
  if (!certUrlOk(url) || !sig) throw new Refused('Not an Alexa request.', 400);
  let body;
  try { body = JSON.parse(rawBody); } catch { throw new Refused('Not an Alexa request.', 400); }
  const stamp = Date.parse(body?.request?.timestamp || '');
  if (!Number.isFinite(stamp) || Math.abs(now - stamp) > MAX_AGE_SECONDS * 1000) throw new Refused('Request too old.', 400);
  let chain;
  try { chain = await loadChain(url, fetcher, now, roots); } catch (e) {
    throw e instanceof Refused ? e : new Refused('Could not check the certificate.', 400);
  }
  const ok = createVerify('RSA-SHA256').update(rawBody).verify(chain[0].publicKey, sig, 'base64');
  if (!ok) throw new Refused('Bad signature.', 400);
  const appId = body?.session?.application?.applicationId || body?.context?.System?.application?.applicationId;
  if (appId !== skillId) throw new Refused('That is not our skill.', 403);
  return body;
}

export const clearCertCache = () => cache.clear();
