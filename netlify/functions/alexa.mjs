/*
 * POST /api/alexa: the "Alexa, open Hive" skill (netlify/lib/alexa.mjs,
 * docs/alexa-hive-skill.md). Only Amazon's signed requests for our skill are
 * answered; it acts as the household (ALEXA_POD_USER, a household screen account).
 */
import { brainCaller } from '../lib/brain.mjs';
import { admin } from '../lib/household.mjs';
import { env } from '../lib/shared.mjs';
import { handleAlexa } from '../lib/alexa.mjs';

export default async (req) => {
  const a = admin();
  if (!a) return new Response(JSON.stringify({ error: 'Hive is not set up for Alexa yet.' }), { status: 503, headers: { 'content-type': 'application/json' } });
  return handleAlexa(req, {
    call: brainCaller(a),
    env: { ALEXA_SKILL_ID: env('ALEXA_SKILL_ID'), ALEXA_POD_USER: env('ALEXA_POD_USER'), ALEXA_ALLOWED_USERS: env('ALEXA_ALLOWED_USERS'), ALEXA_MODEL: env('ALEXA_MODEL') },
  });
};

export const config = { path: ['/api/alexa'] };
