/*
 * GET /api/hive/public-key: the public half of the key that signs passes, in
 * HIVE_PUBLIC_KEY's format, so an app's dev deploy can be pointed at it. Only
 * on branch deploys (which sign with HIVE_DEV_SIGNING_KEY); production answers
 * 404. Public by nature; the private key never leaves.
 */
import { publicKeyOf } from '../lib/hiveAssertion.mjs';
import { env } from '../lib/shared.mjs';

export default async () => {
  const key = !env('HIVE_SIGNING_KEY') && env('HIVE_DEV_SIGNING_KEY');
  if (!key) return new Response('Not found', { status: 404 });
  try {
    return new Response(JSON.stringify({ HIVE_PUBLIC_KEY: publicKeyOf(key) }), { headers: { 'content-type': 'application/json' } });
  } catch {
    return new Response('Not found', { status: 404 });
  }
};

export const config = { path: ['/api/hive/public-key'] };
