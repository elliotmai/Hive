/*
 * "Alexa, open Hive": POST /api/alexa (netlify/functions/alexa.mjs).
 *
 * A custom Alexa skill that hands what you say to Ask Hive's "alexa" app
 * (netlify/lib/ask.mjs): the household's tasks, shopping, meals, pantry,
 * chores and trips, nothing personal. Rules:
 *
 *   - Only Amazon's signed requests for OUR skill get in (alexaVerify.mjs).
 *   - By default it acts as ONE dedicated Hive account, the household
 *     account, named by ALEXA_POD_USER (its account id, so there is no key to
 *     leak). Anyone in the room can talk to an Echo. A voice Alexa recognizes
 *     (personId) acts as that person only once they linked it: "link my
 *     voice" makes the Echo read out a one-time code, typed into Hive
 *     Settings while signed in (supabase/migrations/20270101230000). A name
 *     said aloud links nothing.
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

const VOICE_RE = /^[\w.:-]{10,300}$/;
/**
 * The tool groups a linked voice may use, and the words that call each one up.
 * Only the matching groups go to Claude, so the prompt stays small and the
 * answer fits Alexa's eight seconds. Nothing here deletes, messages anyone,
 * or opens money, jobs, Journal or memory.
 */
export const GROUPS = [
  [/\b(tasks?|to-?dos?|remind|reminders?|due|overdue)\b/i, ['task_list', 'task_add', 'task_change']],
  [/\b(notes?|write down|jot)\b/i, ['note_list', 'note_add', 'note_change']],
  [/\b(dinner|lunch|breakfast|meals?|shopping|groceries|grocery|pantry|recipes?|cook\w*|fridge|freezer|food|buy|bought)\b/i,
    ['kitchen_meal_plan', 'kitchen_pantry', 'kitchen_shopping_list', 'kitchen_add_shopping', 'kitchen_tick_shopping', 'kitchen_plan_meal', 'kitchen_change_meal', 'kitchen_find_recipes', 'kitchen_add_inventory']],
  [/\b(chores?|cows?|cattle|calf|calves|farm|feed\w*|heats?|breed\w*|pens?|herd|horses?|chickens?)\b/i,
    ['farm_chore_list', 'farm_chores', 'farm_add_chore', 'farm_tick_chores', 'farm_groups', 'farm_animal']],
  [/\b(trips?|travel\w*|hotel|stays?|vacation|itinerary|flying|airport)\b/i, ['wander_trips', 'wander_trip', 'wander_trip_summary', 'wander_add_event', 'wander_add_idea']],
  [/\b(calendar|schedule|meetings?|appointments?|events?|free|busy|tomorrow|this week)\b/i, ['calendar_events', 'calendar_free_together']],
  [/\b(birthdays?|gifts?|anniversary|friends?|family)\b/i, ['folks_people', 'folks_add_note', 'folks_add_gift_idea']],
  [/\b(homework|assignments?|school|class\w*|learnleaf|studying)\b/i, ['learnleaf_summary', 'learnleaf_tasks', 'learnleaf_add_task', 'learnleaf_set_task_status']],
  [/\b(price|fares?|flight watch|watching flights)\b/i, ['flight_watches', 'flight_add_watch', 'flight_change_watch']],
  [/\b(auctions?|bids?|bidding)\b/i, ['auction_watches', 'auction_add_watch', 'auction_change_watch']],
  [/\b(temperatures?|how (warm|hot|cold)|degrees|thermostat|outside|sensors?|lights?|lamps?|plugs?|turn (on|off)|switch (on|off))\b/i, ['house_temps', 'plug_set']],
  [/\b(what do you know|what do you remember)\b/i, ['ask_facts']],
];
const DEFAULT_GROUP = ['task_list', 'task_add', 'kitchen_meal_plan', 'kitchen_shopping_list', 'kitchen_add_shopping', 'calendar_events', 'wander_trips', 'house_temps'];

/** The tools a linked voice's question needs: every group its words match, else the everyday few. */
export function toolsForQuestion(text) {
  const names = new Set();
  for (const [re, list] of GROUPS) if (re.test(text)) list.forEach((n) => names.add(n));
  return names.size ? [...names] : DEFAULT_GROUP;
}

const CODE_SPOKEN = (c) => String(c).split('').join(' ');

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

/** The voice table, through Supabase's service role (`call` is brainCaller). */
export function voiceStore(call) {
  const rpc = async (fn, args) => {
    const res = await call(`/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', 'content-profile': 'brain', 'accept-profile': 'brain' }, body: JSON.stringify(args) });
    if (!res.ok) throw new Error(`${fn} answered ${res.status}`);
    return res.json();
  };
  return {
    userFor: async (vid) => (await rpc('alexa_voice_user', { vid })) || null,
    issueCode: (vid) => rpc('alexa_issue_code', { vid }),
    forget: (vid) => rpc('alexa_forget_voice', { vid }),
  };
}

/**
 * Handle one Alexa request. `deps` lets the tests replace everything that
 * touches the network.
 */
export async function handleAlexa(req, deps = {}) {
  const {
    env = {}, call, claude, turn = askTurn, run = callAction, context = contextFor, state = askState, log = logAsk,
    personOf = personById, verify = verifyAlexa, voices = null, now = Date.now(), deadline = DEADLINE_MS,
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

  // Who is talking: a linked voice acts as that person, everyone else as the household.
  const voiceId = String(body?.context?.System?.person?.personId || '');
  const vs = voices || voiceStore(call);
  let person; let isLinked = false;
  try {
    const linked = VOICE_RE.test(voiceId) ? await Promise.resolve().then(() => vs.userFor(voiceId)).catch(() => null) : null;
    person = linked ? (await personOf(linked)) : (await podPerson({ uid: env.ALEXA_POD_USER, personOf })).person;
    if (linked && !person?.email) person = (await podPerson({ uid: env.ALEXA_POD_USER, personOf })).person;
    else isLinked = Boolean(linked);
  } catch (e) {
    console.error('[alexa] account', e.message);
    return reply('Hive could not sign in on this speaker. Try again later.', { end: true });
  }
  const ctx = context(person);
  const as = (tool, input) => run(tool, input, { call, person, context: () => ctx });

  if (name === 'LinkVoiceIntent') {
    if (!VOICE_RE.test(voiceId)) return wrap('I do not recognize your voice yet. Set up voice recognition in the Alexa app, turn on personalize skills for this skill, then try again.', { keep: true, attrs });
    try {
      const code = await vs.issueCode(voiceId);
      return wrap(`Your code is ${CODE_SPOKEN(code)}. Type it into Hive, Settings, Alexa voice, in the next ten minutes. I will say it once more: ${CODE_SPOKEN(code)}.`, { keep: true, attrs });
    } catch (e) {
      console.error('[alexa] code', e.message);
      return wrap('I could not make a code just now. Try again in a moment.', { keep: true, attrs });
    }
  }
  if (name === 'ForgetVoiceIntent') {
    if (!VOICE_RE.test(voiceId)) return wrap('I do not recognize your voice, so there is nothing to forget.', { keep: true, attrs });
    const n = await vs.forget(voiceId).catch(() => 0);
    return wrap(n ? 'Okay, I forgot your voice. I will use the household again.' : 'Your voice was not linked.', { keep: true, attrs });
  }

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
    const out = await withDeadline(turn(isLinked ? 'alexaPerson' : 'alexa', messages, person, {
      claude: claude || newClaude(), run: as, facts: [], model: env.ALEXA_MODEL || MODEL, maxTurns: 5,
      ...(isLinked ? { only: toolsForQuestion(messages.filter((m) => m.role === 'user').slice(-2).map((m) => m.content).join(' ')) } : {}),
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
