/* GET /api/coop-flock: the coop's flock size from GalaxyFarm (netlify/lib/coopCount.mjs). */
import { brainCaller } from '../lib/brain.mjs';
import { admin } from '../lib/household.mjs';
import { env } from '../lib/shared.mjs';
import { handleCoopFlock, rpcFlock } from '../lib/coopCount.mjs';

export default async (req) => {
  const a = admin();
  if (!a) return new Response(JSON.stringify({ error: 'Coop counting is not set up.' }), { status: 503, headers: { 'content-type': 'application/json' } });
  return handleCoopFlock(req, { env: { COOP_COUNT_KEY_HASH: env('COOP_COUNT_KEY_HASH') }, flock: rpcFlock(brainCaller(a)) });
};

export const config = { path: ['/api/coop-flock'] };
