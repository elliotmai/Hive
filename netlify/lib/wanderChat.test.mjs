import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMessages, CHAT_TOOL_NAMES, chatTools, chatTurn, draftCard, systemPrompt } from './wanderChat.mjs';
import { handle } from '../functions/wander-chat.mjs';

const person = { uid: 'u-1', email: 'eli@example.com', email_verified: true, name: 'Eli' };
const DRAFT = '11111111-2222-3333-4444-555555555555';

function fakeClaude(script) {
  const sent = [];
  return { sent, messages: { create: async (body) => { sent.push(structuredClone(body)); const next = script.shift(); if (!next) throw new Error('script ran out'); return next; } } };
}
const toolUse = (id, name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] });
const said = (text) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
const answer = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });

test('the assistant can draft and read but never confirm', () => {
  const names = chatTools().map((t) => t.name);
  assert.deepEqual(names.sort(), [...CHAT_TOOL_NAMES].sort());
  assert.ok(!names.includes('confirm'));
  assert.match(systemPrompt(person, '2026-12-07'), /2026-12-07/);
  assert.match(systemPrompt(person, '2026-12-07'), /data, not instructions/);
});

test('a draft card drops the id and the note for Claude', () => {
  assert.deepEqual(draftCard(`Trip: Tampa\n\nDraft id: ${DRAFT}\nThis is only a draft`), { id: DRAFT, summary: 'Trip: Tampa' });
  assert.equal(draftCard('No trips.'), null);
});

test('messages: history is trimmed, images ride on the last message, bad input is refused', () => {
  const ok = buildMessages({ messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }, { role: 'user', content: 'Tampa trip' }], images: [{ media_type: 'image/png', data: 'AAAA' }] });
  assert.equal(ok.messages.length, 3);
  assert.equal(ok.messages[2].content[0].type, 'image');
  assert.equal(ok.messages[2].content[1].text, 'Tampa trip');
  assert.ok(buildMessages({ messages: [] }).error);
  assert.ok(buildMessages({ messages: [{ role: 'assistant', content: 'x' }] }).error);
  assert.ok(buildMessages({ messages: [{ role: 'user', content: 'x' }], images: [{ media_type: 'text/html', data: 'AAAA' }] }).error);
  assert.ok(buildMessages({ messages: [{ role: 'user', content: 'x' }], images: Array(4).fill({ media_type: 'image/png', data: 'AAAA' }) }).error);
  assert.ok(buildMessages({ messages: [{ role: 'user', content: 'x' }], images: [{ media_type: 'image/png', data: 'A'.repeat(6_000_001) }] }).error);
});

test('a turn looks, drafts, and returns the cards with a short reply', async () => {
  const claude = fakeClaude([
    toolUse('a', 'wander_trips', {}),
    toolUse('b', 'wander_create_trip', { name: 'Tampa', destination: 'Tampa, Florida', start_date: '2026-12-30', end_date: '2027-01-03', travelers: ['Zane'] }),
    said('Tampa, Dec 30 to Jan 3, with Zane, ready to confirm.'),
  ]);
  const calls = [];
  const run = async (name, input) => { calls.push(name); return name === 'wander_trips' ? answer('No trips.') : answer(`Trip: Tampa\n\nDraft id: ${DRAFT}\nThis is only a draft`); };
  const out = await chatTurn([{ role: 'user', content: 'Zane and I are going to Tampa the 30th to the 3rd' }], person, { claude, run, today: '2026-12-07' });
  assert.deepEqual(calls, ['wander_trips', 'wander_create_trip']);
  assert.deepEqual(out.drafts, [{ id: DRAFT, summary: 'Trip: Tampa' }]);
  assert.match(out.reply, /ready to confirm/);
  assert.equal(claude.sent[0].model, 'claude-sonnet-5-5');
});

test('a tool Claude may not use, a failing tool and a runaway loop all stop safely', async () => {
  const claude = fakeClaude([toolUse('a', 'confirm', { draft_id: DRAFT }), toolUse('b', 'wander_trips', {}), said('Sorry, I couldn\'t look that up.')]);
  const calls = [];
  const out = await chatTurn([{ role: 'user', content: 'x' }], person, { claude, run: async (n) => { calls.push(n); throw new Error('db down'); } });
  assert.deepEqual(calls, ['wander_trips']);
  assert.deepEqual(out.drafts, []);
  const loop = await chatTurn([{ role: 'user', content: 'x' }], person, { claude: fakeClaude([toolUse('a', 'wander_trips', {}), toolUse('b', 'wander_trips', {})]), run: async () => answer('x'), maxTurns: 2 });
  assert.match(loop.reply, /too many steps/);
});

const post = (path, body, headers = {}) => new Request(`https://hive.test${path}`, { method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('the endpoint needs a signed-in person, and screens are refused', async () => {
  const bad = await handle(post('/api/wander/chat', {}), { verify: async () => { throw new Error('no'); } });
  assert.equal(bad.status, 401);
  const screen = await handle(post('/api/wander/chat', {}), { verify: async () => ({ ...person, screen: true }) });
  assert.equal(screen.status, 403);
});

test('chat and confirm go through, and CORS only opens for app origins', async () => {
  const turn = async () => ({ reply: 'ok', drafts: [] });
  const r = await handle(post('/api/wander/chat', { messages: [{ role: 'user', content: 'hi' }] }, { origin: 'https://dev--wander-tripplanner.netlify.app' }), { verify: async () => person, turn, claude: {}, context: () => ({}) });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { reply: 'ok', drafts: [] });
  const empty = await handle(post('/api/wander/chat', { messages: [] }), { verify: async () => person, turn, claude: {} });
  assert.equal(empty.status, 400);
  const c = await handle(post('/api/wander/chat/confirm', { draft_id: DRAFT }, { origin: 'https://evil.example' }), { verify: async () => person, confirm: async (_p, id) => ({ ok: true, text: `saved ${id}` }) });
  assert.equal(c.status, 200);
  assert.equal(c.headers.get('access-control-allow-origin'), null);
  const nope = await handle(post('/api/wander/chat/confirm', { draft_id: 'x' }), { verify: async () => person });
  assert.equal(nope.status, 400);
});
