/*
 * /api/plugs: Home Assistant collects plug requests and reports back
 * (netlify/lib/plugQueue.mjs, docs/alexa-plugs.md). Its own key, nothing else.
 */
import { brainCaller } from '../lib/brain.mjs';
import { admin } from '../lib/household.mjs';
import { env } from '../lib/shared.mjs';
import { handlePlugs, rpcStore } from '../lib/plugQueue.mjs';

export default async (req) => {
  const a = admin();
  if (!a) return new Response(JSON.stringify({ error: 'The plug queue is not set up.' }), { status: 503, headers: { 'content-type': 'application/json' } });
  return handlePlugs(req, { env: { PLUG_QUEUE_KEY_HASH: env('PLUG_QUEUE_KEY_HASH'), PLUG_HOUSEHOLD_ID: env('PLUG_HOUSEHOLD_ID') }, store: rpcStore(brainCaller(a)) });
};

export const config = { path: ['/api/plugs', '/api/plugs/report'] };
