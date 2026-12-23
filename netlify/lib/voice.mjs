/*
 * Hive Voice: POST /api/brain/voice, for an Apple Shortcut ("Hey Siri, tell
 * Hive ..."). The Shortcut sends the dictated words with the person's brain
 * key and speaks the plain-text reply. Claude's own Siri chat cannot show an
 * approval screen, so writes from there are refused; this route does not go
 * through Claude's app at all.
 *
 * What it can do is deliberately small: read a few things, and SAVE three
 * kinds of add straight away (a task, a note, a shopping item) because there
 * is nobody to tap Confirm. Every other tool in the voice app is read-only,
 * and `confirm`, deletes and messages to people do not exist here. Each save
 * still goes through the same draft-then-commit code as every other write
 * (keyed, so a retry saves nothing twice).
 *
 * The key is only ever read from the Authorization header: never a URL, a
 * query string, a log line or a reply. 20 asks per 10 minutes per person,
 * plus Ask Hive's daily cap.
 */
import { callAction, contextFor } from './actions/index.mjs';
import { personFor } from './actions/person.mjs';
import { DAILY_CAP, askState, askTurn, logAsk, newClaude } from './ask.mjs';
import { callerHash } from './brainMcp.mjs';

export const SAVES_AT_ONCE = new Set(['task_add', 'note_add', 'kitchen_add_shopping']);
export const BURST_CAP = 20;
export const MAX_TEXT = 600;

const DRAFT_ID = /Draft id: ([0-9a-fA-F-]{36})/;
const plain = (status, text) => new Response(`${text}\n`, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

/** The dictated words: JSON { text } or a plain body. */
export async function wordsFrom(req) {
  const raw = (await req.text()).slice(0, 8000);
  const type = req.headers.get('content-type') || '';
  if (type.includes('json') || raw.trim().startsWith('{')) {
    try { const j = JSON.parse(raw); return typeof j?.text === 'string' ? j.text.trim() : ''; } catch { return ''; }
  }
  return raw.trim();
}

/**
 * Run a tool for the voice app. A save-at-once tool is confirmed in the same
 * breath; the result Claude sees is the confirm's, so it reports what was
 * really saved (or that it was not).
 */
export function voiceRunner({ call, h, person, ctx, run = callAction, context = contextFor }) {
  return async (name, input) => {
    const out = await run(name, input, { call, h, person, context: () => ctx });
    if (!SAVES_AT_ONCE.has(name) || out?.isError) return out;
    const id = DRAFT_ID.exec((out?.content || []).map((c) => c.text).join('\n'))?.[1];
    if (!id) return out;
    return run('confirm', { draft_id: id }, { call, h, person, context: () => ctx });
  };
}

export async function handleVoice(req, { secret, call, claude, turn = askTurn, run = callAction, context = contextFor, state = askState, log = logAsk, personOf = personFor } = {}) {
  if (req.method !== 'POST') return plain(405, 'Send your words with POST.');
  if (!secret) return plain(503, 'Hive is not set up for voice yet.');
  const h = callerHash(req, secret);
  if (!h) return plain(401, 'Hive does not know that key. Check the key in your Shortcut.');
  const text = (await wordsFrom(req)).slice(0, MAX_TEXT);
  if (!text) return plain(400, 'I did not hear anything to do.');
  let person;
  try { person = await personOf(call, h); } catch (e) {
    return e.revoked ? plain(401, 'That key was turned off. Make a new one in Hive.') : plain(503, 'Hive could not tell who you are. Try again in a moment.');
  }
  const ctx = context(person);
  try {
    const st = await state(ctx);
    if (st.today >= DAILY_CAP) return plain(429, 'That is a lot of asks for one day. Try again tomorrow.');
    const burst = await ctx.as((tx) => tx`select count(*)::int as n from brain.ask_log where app = 'voice' and created_at > now() - interval '10 minutes'`).catch(() => [{ n: 0 }]);
    if ((burst[0]?.n || 0) >= BURST_CAP) return plain(429, 'Slow down a little. Try again in a few minutes.');
    const started = Date.now();
    const out = await turn('voice', [{ role: 'user', content: text }], person, {
      claude: claude || newClaude(), run: voiceRunner({ call, h, person, ctx, run, context }), facts: st.facts,
    });
    await log(ctx, 'voice', { tools: out.tools, drafts: 0, ms: Date.now() - started });
    return plain(200, out.reply);
  } catch (e) {
    console.error('[voice]', e.message);
    await log(ctx, 'voice', { ok: false }).catch(() => {});
    return plain(500, 'Hive could not finish that. Try again in a moment.');
  }
}
