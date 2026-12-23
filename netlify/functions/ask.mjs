/*
 * Ask Hive (netlify/lib/ask.mjs), called by every app's Ask bar with the
 * person's Hive session:
 *
 *   POST /api/ask          { app, messages: [{ role, content }], images?: [{ media_type, data }] }
 *                          → { reply, drafts: [{ id, summary }] }
 *                          With `accept: application/x-ndjson` it streams lines:
 *                          { status } while it works, then { reply, drafts } (or { error }).
 *   POST /api/ask/confirm  { draft_id } → { ok, text }
 *   GET  /api/ask/facts    → { facts: [{ id, fact }] }
 *   DELETE /api/ask/facts  { id } → { ok }
 *
 * Claude only drafts; a draft is saved when the person confirms it here.
 */
import { callAction, contextFor } from '../lib/actions/index.mjs';
import { listFacts } from '../lib/actions/facts.mjs';
import { DAILY_CAP, APPS, askState, askTurn, buildMessages, confirmDraft, logAsk, newClaude } from '../lib/ask.mjs';
import { isAppOrigin, json } from '../lib/shared.mjs';
import { verifySupabaseToken } from '../lib/supabaseToken.mjs';

export const config = { path: ['/api/ask', '/api/ask/confirm', '/api/ask/facts'] };

const cors = (req) => {
  const o = req.headers.get('origin') || '';
  return isAppOrigin(o) ? { 'access-control-allow-origin': o, vary: 'origin' } : {};
};
const ndjson = (stream) => new Response(stream, { headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' } });

export async function handle(req, deps = {}) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors(req), 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': 'content-type, authorization, accept', 'access-control-max-age': '86400' } });
  }
  const res = await route(req, { verify: verifySupabaseToken, context: contextFor, turn: askTurn, confirm: confirmDraft, state: askState, log: logAsk, ...deps });
  for (const [k, v] of Object.entries(cors(req))) res.headers.set(k, v);
  return res;
}

async function route(req, { verify, context, claude, turn, confirm, state, log }) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let person;
  try { person = await verify(token); } catch { return json(401, { error: 'Sign in to Hive first.' }); }
  if (person.screen) return json(403, { error: 'Sign in as a person to ask Hive.' });
  const path = new URL(req.url).pathname.replace(/\/$/, '');
  try {
    if (path.endsWith('/facts')) {
      const ctx = context(person);
      if (req.method === 'GET') return json(200, { facts: await listFacts(ctx) });
      if (req.method === 'DELETE') {
        const body = await req.json().catch(() => ({}));
        if (!/^[0-9a-fA-F-]{36}$/.test(String(body?.id || ''))) return json(400, { error: 'Missing fact.' });
        await ctx.as((tx) => tx`delete from brain.ask_facts where id = ${body.id}`);
        return json(200, { ok: true });
      }
      return json(405, { error: 'Not allowed' });
    }
    if (req.method !== 'POST') return json(405, { error: 'Not allowed' });
    const body = await req.json().catch(() => ({}));
    if (path.endsWith('/confirm')) {
      if (!/^[0-9a-fA-F-]{36}$/.test(String(body?.draft_id || ''))) return json(400, { error: 'Missing draft.' });
      return json(200, await confirm(person, body.draft_id, { context }));
    }
    const app = String(body?.app || '');
    if (!APPS[app] || APPS[app].autoSave) return json(400, { error: 'Hive can\'t be asked from here yet.' });
    const built = buildMessages(body);
    if (built.error) return json(400, { error: built.error });
    const ctx = context(person);
    const st = await state(ctx);
    if (st.today >= DAILY_CAP) return json(429, { error: 'That\'s a lot of questions for one day. Try again tomorrow.' });
    const runTool = (name, input) => callAction(name, input, { person, context: () => ctx });
    const started = Date.now();
    const work = async (onStatus) => {
      try {
        const out = await turn(app, built.messages, person, { claude: claude || newClaude(), run: runTool, facts: st.facts, onStatus });
        await log(ctx, app, { tools: out.tools, drafts: out.drafts.length, ms: Date.now() - started });
        return { reply: out.reply, drafts: out.drafts };
      } catch (e) {
        await log(ctx, app, { ok: false, ms: Date.now() - started });
        throw e;
      }
    };
    if (!(req.headers.get('accept') || '').includes('x-ndjson')) return json(200, await work(() => {}));
    const enc = new TextEncoder();
    return ndjson(new ReadableStream({
      async start(c) {
        const send = (o) => c.enqueue(enc.encode(`${JSON.stringify(o)}\n`));
        try {
          send({ status: 'Thinking' });
          send(await work((status) => send({ status })));
        } catch (e) {
          console.error('[ask]', e.message);
          send({ error: 'The assistant couldn\'t finish that. Try again in a moment.' });
        }
        c.close();
      },
    }));
  } catch (e) {
    console.error('[ask]', e.message);
    return json(500, { error: 'The assistant couldn\'t finish that. Try again in a moment.' });
  }
}

export default (req) => handle(req);
