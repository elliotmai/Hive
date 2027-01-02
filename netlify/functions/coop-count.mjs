/* POST /api/coop-count: chicken headcount from one coop picture (netlify/lib/coopCount.mjs). */
import Anthropic from '@anthropic-ai/sdk';
import { brainCaller } from '../lib/brain.mjs';
import { admin } from '../lib/household.mjs';
import { env } from '../lib/shared.mjs';
import { handleCoopCount, rpcTick } from '../lib/coopCount.mjs';

export default async (req) => {
  const a = admin();
  if (!a) return new Response(JSON.stringify({ error: 'Coop counting is not set up.' }), { status: 503, headers: { 'content-type': 'application/json' } });
  return handleCoopCount(req, {
    env: { COOP_COUNT_KEY_HASH: env('COOP_COUNT_KEY_HASH'), ANTHROPIC_API_KEY: env('ANTHROPIC_API_KEY'), COOP_COUNT_DAILY: env('COOP_COUNT_DAILY'), COOP_MODEL: env('COOP_MODEL') },
    tick: rpcTick(brainCaller(a)),
    claude: new Anthropic({ timeout: 25000, maxRetries: 1 }),
  });
};

export const config = { path: ['/api/coop-count'] };
