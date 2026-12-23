/*
 * POST /api/brain/voice: say it to Hive from an Apple Shortcut (netlify/lib/voice.mjs).
 *   Authorization: Bearer hb_… (the person's brain key)
 *   body: { "text": "add work with Katy to my tasks" }  (or the words as plain text)
 *   → plain text to speak.
 */
import { admin } from '../lib/household.mjs';
import { brainCaller } from '../lib/brain.mjs';
import { signingKey } from '../lib/screens.mjs';
import { handleVoice } from '../lib/voice.mjs';

export default async (req) => {
  const a = admin();
  if (!a) return new Response('Hive is not set up for voice yet.\n', { status: 503 });
  return handleVoice(req, { secret: signingKey(), call: brainCaller(a) });
};

export const config = { path: ['/api/brain/voice'] };
