/*
 * Wander's chat assistant (netlify/lib/wanderChat.mjs), called by Wander with
 * the person's Hive session:
 *
 *   POST /api/wander/chat          { messages: [{ role, content }], images?: [{ media_type, data }] }
 *                                  → { reply, drafts: [{ id, summary }] }
 *   POST /api/wander/chat/confirm  { draft_id } → { ok, text }
 *
 * Claude only drafts; a draft is saved when the person confirms it here.
 */
import { callAction, contextFor } from '../lib/actions/index.mjs';
import { isAppOrigin, json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';
import { askState, askTurn } from '../lib/ask.mjs';
import { buildMessages, chatTurn, confirmDraft, newClaude } from '../lib/wanderChat.mjs';

export const config = { path: ['/api/wander/chat', '/api/wander/chat/confirm'] };

const cors = (req) => {
  const o = req.headers.get('origin') || '';
  return isAppOrigin(o) ? { 'access-control-allow-origin': o, vary: 'origin' } : {};
};

export async function handle(req, { verify = verifySupabaseToken, context = contextFor, claude, turn = chatTurn, confirm = confirmDraft } = {}) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors(req), 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type, authorization', 'access-control-max-age': '86400' } });
  }
  const res = await run(req, { verify, context, claude, turn, confirm });
  for (const [k, v] of Object.entries(cors(req))) res.headers.set(k, v);
  return res;
}

async function run(req, { verify, context, claude, turn, confirm }) {
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token, { allowFace: true }); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person to use the assistant.' });
  const body = await req.json().catch(() => ({}));
  const path = new URL(req.url).pathname.replace(/\/$/, '');
  try {
    if (path.endsWith('/confirm')) {
      if (!/^[0-9a-fA-F-]{36}$/.test(String(body?.draft_id || ''))) return json(400, { error: 'Missing draft.' });
      return json(200, await confirm(person, body.draft_id, { context }));
    }
    const built = buildMessages(body);
    if (built.error) return json(400, { error: built.error });
    const ctx = context(person);
    const run = (name, input) => callAction(name, input, { person, context: () => ctx });
    // Wander's own endpoint now runs on Ask Hive (the same assistant, with the person's facts).
    const facts = turn === chatTurn ? (await askState(ctx).catch(() => ({ facts: [] }))).facts : [];
    const out = turn === chatTurn
      ? await askTurn('wander', built.messages, person, { claude: claude || newClaude(), run, facts })
      : await turn(built.messages, person, { claude: claude || newClaude(), run });
    return json(200, { reply: out.reply, drafts: out.drafts });
  } catch (e) {
    console.error('[wander-chat]', e.message);
    return json(500, { error: 'The assistant couldn\'t finish that. Try again in a moment.' });
  }
}

export default (req) => handle(req);
