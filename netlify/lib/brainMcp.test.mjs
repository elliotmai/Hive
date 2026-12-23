import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { hashKey } from './brain.mjs';
import { answeredFrom, logFrom, callerHash, chatKey, redirectAllowed, reportFrom, route, seal, unseal, workshopFrom, workshopText, TOOLS } from './brainMcp.mjs';

const SECRET = 'test-signing-key';
const KEY = 'hb_' + 'c3'.repeat(24);
const ORIGIN = 'https://hive.example';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

/** A fake brain: records calls, knows one live key. */
function brain({ live = true } = {}) {
  const calls = [];
  const call = async (path, init) => {
    const fn = path.split('/').pop();
    const args = JSON.parse(init.body);
    calls.push({ fn, args, headers: init.headers });
    if (!live || args.key_hash !== hashKey(KEY)) {
      return new Response(JSON.stringify({ code: '42501', message: 'unknown or revoked brain key' }), { status: 403 });
    }
    const out = {
      key_user: '"u1"',
      report: '{"ok":true,"node":"n1","event":9}',
      key_search: JSON.stringify([{ id: '11111111-1111-1111-1111-111111111111', subject: 'garden.beds', title: 'Garden beds',
        body: 'Raised cedar beds.', status: 'current', about: 'Plan the garden', verified_at: '2026-11-28T16:00:00Z', stale: false }]),
      key_read: JSON.stringify([{ id: '11111111-1111-1111-1111-111111111111', subject: 'garden.beds', title: 'Garden beds',
        body: 'Raised cedar beds, four by ten feet.', status: 'current', verified_at: '2026-11-28T16:00:00Z',
        created_at: '2026-11-28T16:00:00Z', replaces: [{ id: '22222222-2222-2222-2222-222222222222', title: 'Garden beds', created_at: '2026-11-27T10:00:00Z' }] }]),
      key_activity: JSON.stringify([{ at: '2026-11-28T16:30:00Z', type: 'reply', summary: 'Picked raised beds', next_owner: 'you',
        next_line: 'Order cedar', who: 'Plan the garden', who_kind: 'chat', status: 'waiting', planet: 'Claude chats' }]),
      key_inbox: JSON.stringify([{ id: '33333333-3333-3333-3333-333333333333', at: '2026-11-28T17:00:00Z', from_name: 'Nate Mertz',
        body: 'Fence quote came in.\nCall them back.', reply_to: null, from_chat: 'Fence repairs', read_at: null }]),
      key_mates: JSON.stringify([{ name: 'Nate Mertz' }]),
      key_answered: args.thread === 'cmsg_NOTHINGHERE01' ? '0' : '2',
      key_send: args.p?.to === 'bob'
        ? null : JSON.stringify({ id: '44444444-4444-4444-4444-444444444444', to: 'Nate Mertz' }),
    }[fn];
    if (out === null) return new Response(JSON.stringify({ code: '22023', message: 'No housemate called bob. You can message: Nate Mertz' }), { status: 400 });
    return new Response(out, { status: 200 });
  };
  return { call, calls };
}

const go = (b, path, init = {}) => route(new Request(ORIGIN + path, init), { secret: SECRET, call: b.call });
const form = (o) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
const mcp = (b, token, msg) => go(b, '/api/brain/mcp', {
  method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(msg),
});

/** The whole claude.ai flow: discover, register, authorize with the key, swap the code. */
async function connect(b) {
  const meta = await (await go(b, '/.well-known/oauth-authorization-server')).json();
  const reg = await go(b, '/api/brain/oauth/register', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: [CALLBACK] }),
  });
  assert.equal(reg.status, 201);
  const { client_id } = await reg.json();
  const verifier = randomBytes(32).toString('base64url');
  const q = {
    response_type: 'code', client_id, redirect_uri: CALLBACK, state: 'st8',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    scope: 'brain', resource: ORIGIN + '/api/brain/mcp',
  };
  const page = await go(b, '/api/brain/oauth/authorize?' + new URLSearchParams(q));
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  const html = await page.text();
  assert.match(html, /Brain key/);
  assert.match(html, /claude\.ai/);
  const back = await go(b, '/api/brain/oauth/authorize', form({ ...q, key: KEY, decision: 'allow' }));
  assert.equal(back.status, 302);
  const loc = new URL(back.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, CALLBACK);
  assert.equal(loc.searchParams.get('state'), 'st8');
  assert.equal(loc.searchParams.get('iss'), ORIGIN);
  const code = loc.searchParams.get('code');
  const tok = await go(b, meta.token_endpoint.replace(ORIGIN, ''), form({
    grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: CALLBACK, client_id,
  }));
  assert.equal(tok.status, 200);
  return { ...(await tok.json()), client_id, code, verifier };
}

test('discovery points claude.ai at Hive for sign-in', async () => {
  const b = brain();
  const pr = await (await go(b, '/.well-known/oauth-protected-resource/api/brain/mcp')).json();
  assert.equal(pr.resource, ORIGIN + '/api/brain/mcp');
  assert.deepEqual(pr.authorization_servers, [ORIGIN]);
  const as = await (await go(b, '/.well-known/oauth-authorization-server')).json();
  assert.equal(as.issuer, ORIGIN);
  assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
  assert.ok(as.registration_endpoint.endsWith('/api/brain/oauth/register'));
});

test('without a token the MCP endpoint asks for sign-in, naming where', async () => {
  const r = await mcp(brain(), null, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(r.status, 401);
  assert.match(r.headers.get('www-authenticate'), /resource_metadata="https:\/\/hive\.example\/\.well-known\/oauth-protected-resource\/api\/brain\/mcp"/);
  const bad = await mcp(brain(), 'hba_forged', { jsonrpc: '2.0', id: 1, method: 'ping' });
  assert.equal(bad.status, 401);
  assert.match(bad.headers.get('www-authenticate'), /error="invalid_token"/);
});

test('the full sign-in gives a token that holds only the key hash, never the key', async () => {
  const b = brain();
  const t = await connect(b);
  assert.equal(t.token_type, 'Bearer');
  assert.ok(t.access_token.startsWith('hba_') && t.refresh_token.startsWith('hbr_'));
  for (const s of [t.access_token, t.refresh_token, t.code, t.client_id]) {
    assert.ok(!s.includes(KEY) && !Buffer.from(s.slice(4), 'base64url').toString('latin1').includes(hashKey(KEY)), 'sealed, not readable');
  }
  assert.equal(unseal(SECRET, 'access', t.access_token).h, hashKey(KEY));
  assert.ok(!b.calls.some((c) => JSON.stringify(c.args).includes(KEY)), 'the raw key never goes to the database');
});

test('a code needs its PKCE verifier and works only as a code', async () => {
  const b = brain();
  const t = await connect(b);
  const wrong = await go(b, '/api/brain/oauth/token', form({ grant_type: 'authorization_code', code: t.code, code_verifier: 'x'.repeat(43), redirect_uri: CALLBACK }));
  assert.equal(wrong.status, 400);
  assert.equal((await wrong.json()).error, 'invalid_grant');
  const asAccess = await mcp(b, t.code, { jsonrpc: '2.0', id: 1, method: 'ping' });
  assert.equal(asAccess.status, 401, 'a code is not an access token');
  const asRefresh = await go(b, '/api/brain/oauth/token', form({ grant_type: 'refresh_token', refresh_token: t.access_token }));
  assert.equal(asRefresh.status, 400, 'an access token is not a refresh token');
});

test('codes and tokens expire', () => {
  const c = seal(SECRET, 'code', { h: 'x' }, Date.now() - 10 * 60 * 1000);
  assert.equal(unseal(SECRET, 'code', c), null);
  assert.equal(unseal('another-secret', 'access', seal(SECRET, 'access', { h: 'x' })), null, 'another site’s seal is refused');
  assert.deepEqual(unseal(SECRET, 'access', seal(SECRET, 'access', { h: 'x' })).h, 'x');
});

test('only Claude and this computer may register; a wrong key gets the form again', async () => {
  const b = brain();
  for (const u of ['https://evil.example/cb', 'https://claude.ai.evil.example/cb', 'http://claude.ai/cb', 'javascript:alert(1)']) {
    assert.equal(redirectAllowed(u), false, u);
  }
  for (const u of [CALLBACK, 'https://claude.com/api/mcp/auth_callback', 'http://localhost:6274/oauth/callback', 'http://127.0.0.1:33418/callback']) {
    assert.equal(redirectAllowed(u), true, u);
  }
  const reg = await go(b, '/api/brain/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['https://evil.example/cb'] }) });
  assert.equal(reg.status, 400);

  const client_id = seal(SECRET, 'client', { r: [CALLBACK], n: 'Claude' });
  const q = { response_type: 'code', client_id, redirect_uri: CALLBACK, code_challenge: 'a'.repeat(43), code_challenge_method: 'S256' };
  const elsewhere = await go(b, '/api/brain/oauth/authorize?' + new URLSearchParams({ ...q, redirect_uri: 'https://claude.ai/other' }));
  assert.equal(elsewhere.status, 400, 'a redirect the client did not register is refused');
  const bad = await go(b, '/api/brain/oauth/authorize', form({ ...q, key: 'hb_' + '0'.repeat(48), decision: 'allow' }));
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /revoked/);
  const denied = await go(b, '/api/brain/oauth/authorize', form({ ...q, decision: 'deny' }));
  assert.equal(new URL(denied.headers.get('location')).searchParams.get('error'), 'access_denied');
});

test('MCP: initialize, list tools, report, search, read, activity', async () => {
  const b = brain();
  const { access_token } = await connect(b);
  const init = await (await mcp(b, access_token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-ai' } } })).json();
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(init.result.serverInfo.name, 'hive-brain');
  assert.match(init.result.instructions, /report/);
  assert.equal((await mcp(b, access_token, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);

  const list = await (await mcp(b, access_token, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json();
  assert.deepEqual(list.result.tools.map((t) => t.name), ['report', 'search', 'read', 'activity', 'needs_you', 'project_floor', 'inbox', 'message', 'decide', 'answered', 'workshop_list', 'workshop_post', 'build_request', 'wren_commit', 'workshop_log', 'wren_replies', 'wren_chats', 'wren_alert', 'wren_claims_check', 'wren_claims_add',
    'board_list', 'board_add', 'board_take', 'board_move', 'board_answer', 'board_set',
    'wander_trips', 'wander_trip', 'wander_trip_summary', 'wander_change', 'wander_add_travel', 'wander_add_stay', 'wander_add_event', 'wander_create_trip', 'wander_add_idea',
    'kitchen_read_recipe_page', 'kitchen_add_recipe', 'kitchen_add_shopping', 'kitchen_find_recipes',
    'kitchen_meal_plan', 'kitchen_plan_meal', 'kitchen_change_meal', 'kitchen_pantry', 'kitchen_add_inventory', 'kitchen_remove_inventory', 'kitchen_shopping_list', 'kitchen_tick_shopping',
    'farm_chores', 'farm_tick_chores', 'farm_chore_list', 'farm_add_chore', 'farm_change_chore', 'farm_delete_chores', 'farm_groups', 'farm_animal', 'farm_sires', 'farm_tank', 'farm_tank_matches', 'farm_tank_link', 'farm_group_add_owner', 'farm_new_group', 'farm_group_add_our_cows', 'farm_log_breeding',
    'learnleaf_summary', 'learnleaf_tasks', 'learnleaf_task', 'learnleaf_subjects', 'learnleaf_projects', 'learnleaf_add_task', 'learnleaf_change_task', 'learnleaf_set_task_status', 'learnleaf_delete_tasks', 'learnleaf_add_subject', 'learnleaf_change_subject', 'learnleaf_add_project', 'learnleaf_change_project',
    'calendar_events', 'calendar_free_together', 'task_list', 'task_add', 'task_change', 'note_list', 'note_add', 'note_change', 'folks_people', 'folks_add_note', 'folks_add_gift_idea', 'flight_watches', 'flight_add_watch', 'flight_change_watch', 'flight_delete_watch', 'auction_watches', 'auction_add_watch', 'auction_change_watch', 'auction_delete_watch', 'ask_facts', 'ask_remember', 'ask_forget', 'decisions', 'confirm']);

  const rep = await (await mcp(b, access_token, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'report', arguments: {
    summary: 'Planning the garden beds', event: 'start', chat_title: 'Plan the garden', next_owner: 'YOU', next_line: 'Order cedar',
    knowledge: [{ subject: 'garden.beds', title: 'Garden beds', body: 'Raised cedar beds.' }],
  } } })).json();
  assert.equal(rep.result.isError, undefined);
  const chatId = /chat_id: (chat:[0-9a-f]{16})/.exec(rep.result.content[0].text)[1];
  const sent = b.calls.find((c) => c.fn === 'report');
  assert.equal(sent.args.key_hash, hashKey(KEY));
  assert.equal(sent.headers['content-profile'], 'brain');
  assert.deepEqual(sent.args.p.node, { key: chatId, kind: 'chat', title: 'Plan the garden', status: 'waiting', attrs: { source: 'claude.ai' } });
  assert.equal(sent.args.p.event.type, 'start');
  assert.equal(sent.args.p.event.next_owner, 'you');
  assert.equal(sent.args.p.project, undefined, 'no catch-all Claude chats project');
  assert.equal(sent.args.p.knowledge[0].subject, 'garden.beds');

  const search = await (await mcp(b, access_token, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'search', arguments: { query: 'garden' } } })).json();
  assert.match(search.result.content[0].text, /Garden beds \(garden\.beds\), from Plan the garden/);
  const read = await (await mcp(b, access_token, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'read', arguments: { id: '11111111-1111-1111-1111-111111111111' } } })).json();
  assert.match(read.result.content[0].text, /four by ten feet[\s\S]*It replaced:/);
  const act = await (await mcp(b, access_token, { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'activity', arguments: {} } })).json();
  assert.match(act.result.content[0].text, /Plan the garden \(chat, in Claude chats, waiting\) · reply: Picked raised beds · Next: YOU: Order cedar/);

  const link = 'https://claude.ai/code/project/chan_X?thread=cmsg_01ABCDEFGHIJKLMNOP';
  const ans = await (await mcp(b, access_token, { jsonrpc: '2.0', id: 61, method: 'tools/call', params: { name: 'answered', arguments: { link, note: 'Orbit spacing is better' } } })).json();
  assert.match(ans.result.content[0].text, /Marked answered/);
  assert.deepEqual(b.calls.find((c) => c.fn === 'key_answered').args, { key_hash: hashKey(KEY), link, thread: 'cmsg_01ABCDEFGHIJKLMNOP', note: 'Orbit spacing is better' });
  const miss = await (await mcp(b, access_token, { jsonrpc: '2.0', id: 62, method: 'tools/call', params: { name: 'answered', arguments: { thread: 'cmsg_NOTHINGHERE01' } } })).json();
  assert.equal(miss.result.isError, true);
  const none = await (await mcp(b, access_token, { jsonrpc: '2.0', id: 63, method: 'tools/call', params: { name: 'answered', arguments: {} } })).json();
  assert.equal(none.result.isError, true);
  assert.equal(answeredFrom({ thread: 'drop table' }), null);

  const unknown = await (await mcp(b, access_token, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'nope' } })).json();
  assert.equal(unknown.error.code, -32602);
  const nosum = await (await mcp(b, access_token, { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'report', arguments: {} } })).json();
  assert.equal(nosum.result.isError, true);
});

test('a revoked key cuts the connector off and refresh stops working', async () => {
  const live = brain();
  const t = await connect(live);
  const dead = brain({ live: false });
  const r = await mcp(dead, t.access_token, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search', arguments: {} } });
  assert.equal(r.status, 401);
  assert.match(r.headers.get('www-authenticate'), /invalid_token/);
  const ref = await go(dead, '/api/brain/oauth/token', form({ grant_type: 'refresh_token', refresh_token: t.refresh_token }));
  assert.equal((await ref.json()).error, 'invalid_grant');
  const ok = await go(live, '/api/brain/oauth/token', form({ grant_type: 'refresh_token', refresh_token: t.refresh_token }));
  assert.ok((await ok.json()).access_token.startsWith('hba_'));
});

test('Claude Code can send the brain key itself', () => {
  const req = new Request(ORIGIN + '/api/brain/mcp', { headers: { authorization: `Bearer ${KEY}` } });
  assert.equal(callerHash(req, SECRET), hashKey(KEY));
});

test('reports are tidy: chat ids, statuses, private, planets', () => {
  assert.equal(chatKey('chat:abcd1234'), 'chat:abcd1234');
  assert.equal(chatKey('ABCD1234'), 'chat:abcd1234');
  assert.match(chatKey('no spaces allowed'), /^chat:[0-9a-f]{16}$/);
  assert.match(chatKey(undefined), /^chat:[0-9a-f]{16}$/);
  const p = reportFrom({ summary: 'Done with it', event: 'done', private: true, repo: 'elliotmai/muster', chat_id: 'chat:abcd1234' });
  assert.equal(p.visibility, 'private');
  assert.equal(p.node.status, 'done');
  assert.equal(p.event.type, 'done');
  assert.equal(p.repo, 'elliotmai/muster');
  assert.equal(p.project, undefined, 'a chat about a repo orbits the repo');
  assert.equal(reportFrom({ summary: 'x', event: 'weird' }).event.type, 'reply');
  assert.equal(p.node.title, undefined, 'a later report keeps the chat’s name');
  assert.equal(reportFrom({ summary: 'First words' }).node.title, 'First words', 'a first report without a title is named by its summary');
  assert.ok(TOOLS.every((t) => t.inputSchema.type === 'object'));
});

test('MCP: inbox shows new messages; message sends to a housemate by name or as a reply', async () => {
  const b = brain();
  const { access_token } = await connect(b);
  const tool = async (name, args) => (await (await mcp(b, access_token, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json()).result;
  const inbox = await tool('inbox', {});
  assert.match(inbox.content[0].text, /Nate Mertz \(from "Fence repairs"\) · new\n  id 3333[\s\S]*Fence quote came in\.\n  Call them back\./);
  assert.equal(b.calls.at(-1).args.all_too, false);

  const sent = await tool('message', { to: 'Nate', body: 'Booked the fence guy for Tuesday.', chat_id: 'chat:abcdef12' });
  assert.match(sent.content[0].text, /Sent to Nate Mertz/);
  assert.deepEqual(b.calls.at(-1).args.p, { to: 'Nate', body: 'Booked the fence guy for Tuesday.', from: 'chat:abcdef12' });

  await tool('message', { body: 'Thanks!', reply_to: '33333333-3333-3333-3333-333333333333' });
  assert.equal(b.calls.at(-1).args.p.reply_to, '33333333-3333-3333-3333-333333333333');

  const who = await tool('message', { body: 'Hi' });
  assert.equal(who.isError, true);
  assert.match(who.content[0].text, /You can message: Nate Mertz/);
  const bad = await tool('message', { to: 'bob', body: 'Hi' });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /No housemate called bob/);
});

test('a chat can give its own claude.ai link, and nothing else', () => {
  const ok = reportFrom({ summary: 'x', link: 'https://claude.ai/chat/0b1c2d3e-aaaa-bbbb-cccc-1234567890ab' });
  assert.equal(ok.node.attrs.url, 'https://claude.ai/chat/0b1c2d3e-aaaa-bbbb-cccc-1234567890ab');
  assert.equal(reportFrom({ summary: 'x', link: 'https://evil.example/claude.ai/chat/1' }).node.attrs.url, undefined);
  assert.equal(reportFrom({ summary: 'x', link: 'javascript:alert(1)' }).node.attrs.url, undefined);
});

test('workshop_post sends only what was given, and refuses bad input', () => {
  assert.deepEqual(workshopFrom({ key: 'TV-Night ', title: ' Night mode ', status: 'prototyping' }), { key: 'tv-night', title: 'Night mode', status: 'prototyping' });
  assert.deepEqual(workshopFrom({ key: 'a', link: '' }), { key: 'a', link: '' }); // empty clears the link
  assert.match(workshopFrom({ key: 'no spaces' }).error, /key/);
  assert.match(workshopFrom({ key: 'a', status: 'done' }).error, /status/);
  assert.deepEqual(workshopFrom({ key: 'a', status: 'retired', retired_why: ' same idea ', merged_into: 'B-Card' }), { key: 'a', status: 'retired', retired_why: 'same idea', merged_into: 'b-card' });
  assert.match(workshopFrom({ key: 'a', link: 'http://nope' }).error, /https/);
});

test('workshop_list reads out the bench and never shows any household tap', () => {
  assert.match(workshopText([]), /empty/);
  assert.match(workshopText([], true), /^PAUSED/);
  const t = workshopText([{ key: 'tv-night', title: 'Night mode', status: 'prototyping', pitch: 'Dim at night', reaction: 'promote', link: 'https://claude.ai/x' }]);
  assert.match(t, /Night mode \[prototyping\] \(tv-night\)/);
  assert.doesNotMatch(t, /PROMOTE|promote|NOT INTERESTED/);
  const r = workshopText([{ key: 'old', title: 'Old', status: 'retired', pitch: 'p', retired_why: 'same question', merged_into: 'new', created_at: '2026-12-08T10:00:00Z' }]);
  assert.match(r, /\[retired\] \(old\) · added 2026-12-08/);
  assert.match(r, /Retired into new: same question/);
});

test('workshop_log keeps only good entries and refuses bad ones', () => {
  assert.deepEqual(logFrom({ entries: [{ text: ' Tides have two highs ', kind: 'thought', at: '2026-12-04T20:30:00Z', cost: 0.004, dedupe: 'a' }] }),
    { entries: [{ kind: 'thought', text: 'Tides have two highs', at: '2026-12-04T20:30:00.000Z', cost: 0.004, dedupe: 'a' }] });
  assert.equal(logFrom({ entries: [{ text: 'x' }] }).entries[0].kind, 'note');
  assert.match(logFrom({ entries: [] }).error, /1 to 50/);
  assert.match(logFrom({ entries: [{ text: '' }] }).error, /text/);
  assert.match(logFrom({ entries: [{ text: 'x', kind: 'gossip' }] }).error, /kind/);
  assert.equal(logFrom({ entries: [{ text: 'x', at: 'nope', cost: -1 }] }).entries[0].at, undefined);
});

test('notifyWrenPush alerts each owner with repo, branch and message, and never throws', async () => {
  const { notifyWrenPush } = await import('./brainMcp.mjs');
  const sent = [];
  const ok = await notifyWrenPush({ repo: 'elliotmai/wren', branch: 'main', message: 'Add bees', short: 'abc1234' },
    { read: async () => [{ user_id: 'u1' }, { user_id: 'u1' }], send: async (to, n) => { sent.push([to, n]); } });
  assert.equal(ok, true);
  assert.equal(sent.length, 1);
  assert.match(sent[0][1].message, /elliotmai\/wren \(main abc1234\): Add bees/);
  assert.equal(sent[0][1].click, undefined);
  sent.length = 0;
  const url = 'https://github.com/elliotmai/wren/commit/' + 'a'.repeat(40);
  await notifyWrenPush({ repo: 'elliotmai/wren', branch: 'main', message: 'Add bees', short: 'aaaaaaa', url },
    { read: async () => [{ user_id: 'u1' }], send: async (to, n) => { sent.push([to, n]); } });
  assert.equal(sent[0][1].click, url);
  assert.ok(sent[0][1].message.endsWith('\n' + url));
  assert.equal(await notifyWrenPush({ repo: 'r', branch: 'b', message: 'm' }, { read: async () => { throw new Error('x'); } }), false);
});

test('wren layout: paths and commit messages follow the repo rules', async () => {
  const { wrenLayoutProblem: p, wrenMessageProblem: m } = await import('./brainMcp.mjs');
  for (const ok of ['README.md', 'CONTRIBUTING.md', 'notes/cicadas/prime-cycles-field-data.md', 'projects/bee-cam/README.md', 'projects/bee-cam/src/main.py', 'journal/2026-12-06.md', 'scripts/count-lcm.py', 'projects/phyllotaxis-packing/sunflower-1.svg', 'projects/phyllotaxis-packing/plot.png', 'projects/self/wren.scad', 'projects/self/wren.stl']) assert.equal(p(ok), '', ok);
  for (const bad of ['notes.md', 'stuff/a.md', 'notes/first-save.md', 'notes/Cicadas/a.md', 'notes/a/b_c.md', 'notes/a/b.exe', 'journal/today.md', 'scripts/x/y.py', 'projects/a.md', 'notes/a/.hidden.md', 'OTHER.md']) assert.notEqual(p(bad), '', bad);
  assert.equal(m('Add note on cicada prime cycles'), '');
  for (const bad of ['Update', 'Test the push alert', 'add lowercase note here', 'Add a note\nwith body', 'Add', 'A'.repeat(73), 'WIP']) assert.notEqual(m(bad), '', bad);
});

test('workshop_log accepts Wren’s richer kinds and asks', async () => {
  const { logFrom } = await import('./brainMcp.mjs');
  for (const kind of ['decision', 'sleep', 'want', 'look', 'script', 'ask']) assert.equal(logFrom({ entries: [{ kind, text: 'x' }] }).entries[0].kind, kind, kind);
  assert.match(logFrom({ entries: [{ kind: 'reply', text: 'x' }] }).error, /kind/);   // replies only come from the Asks page
});

test('notifyWrenAsk alerts each owner and opens the Asks page; empty or failing never throws', async () => {
  const { notifyWrenAsk } = await import('./brainMcp.mjs');
  const sent = [];
  const ok = await notifyWrenAsk({ title: 'Wren really wants something (91%)', body: 'Could you plug the probe in?' },
    { read: async () => [{ user_id: 'u1' }, { user_id: 'u1' }, { user_id: 'u2' }], send: async (to, n) => { sent.push([to, n]); }, origin: 'https://hive.example.com/' });
  assert.equal(ok, true); assert.equal(sent.length, 2);
  assert.equal(sent[0][1].click, 'https://hive.example.com/?wren=asks#workshop'); assert.match(sent[0][1].message, /plug the probe in/);
  assert.equal(await notifyWrenAsk({ body: '  ' }, { read: async () => [], send: async () => {} }), false);
  assert.equal(await notifyWrenAsk({ body: 'x' }, { read: async () => { throw new Error('x'); } }), false);
});
