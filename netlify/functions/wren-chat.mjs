/*
 * POST /api/wren/chat  { message, history, snapshot } -> { reply, redirected }
 * See netlify/lib/wrenChat.mjs for what this does and the guards that keep chat from steering Wren.
 */
import { corsFor } from '../lib/appCors.mjs';
import { ChatOff, allowed, chat } from '../lib/wrenChat.mjs';
import { json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';
import { admin } from '../lib/household.mjs';
import { brainCaller, brainRpc } from '../lib/brain.mjs';

export const config = { path: '/api/wren/chat' };

/** Keep the exchange as a transcript (brain.wren_chats) so the household's Claudes can learn from it. Never fails the chat. */
export async function saveChat(entry) {
  try {
    const a = admin();
    if (!a) return false;
    const r = await brainRpc(brainCaller(a), 'save_wren_chat', { p: entry });
    return r.status === 200;
  } catch (e) {
    console.error('[wren-chat] could not save transcript:', e.message);
    return false;
  }
}

export async function handle(req, { verify = verifySupabaseToken, talk = chat, ok = allowed, save = saveChat } = {}) {
  if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person to chat with Wren.' });
  const body = await req.json().catch(() => ({}));
  if (!String(body?.message ?? '').trim()) return json(400, { error: 'Say something first.' });
  if (!ok(person.uid)) return json(429, { error: 'I need a breather. Try again in a little while.' });
  try {
    const out = await talk({ message: body.message, history: body.history, snapshot: body.snapshot });
    await save({ person: person.uid, session: String(body.session ?? '').slice(0, 80), message: body.message, reply: out.reply, redirected: !!out.redirected });
    return json(200, out);
  } catch (e) {
    if (e instanceof ChatOff) return json(503, { off: true, error: 'Chat is not switched on yet.' });
    console.error('[wren-chat]', e.message);
    return json(502, { error: 'I couldn’t answer just now. Try again in a moment.' });
  }
}

export default corsFor((req) => handle(req));
