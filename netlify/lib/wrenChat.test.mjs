import test from 'node:test';
import assert from 'node:assert/strict';
import { REDIRECT, allowed, chat, isOrder, noteBlock, ChatOff } from './wrenChat.mjs';
import { handle } from '../functions/wren-chat.mjs';

test('orders are caught, questions and chat are not', () => {
  for (const t of ['Can you study ants next?'.replace('Can you ', 'Please '), 'Study ants next', 'You should build a calendar', 'From now on only read about bees', 'Please stop making things', 'Your next priority is hay', 'delete your wants', 'Build me a robot']) assert.equal(isOrder(t), true, t);
  for (const t of ['How are you feeling today?', 'What did you read about cicadas?', 'Hi!', 'I had a good day, we fed the cows', 'Why do you like ants?', 'Tell me about your garage']) assert.equal(isOrder(t), false, t);
});
test('an order gets the redirect and never reaches the model', async () => {
  let called = false;
  const r = await chat({ message: 'You should study ants next' }, { on: true, claude: { messages: { create: async () => { called = true; return { content: [] }; } } } });
  assert.deepEqual(r, { reply: REDIRECT, redirected: true }); assert.equal(called, false);
});
test('chat is off unless switched on', async () => {
  await assert.rejects(chat({ message: 'hi' }, { on: false }), ChatOff);
});
test('the model call has no tools and carries the read-only notes', async () => {
  let args;
  const claude = { messages: { create: async (a) => { args = a; return { content: [{ type: 'text', text: 'Hello there.' }] }; } } };
  const r = await chat({ message: 'How are you?', history: [{ role: 'assistant', content: 'Hi' }, { role: 'user', content: 'Hey' }], snapshot: { mood: 'content', line: 'Reading' } }, { on: true, claude });
  assert.equal(r.reply, 'Hello there.'); assert.equal('tools' in args, false);
  assert.match(args.system, /Mood: content/); assert.equal(args.messages[0].role, 'user'); assert.equal(args.max_tokens, 300);
});
test('notes are clipped and empty notes say so', () => {
  assert.match(noteBlock({}), /no notes/); assert.ok(noteBlock({ note: 'x'.repeat(900) }).length < 400);
});
test('rate limit per person', () => {
  const t = Date.now(); for (let i = 0; i < 6; i++) assert.equal(allowed('u1', t + i), true);
  assert.equal(allowed('u1', t + 10), false); assert.equal(allowed('u2', t + 10), true);
});
test('the endpoint needs a person, a message and the switch', async () => {
  const req = (b, h = { authorization: 'Bearer x' }) => new Request('https://h/api/wren/chat', { method: 'POST', headers: h, body: JSON.stringify(b) });
  assert.equal((await handle(req({ message: 'hi' }), { verify: async () => { throw new Error('no'); } })).status, 401);
  assert.equal((await handle(req({ message: 'hi' }), { verify: async () => ({ uid: 'a', screen: true }) })).status, 403);
  assert.equal((await handle(req({ message: ' ' }), { verify: async () => ({ uid: 'a' }) })).status, 400);
  assert.equal((await handle(req({ message: 'hi' }), { verify: async () => ({ uid: 'a' }), talk: async () => { throw new ChatOff('x'); } })).status, 503);
  const ok = await handle(req({ message: 'hi' }), { verify: async () => ({ uid: 'a' }), talk: async () => ({ reply: 'yo', redirected: false }), ok: () => true });
  assert.deepEqual(await ok.json(), { reply: 'yo', redirected: false });
});

test('every exchange is saved as a transcript, and a failed save never breaks the chat', async () => {
  const req = (b) => new Request('https://h/api/wren/chat', { method: 'POST', headers: { authorization: 'Bearer x' }, body: JSON.stringify(b) });
  const saved = [];
  const base = { verify: async () => ({ uid: 'a' }), ok: () => true, save: async (e) => { saved.push(e); } };
  await handle(req({ message: 'hello there', session: 'v1' }), { ...base, talk: async () => ({ reply: 'hi!', redirected: false }) });
  await handle(req({ message: 'please study cicadas', session: 'v1' }), { ...base, talk: async () => ({ reply: 'no orders', redirected: true }) });
  assert.deepEqual(saved, [
    { person: 'a', session: 'v1', message: 'hello there', reply: 'hi!', redirected: false },
    { person: 'a', session: 'v1', message: 'please study cicadas', reply: 'no orders', redirected: true },
  ]);
  const r = await handle(req({ message: 'hi' }), { ...base, talk: async () => ({ reply: 'yo', redirected: false }), save: async () => false });
  assert.equal(r.status, 200);
});
