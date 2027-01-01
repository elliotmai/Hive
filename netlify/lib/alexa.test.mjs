import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleAlexa, speakable, clearPodCache, toolsForQuestion, GROUPS, DEADLINE_MS } from './alexa.mjs';
import { APPS } from './ask.mjs';
import { Refused } from './alexaVerify.mjs';

const KEY = `hb_${'a'.repeat(48)}`;
const POD = '22222222-2222-2222-2222-222222222222';
const ID = '11111111-1111-1111-1111-111111111111';
const ctx = (burst = 0) => ({ as: async () => [{ n: burst }] });
const env = { ALEXA_SKILL_ID: 'amzn1.ask.skill.test', ALEXA_POD_USER: POD };
const post = () => new Request('https://hive.test/api/alexa', { method: 'POST', body: '{}' });
const intent = (name, query, { isNew = true, attrs } = {}) => ({
  session: { new: isNew, attributes: attrs, user: { userId: 'u1' }, application: { applicationId: env.ALEXA_SKILL_ID } },
  request: { type: 'IntentRequest', intent: { name, slots: query === undefined ? {} : { query: { name: 'query', value: query } } } },
});
const base = (body, over = {}) => ({
  env, call: () => {}, verify: async () => body, personOf: async () => ({ uid: 'u1', name: 'Speaker' }), context: () => ctx(),
  state: async () => ({ today: 0, facts: [] }), log: async () => {}, claude: {}, ...over,
});
const say = async (body, over) => (await handleAlexa(post(), base(body, over))).json();
const speech = (j) => j.response.outputSpeech.text;

test('the Alexa app has only shared household tools: no notes, money, jobs, people, memory or search', () => {
  const t = APPS.alexa.tools;
  assert.ok(!APPS.alexa.autoSave);
  for (const n of t) assert.ok(!/^(note|finance|jobs|folks|ask|brain|land|auction|flight|calendar)_|decisions|delete|remove|message|confirm|change/.test(n), n);
  assert.deepEqual(t.filter((n) => /_add/.test(n)).sort(), ['kitchen_add_shopping', 'task_add']);
});

test('a request that does not verify never reaches Claude', async () => {
  const turn = async () => { throw new Error('must not run'); };
  for (const [status, msg] of [[403, 'no'], [400, 'no'], [503, 'no']]) {
    const res = await handleAlexa(post(), base({}, { turn, verify: async () => { throw new Refused(msg, status); } }));
    assert.equal(res.status, status);
  }
  assert.equal((await handleAlexa(new Request('https://hive.test/api/alexa'), base({}, { turn }))).status, 405);
});

test('only listed Alexa users may talk to it, when a list is set', async () => {
  const turn = async () => { throw new Error('must not run'); };
  const res = await handleAlexa(post(), base(intent('AskIntent', 'hi'), { turn, env: { ...env, ALEXA_ALLOWED_USERS: 'someone-else' } }));
  assert.equal(res.status, 403);
});

test('opening the skill greets and keeps listening; stop ends', async () => {
  let j = await say({ session: { new: true, application: { applicationId: env.ALEXA_SKILL_ID } }, request: { type: 'LaunchRequest' } });
  assert.equal(j.response.shouldEndSession, false);
  assert.match(speech(j), /Hive/);
  j = await say(intent('AMAZON.StopIntent'));
  assert.equal(j.response.shouldEndSession, true);
});

test('a one-shot question is answered and ends; asked inside an open conversation it stays open', async () => {
  const turn = async (app, msgs) => ({ reply: 'You have **two** tasks due today.', drafts: [], tools: ['task_list'], seen: [app, msgs] });
  let j = await say(intent('AskIntent', 'what is due today'), { turn });
  assert.equal(speech(j), 'You have two tasks due today.');
  assert.equal(j.response.shouldEndSession, true);
  j = await say(intent('AskIntent', 'and tomorrow', { isNew: false, attrs: { history: [{ role: 'user', content: 'what is due today' }, { role: 'assistant', content: 'Two.' }] } }), {
    turn: async (app, msgs) => { assert.equal(app, 'alexa'); assert.equal(msgs.length, 3); return { reply: 'One.', drafts: [], tools: [] }; },
  });
  assert.equal(j.response.shouldEndSession, false);
  assert.ok(j.response.reprompt);
});

test('a draft asks for a yes and is NOT saved; yes saves it; no drops it', async () => {
  const calls = [];
  const run = async (name, input) => { calls.push([name, input]); return { content: [{ type: 'text', text: 'Added milk to the shopping list.' }] }; };
  const turn = async () => ({ reply: 'Add milk to the shopping list.', drafts: [{ id: ID, summary: 'x' }], tools: ['kitchen_add_shopping'] });
  let j = await say(intent('AskIntent', 'add milk to the shopping list'), { turn, run });
  assert.match(speech(j), /Say yes to save it/);
  assert.equal(j.response.shouldEndSession, false);
  assert.deepEqual(j.sessionAttributes.pending, [ID]);
  assert.equal(calls.length, 0);

  j = await say(intent('AMAZON.YesIntent', undefined, { isNew: false, attrs: { pending: [ID] } }), { run });
  assert.deepEqual(calls, [['confirm', { draft_id: ID }]]);
  assert.match(speech(j), /Added milk/);
  assert.equal(j.sessionAttributes.pending, undefined);

  calls.length = 0;
  j = await say(intent('AMAZON.NoIntent', undefined, { isNew: false, attrs: { pending: [ID] } }), { run });
  assert.equal(calls.length, 0);
  assert.match(speech(j), /did not save/);
});

test('a yes with nothing waiting, or with made-up ids, saves nothing', async () => {
  const run = async () => { throw new Error('must not run'); };
  let j = await say(intent('AMAZON.YesIntent', undefined, { isNew: false }), { run });
  assert.match(speech(j), /nothing waiting/);
  j = await say(intent('AMAZON.YesIntent', undefined, { isNew: false, attrs: { pending: ['x; drop table', 42] } }), { run });
  assert.match(speech(j), /nothing waiting/);
});

test('a slow answer is cut off with an apology before Alexa gives up', async () => {
  assert.ok(DEADLINE_MS < 8000);
  const turn = () => new Promise(() => {});
  const j = await say(intent('AskIntent', 'what is due'), { turn, deadline: 20 });
  assert.match(speech(j), /taking too long/);
});

test('errors and limits are spoken plainly and never leak the key or the error text', async () => {
  let j = await say(intent('AskIntent', 'hi'), { turn: async () => { throw new Error(`boom ${KEY}`); } });
  assert.ok(!JSON.stringify(j).includes(KEY) && !/boom/.test(JSON.stringify(j)));
  const turn = async () => { throw new Error('must not run'); };
  j = await say(intent('AskIntent', 'hi'), { turn, state: async () => ({ today: 150, facts: [] }) });
  assert.match(speech(j), /one day/);
  j = await say(intent('AskIntent', 'hi'), { turn, context: () => ctx(20) });
  assert.match(speech(j), /Slow down/);
  clearPodCache();
  j = await say(intent('AskIntent', 'hi'), { turn, personOf: async () => { throw new Error('x'); } });
  assert.match(speech(j), /could not sign in/);
});

test('speakable drops markdown and symbols and keeps answers short', () => {
  assert.equal(speakable('**Milk** & eggs\n- [x] done <b>'), 'Milk and eggs. - x done b');
  assert.ok(speakable('Word. '.repeat(400)).length <= 600);
});

test('each kind of question gets its first word back, and unknown intents do nothing', async () => {
  const seen = [];
  const turn = async (app, msgs) => { seen.push(msgs.at(-1).content); return { reply: 'ok', drafts: [], tools: [] }; };
  await say(intent('AddIntent', 'milk to the shopping list'), { turn });
  await say(intent('WhatIntent', 'is for dinner'), { turn });
  await say(intent('WhenIntent', 'is my next trip'), { turn });
  assert.deepEqual(seen, ['Add milk to the shopping list', 'What is for dinner', 'When is my next trip']);
  const j = await say(intent('SomethingElse', 'x'), { turn: async () => { throw new Error('must not run'); } });
  assert.match(speech(j), /can not do that/);
});

const VOICE = 'amzn1.ask.person.ABCDEFGHIJKLMNOP';
const withVoice = (body, id = VOICE) => ({ ...body, context: { System: { person: { personId: id } } } });

test('a linked voice acts as that person; an unlinked or missing voice acts as the household', async () => {
  clearPodCache();
  const seen = [];
  const turn = async (app, msgs, person) => { seen.push(person.uid); return { reply: 'ok', drafts: [], tools: [] }; };
  const personOf = async (uid) => ({ uid, email: `${uid}@x.test`, name: 'N' });
  const voices = { userFor: async (v) => (v === VOICE ? 'eli-uid' : null) };
  await say(withVoice(intent('AskIntent', 'hi')), { turn, personOf, voices });
  await say(withVoice(intent('AskIntent', 'hi'), 'amzn1.ask.person.SOMEONEELSEXX'), { turn, personOf, voices });
  await say(intent('AskIntent', 'hi'), { turn, personOf, voices });
  assert.deepEqual(seen, ['eli-uid', POD, POD]);
});

test('link my voice reads a code once; with no recognized voice it explains how to set one up', async () => {
  const issued = [];
  const voices = { issueCode: async (v) => { issued.push(v); return '048213'; } };
  let j = await say(withVoice(intent('LinkVoiceIntent')), { voices });
  assert.match(speech(j), /0 4 8 2 1 3/);
  assert.match(speech(j), /Settings, Alexa voice/);
  assert.deepEqual(issued, [VOICE]);
  j = await say(intent('LinkVoiceIntent'), { voices });
  assert.match(speech(j), /do not recognize your voice/);
  assert.equal(issued.length, 1);
});

test('a spoken name or a made-up voice id never links anything', async () => {
  const voices = { issueCode: async () => { throw new Error('must not run'); } };
  const j = await say(withVoice(intent('LinkVoiceIntent'), 'bad id!'), { voices });
  assert.match(speech(j), /do not recognize your voice/);
});

test('forget my voice drops only the voice that spoke', async () => {
  const gone = [];
  const voices = { forget: async (v) => { gone.push(v); return 1; } };
  const j = await say(withVoice(intent('ForgetVoiceIntent')), { voices });
  assert.match(speech(j), /forgot your voice/);
  assert.deepEqual(gone, [VOICE]);
});

test('a linked voice has the Brain tools for daily life, never delete, message, money, jobs, Journal or memory writes', () => {
  const t = APPS.alexaPerson.tools;
  assert.ok(!APPS.alexaPerson.autoSave);
  assert.ok(t.length > 30);
  for (const n of t) assert.ok(!/delete|remove|message|inbox|confirm|decide|finance|jobs|journal|drink|ask_remember|ask_forget|build_request|wren|board_|^brain_|^land_/.test(n), n);
  for (const [, list] of GROUPS) for (const n of list) assert.ok(t.includes(n), `${n} is in a group but not allowed`);
});

test('a linked voice only sends Claude the tool groups the question needs', () => {
  assert.deepEqual(toolsForQuestion('add call the vet to my tasks').sort(), ['task_add', 'task_change', 'task_list']);
  const both = toolsForQuestion('what is for dinner and any chores today');
  assert.ok(both.includes('kitchen_meal_plan') && both.includes('farm_chore_list') && !both.includes('task_add'));
  assert.ok(toolsForQuestion('hmm').includes('task_list'));
  assert.ok(toolsForQuestion('hmm').length <= 8);
});

test('a linked voice runs the person app with the narrowed tools and the same spoken yes', async () => {
  clearPodCache();
  const seen = [];
  const turn = async (app, msgs, person, opts) => { seen.push([app, opts.only]); return { reply: 'ok', drafts: [], tools: [] }; };
  const voices = { userFor: async () => 'eli-uid' };
  const personOf = async (uid) => ({ uid, email: `${uid}@x.test`, name: 'Eli' });
  await say(withVoice(intent('AskIntent', 'what is on my calendar')), { turn, personOf, voices });
  await say(intent('AskIntent', 'what is on my calendar'), { turn, personOf, voices });
  assert.equal(seen[0][0], 'alexaPerson');
  assert.deepEqual(seen[0][1].sort(), ['calendar_events', 'calendar_free_together']);
  assert.equal(seen[1][0], 'alexa');
  assert.equal(seen[1][1], undefined);
});
