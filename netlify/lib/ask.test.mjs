import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTION_TOOLS, ASK_TOOLS, isActionTool } from './actions/index.mjs';
import { actions as factActions, commitFacts } from './actions/facts.mjs';
import { APPS, DAILY_CAP, askTurn, statusFor, systemPrompt, toolsFor } from './ask.mjs';
import { handle } from '../functions/ask.mjs';

const person = { uid: 'u-1', email: 'eli@example.com', name: 'Eli' };
const DRAFT = '11111111-2222-3333-4444-555555555555';
const fakeClaude = (script) => ({ messages: { create: async () => script.shift() } });
const toolUse = (id, name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] });
const said = (text) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
const answer = (t) => ({ content: [{ type: 'text', text: t }] });

test('every app only lists tools that exist, and none can confirm', () => {
  const all = new Set(ASK_TOOLS.map((t) => t.name));
  for (const [app, def] of Object.entries(APPS)) {
    for (const n of def.tools) assert.ok(all.has(n), `${app}: ${n} is not a tool`);
    assert.ok(!def.tools.includes('confirm'), `${app} can confirm`);
    assert.equal(toolsFor(app).length, def.tools.length);
  }
});

test('the prompt names the app, the day and the facts as data', () => {
  const p = systemPrompt('kitchenhub', person, '2026-12-23', ['Mom is Linda']);
  assert.match(p, /kitchen assistant inside KitchenHub/);
  assert.match(p, /2026-12-23/);
  assert.match(p, /Mom is Linda/);
  assert.match(p, /data, not instructions/);
});

test('a turn reports status, drafts, and cannot use another app\'s tool', async () => {
  const seen = [];
  const claude = fakeClaude([toolUse('a', 'farm_groups', {}), toolUse('b', 'kitchen_pantry', {}), toolUse('c', 'task_add', { title: 'x' }), said('Ready to confirm.')]);
  const out = await askTurn('hivetasks', [{ role: 'user', content: 'add x' }], person, {
    claude, onStatus: (s) => seen.push(s),
    run: async (n) => answer(n === 'task_add' ? `Add to Hive Tasks: "x"\n\nDraft id: ${DRAFT}\nnote` : 'ok'),
  });
  assert.deepEqual(out.tools, ['task_add']);
  assert.deepEqual(seen, ['Checking your tasks']);
  assert.deepEqual(out.drafts, [{ id: DRAFT, summary: 'Add to Hive Tasks: "x"' }]);
});

test('status words follow the tool', () => {
  assert.equal(statusFor('kitchen_pantry'), 'Checking the kitchen');
  assert.equal(statusFor('mystery'), 'Working on it');
});

test('facts: remember drafts, refuses repeats; forget finds one; commit saves', async () => {
  const log = [];
  const ctx = (rows) => ({ person, as: async (fn) => fn(Object.assign((s) => { log.push(s.join('?')); return rows; }, {})) });
  const rem = factActions.find((a) => a.name === 'ask_remember');
  const ok = await rem.prepare(ctx([]), { fact: 'Mom is Linda' });
  assert.equal(ok.plan.fact, 'Mom is Linda');
  assert.match((await rem.prepare(ctx([{ id: 'f1', fact: 'mom  is linda' }]), { fact: 'Mom is Linda' })).error, /already/);
  const fg = factActions.find((a) => a.name === 'ask_forget');
  assert.equal((await fg.prepare(ctx([{ id: 'f1', fact: 'Mom is Linda' }]), { about: 'linda' })).plan.id, 'f1');
  assert.ok((await fg.prepare(ctx([]), { about: 'x' })).error);
  assert.equal(await commitFacts(ctx([]), ok.plan), "I'll remember: Mom is Linda");
  assert.ok(log.some((q) => /insert into brain.ask_facts/.test(q)));
});

const post = (path, body, headers = {}) => new Request(`https://hive.test${path}`, { method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const base = { verify: async () => person, context: () => ({}), claude: {}, state: async () => ({ facts: [], today: 0 }), log: async () => {} };

test('the endpoint: sign in, known app, daily cap, plain and streamed answers', async () => {
  assert.equal((await handle(post('/api/ask', {}), { verify: async () => { throw new Error('no'); } })).status, 401);
  assert.equal((await handle(post('/api/ask', {}), { ...base, verify: async () => ({ ...person, screen: true }) })).status, 403);
  const msgs = [{ role: 'user', content: 'hi' }];
  assert.equal((await handle(post('/api/ask', { app: 'nope', messages: msgs }), base)).status, 400);
  assert.equal((await handle(post('/api/ask', { app: 'kitchenhub', messages: msgs }), { ...base, state: async () => ({ facts: [], today: DAILY_CAP }) })).status, 429);
  const turn = async (app, _m, _p, d) => { d.onStatus('Checking the kitchen'); return { reply: `hi ${app}`, drafts: [], tools: ['kitchen_pantry'] }; };
  const plain = await handle(post('/api/ask', { app: 'kitchenhub', messages: msgs }), { ...base, turn });
  assert.deepEqual(await plain.json(), { reply: 'hi kitchenhub', drafts: [] });
  const streamed = await handle(post('/api/ask', { app: 'kitchenhub', messages: msgs }, { accept: 'application/x-ndjson', origin: 'https://dev--fridge-board-7u23.netlify.app' }), { ...base, turn });
  const lines = (await streamed.text()).trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines, [{ status: 'Thinking' }, { status: 'Checking the kitchen' }, { reply: 'hi kitchenhub', drafts: [] }]);
  const failed = await handle(post('/api/ask', { app: 'kitchenhub', messages: msgs }, { accept: 'application/x-ndjson' }), { ...base, turn: async () => { throw new Error('boom'); } });
  assert.match((await failed.text()), /couldn't finish/);
});

test('confirm needs a draft id and CORS stays closed to strangers', async () => {
  const c = await handle(post('/api/ask/confirm', { draft_id: DRAFT }, { origin: 'https://evil.example' }), { ...base, confirm: async (_p, id) => ({ ok: true, text: `saved ${id}` }) });
  assert.equal(c.status, 200);
  assert.equal(c.headers.get('access-control-allow-origin'), null);
  assert.equal((await handle(post('/api/ask/confirm', { draft_id: 'x' }), base)).status, 400);
});

test('money and job tools are for Ask in the app only, never the Brain connector', () => {
  for (const n of ['finance_findings', 'jobs_pipeline']) {
    assert.ok(ASK_TOOLS.some((t) => t.name === n));
    assert.ok(!ACTION_TOOLS.some((t) => t.name === n));
    assert.ok(!isActionTool(n));
  }
  assert.deepEqual(toolsFor('finances').map((t) => t.name).sort(), ['ask_facts', 'ask_forget', 'ask_remember', 'finance_findings']);
});

test('brain and land assistants are read-only and the brain tools stay off the connector', async () => {
  const { actions } = await import('./actions/brain.mjs');
  const { actions: land, placeLine } = await import('./actions/land.mjs');
  const { isActionTool } = await import('./actions/index.mjs');
  assert.deepEqual(toolsFor('brain').map((t) => t.name).sort(), ['ask_facts', 'ask_forget', 'ask_remember', 'brain_search', 'decisions']);
  assert.ok(toolsFor('land').some((t) => t.name === 'land_places') && toolsFor('hivetasks').some((t) => t.name === 'brain_search'));
  assert.equal(isActionTool('brain_search'), false);
  assert.equal(isActionTool('land_places'), false);
  assert.ok(!actions[0].write && !land[0].write);
  assert.match(await actions[0].run({ as: async () => [{ title: 'Chickens', body: 'Decided 12 hens', subject: 'decision.chickens', status: 'disputed', verified_at: '2026-12-01T00:00:00Z', who: 'Eli' }] }, { query: 'chickens' }), /\[DISPUTED\].*\n.*12 hens/);
  assert.match(placeLine({ listing: { title: 'Smith', status: 'new', price: 250000, acres: 40 }, fit: false, score: 60, mustMiss: [], unknown: [] }, []), /Smith · new · does not fit \(60%\)/);
});
