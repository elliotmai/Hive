/*
 * POST /api/brain/report   Authorization: Bearer hb_…   { node, event?, knowledge?, ... }
 * POST /api/brain/message  Authorization: Bearer hb_…   { to?, body, reply_to?, from? }
 * POST /api/brain/inbox    Authorization: Bearer hb_…   { all?, limit? }
 * POST /api/brain/stream   Authorization: Bearer hb_…   { session, items }  a session's live steps
 *
 * Where every session, agent and app reports what it is doing to Hive Brain.
 * The shape is documented on brain.report in
 * supabase/migrations/20261128000000_brain.sql; netlify/lib/brain.mjs checks
 * the request.
 *
 * Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. The `brain` schema
 * must be in the Supabase project's exposed schemas (API settings).
 */
import { json } from '../lib/shared.mjs';
import { admin } from '../lib/household.mjs';
import { brainCaller, handleInbox, handleMessage, handleReport, handleStream } from '../lib/brain.mjs';

export default async (req) => {
  const a = admin();
  if (!a) return json(503, { error: 'Supabase is not set up on this site' });
  const path = new URL(req.url).pathname.replace(/\/+$/, '');
  const handle = path.endsWith('/message') ? handleMessage : path.endsWith('/inbox') ? handleInbox : path.endsWith('/stream') ? handleStream : handleReport;
  const { status, body } = await handle(req, brainCaller(a));
  return json(status, body);
};

export const config = { path: ['/api/brain/report', '/api/brain/message', '/api/brain/inbox', '/api/brain/stream'] };
