/*
 * "Alexa, open Hive": POST /api/alexa (netlify/functions/alexa.mjs).
 *
 * A custom Alexa skill that hands what you say to Ask Hive's "alexa" app
 * (netlify/lib/ask.mjs): the household's tasks, shopping, meals, pantry,
 * chores and trips, nothing personal. Rules:
 *
 *   - Only Amazon's signed requests for OUR skill get in (alexaVerify.mjs).
 *   - It acts as ONE dedicated Hive account, the speaker account, named by
 *     ALEXA_POD_USER (its account id, so there is no key to leak). Anyone in
 *     the room can talk to an Echo, so it never acts as a person.
 *   - Claude only drafts. A spoken "yes" in the same conversation saves what
 *     was drafted; "no" drops it. Nothing is saved without it.
 *   - Alexa gives a skill about 8 seconds. Answers use a fast model and are
 *     cut off at 6.3 s with a short apology instead of going silent.
 *   - 20 asks per 10 minutes, plus Ask Hive's daily cap.
 *
 * Environment: ALEXA_SKILL_ID (amzn1.ask.skill.…), ALEXA_POD_USER, optionally
 * ALEXA_ALLOWED_USERS (comma-separated Alexa user ids, to limit who can
 * talk to it) and ALEXA_MODEL.
 */
import { callAction, contextFor } from './actions/index.mjs';
import { personById } from './actions/person.mjs';
import { DAILY_CAP, askState, askTurn, logAsk, newClaude } from './ask.mjs';
import { verifyAlexa, Refused } from './alexaVerify.mjs';

export const MODEL = 'claude-haiku-5-5';
export const BURST_CAP = 20;
export const MAX_TEXT = 400;
export const SPEAK_MAX = 600;
export const DEADLINE_MS = 6300;
const MAX_HISTORY = 6;
const MAX_PENDING = 3;

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json;charset=UTF-8', 'cache-control': 'no-store' } });

/** Plain text for the speaker: no markdown or symbols, short. */
export function speakable(text) {
  const t = String(text || '')
    .replace(/[*#_`>~|]/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[\[\]]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[<>]/g, ' ')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length <= SPEAK_MAX) return t;
  const cut = t.slice(0, SPEAK_MAX);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '));
  return (end > 200 ? cut.slice(0, end + 1) : cut).trim();
}

const reply = (text, { end = false, reprompt, attrs = {} } = {}) => json(200, {
  version: '1.0',
  sessionAttributes: attrs,
  response: {
    outputSpeech: { type: 'PlainText', text: speakable(text) },
    ...(!end && reprompt ? { reprompt: { outputSpeech: { type: 'PlainText', text: reprompt } } } : {}),
    shouldEndSession: end,
  },
});

const EMPTY = () => json(200, { version: '1.0', response: {} });

let who = null;
/** The speaker account, looked up once in a while. */
async function podPerson({ uid, personOf }) {
  if (!/^[0-9a-fA-F-]{36}$/.test(String(uid || ''))) throw new Error('No speaker account set');
  if (who && who.uid === uid && Date.now() - who.at < 5 * 60 * 1000) return who;
  const person = await personOf(uid);
  if (!person?.email && !person?.name) throw new Error('Speaker account not found');
  who = { uid, person, at: Date.now() };
  return who;
}

export const clearPodCache = () => { who = null; };

const withDeadline = (work, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(Object.assign(new Error('slow'), { slow: true })), ms);
  work.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

/** Intents that carry words, and what to put back in front of them (Alexa keeps only the slot). */
export const SPOKEN = { AskIntent: '', AddIntent: 'Add ', WhatIntent: 'What ', WhenIntent: 'When ', WhoIntent: 'Who ', HowIntent: 'How ' };

const HELP = 'Ask me about your tasks, the shopping list, dinner, the pantry, farm chores or trips. You can also say add milk to the shopping list.';

/**
 * Handle one Alexa request. `deps` lets the tests replace everything that
 * touches the network.
 */
export async function handleAlexa(req, deps = {}) {
  const {
    env = {}, call, claude, turn = askTurn, run = callAction, context = contextFor, state = askState, log = logAsk,
    personOf = personById, verify = verifyAlexa, now = Date.now(), deadline = DEADLINE_MS,
  } = deps;
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const raw = (await req.text()).slice(0, 64 * 1024);
  let body;
  try {
    body = await verify(req, raw, { skillId: env.ALEXA_SKILL_ID, now });
  } catch (e) {
    if (e instanceof Refused) return json(e.status, { error: e.message });
    console.error('[alexa] verify', e.message);
    return json(400, { error: 'Could not check the request.' });
  }

  const allowed = String(env.ALEXA_ALLOWED_USERS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const userId = body?.session?.user?.userId || body?.context?.System?.user?.userId;
  if (allowed.length && !allowed.includes(userId)) return json(403, { error: 'Not your skill.' });

  const rq = body.request || {};
  const session = body.session || {};
  const attrs = session.attributes && typeof session.attributes === 'object' ? session.attributes : {};
  const open = session.new === false || rq.type === 'LaunchRequest';
  // A one-shot ("ask Hive ...") ends after the answer; an open conversation stays open.
  const wrap = (text, o = {}) => reply(text, { end: !open && !o.keep, reprompt: 'Anything else?', ...o });

  if (rq.type === 'SessionEndedRequest') return EMPTY();
  if (rq.type === 'LaunchRequest') return reply('Hive here. What would you like?', { reprompt: HELP, attrs });
  if (rq.type !== 'IntentRequest') return reply('Sorry, I can not do that.', { end: true });

  const name = rq.intent?.name;
  if (name === 'AMAZON.StopIntent' || name === 'AMAZON.CancelIntent' || name === 'AMAZON.NavigateHomeIntent') return reply('Okay.', { end: true });
  if (name === 'AMAZON.HelpIntent') return reply(HELP, { reprompt: HELP, attrs });
  if (name === 'AMAZON.FallbackIntent') return wrap('Sorry, I did not get that. Try saying ask, then your question.', { keep: true, attrs });

  let pod;
  try {
    pod = await podPerson({ uid: env.ALEXA_POD_USER, personOf });
  } catch (e) {
    console.error('[alexa] account', e.message);
    return reply('Hive could not sign in on this speaker. Try again later.', { end: true });
  }
  const { person } = pod;
  const ctx = context(person);
  const as = (tool, input) => run(tool, input, { call, person, context: () => ctx });

  if (name === 'AMAZON.YesIntent' || name === 'AMAZON.NoIntent') {
    const pending = Array.isArray(attrs.pending) ? attrs.pending.filter((id) => /^[0-9a-fA-F-]{36}$/.test(String(id))).slice(0, MAX_PENDING) : [];
    if (!pending.length) return wrap('There is nothing waiting to save.', { keep: true, attrs: {} });
    if (name === 'AMAZON.NoIntent') return wrap('Okay, I did not save it.', { keep: true, attrs: {} });
    const said = [];
    for (const id of pending) {
      try {
        const out = await as('confirm', { draft_id: id });
        said.push((out?.content || []).map((c) => c.text).join(' ') || 'Saved.');
      } catch (e) {
        console.error('[alexa] confirm', e.message);
        said.push('I could not save that one.');
      }
    }
    return wrap(said.join(' '), { keep: true, attrs: { history: attrs.history || [] } });
  }

  if (!Object.hasOwn(SPOKEN, name)) return reply('Sorry, I can not do that.', { end: true });
  const said0 = String(rq.intent?.slots?.query?.value || '').trim().slice(0, MAX_TEXT);
  if (!said0) return wrap('What would you like to ask?', { keep: true, attrs });
  const text = `${SPOKEN[name]}${said0}`;

  try {
    const st = await state(ctx);
    if (st.today >= DAILY_CAP) return reply('That is a lot of questions for one day. Try again tomorrow.', { end: true });
    const burst = await ctx.as((tx) => tx`select count(*)::int as n from brain.ask_log where app = 'alexa' and created_at > now() - interval '10 minutes'`).catch(() => [{ n: 0 }]);
    if ((burst[0]?.n || 0) >= BURST_CAP) return reply('Slow down a little. Try again in a few minutes.', { end: true });
    const history = (Array.isArray(attrs.history) ? attrs.history : [])
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-MAX_HISTORY).map((m) => ({ role: m.role, content: m.content.slice(0, 500) }));
    const messages = [...history, { role: 'user', content: text }];
    const started = Date.now();
    const out = await withDeadline(turn('alexa', messages, person, {
      claude: claude || newClaude(), run: as, facts: [], model: env.ALEXA_MODEL || MODEL, maxTurns: 5,
    }), deadline);
    await log(ctx, 'alexa', { tools: out.tools, drafts: out.drafts.length, ms: Date.now() - started });
    const said = speakable(out.reply);
    const next = [...messages, { role: 'assistant', content: said }].slice(-MAX_HISTORY);
    if (out.drafts.length) {
      return reply(`${said} Say yes to save it, or no.`, {
        reprompt: 'Should I save it? Say yes or no.',
        attrs: { pending: out.drafts.map((d) => d.id).slice(0, MAX_PENDING), history: next },
      });
    }
    return wrap(said, { attrs: { history: next } });
  } catch (e) {
    if (e?.slow) {
      await log(ctx, 'alexa', { ok: false, ms: deadline }).catch(() => {});
      return wrap('That is taking too long. Try a shorter question.', { keep: true, attrs: { history: attrs.history || [] } });
    }
    console.error('[alexa]', e.message);
    await log(ctx, 'alexa', { ok: false }).catch(() => {});
    return wrap('Hive could not finish that. Try again in a moment.', { keep: true, attrs: { history: attrs.history || [] } });
  }
}
