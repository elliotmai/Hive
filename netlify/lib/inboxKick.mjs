/*
 * Starting the inbox watcher's background run (netlify/functions/inbox-run.mjs),
 * from the half-hourly schedule or a person's "Check now". The run only
 * starts for a request carrying this key, made from HIVE_SIGNING_KEY, so
 * nobody outside can spend Claude calls on it.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from './shared.mjs';

export const RUN_PATH = '/api/inbox/run-background';

export function runKey(secret = (env('HIVE_SIGNING_KEY') || env('HIVE_DEV_SIGNING_KEY'))) {
  if (!secret) return null;
  return createHmac('sha256', secret).update('hive-inbox-run').digest('hex');
}

export function keyOk(given, secret) {
  const want = runKey(secret);
  if (!want || typeof given !== 'string' || given.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(want));
}

/** Ask for a run: everyone, or `only` one person. True when Netlify took it (202). */
export async function kickInbox({ only = null, f = fetch, base = env('URL', 'https://hive.flyingdoublemranch.com') } = {}) {
  const key = runKey();
  if (!key) return false;
  try {
    const res = await f(`${base.replace(/\/$/, '')}${RUN_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-inbox-key': key },
      body: JSON.stringify(only ? { only } : {}),
      signal: AbortSignal.timeout(8000),
    });
    return res.status === 202 || res.ok;
  } catch (e) {
    console.warn('[inbox] could not start a run:', e.message);
    return false;
  }
}
