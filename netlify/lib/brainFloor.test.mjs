import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checklistLine, floorFrom, loadFloor, pairChats, stepWords } from './brainFloor.mjs';
import { callTool, TOOLS } from './brainMcp.mjs';

const ME = '11111111-1111-1111-1111-111111111111';
const NOW = Date.parse('2026-12-23T02:00:00Z');
const at = (min) => new Date(NOW - min * 60_000).toISOString();
const node = (id, kind, extra = {}) => ({ id, key: `${kind}:${id}`, kind, title: id, parent_id: null, owner_id: ME, status: 'working', visibility: 'household', attrs: {}, last_seen_at: at(1), ...extra });
const ev = (node_id, min, extra = {}) => ({ id: `${node_id}${min}`, node_id, at: at(min), type: 'reply', summary: null, next_owner: null, next_line: null, private: false, ...extra });

const THREAD = 'https://claude.ai/code/project/chan_x?thread=cmsg_a';
const NODES = [
  node('kh', 'repo', { title: 'elliotmai/mykitchenhub', status: null, owner_id: null }),
  node('cg', 'repo', { title: 'elliotmai/cattle-graph', status: null, owner_id: null }),
  node('proj', 'project', { title: "Eli's Hive", status: null, owner_id: null }),
  node('s1', 'session', { title: 'user session', parent_id: 'kh', attrs: { url: 'https://claude.ai/code/session_1', source: 'claude-code' } }),
  node('c1', 'chat', { title: 'Overhaul the kitchen', parent_id: 'proj', attrs: { url: THREAD } }),
  node('sub', 'subagent', { parent_id: 's1', attrs: { agent: 'Explore' } }),
  node('s2', 'session', { title: 'Old quiet one', parent_id: 'kh', status: 'working', last_seen_at: at(90), attrs: { url: 'https://claude.ai/code/session_2' } }),
  node('gone', 'session', { title: 'Long ago', last_seen_at: at(60 * 60) }),
  node('ask', 'chat', { title: 'Try the shelf', parent_id: 'kh', status: 'waiting', last_seen_at: at(300) }),
  { ...node('crawl', 'session', { title: 'Crawl Hereford', parent_id: 'cg', attrs: { breed: 'Hereford', state: 'running', pct: 24.2, per_min: 13.2 } }), key: 'crawl:HERF' },
];
const EVENTS = [
  ev('c1', 5, { summary: 'Built the shelf.', payload: { headline: 'Shelf built' }, next_owner: 'claude' }),
  ev('ask', 300, { summary: 'Ready.', next_owner: 'you', next_line: 'Try the shelf.' }),
  ev('s1', 4, { type: 'prompt', summary: 'a private prompt', private: true }),
];
const REPORTS = [{ id: 1, node_id: 's1', at: new Date(NOW - 5 * 60_000 - 1500).toISOString(), kind: 'tool', tool: 'mcp__Hive_Brain__report' }];
const STREAM = [
  { id: 2, node_id: 's1', at: at(3), kind: 'prompt', body: 'secret words' },
  { id: 3, node_id: 's1', at: at(2), kind: 'tool', tool: 'Bash', body: '$ cat secret' },
  { id: 4, node_id: 's1', at: at(2), kind: 'tool', tool: 'Bash', body: '$ ls' },
];
const LISTS = [{ id: 5, node_id: 's1', at: at(3), tool: 'x', body: 'Checklist: ✱ Build the shelf' }];
const floor = () => floorFrom({ nodes: NODES, events: EVENTS, stream: STREAM, reports: REPORTS, lists: LISTS, me: ME, now: NOW });

test('a thread and the chat it reports as are one worker, at its repo’s bench, under its own title', () => {
  assert.deepEqual([...pairChats(NODES, EVENTS, REPORTS)], [['c1', 's1']]);
  const w = floor().workers.filter((x) => x.app === 'mykitchenhub' && x.state === 'working');
  assert.equal(w.length, 1);
  assert.equal(w[0].title, 'Overhaul the kitchen');
  assert.equal(w[0].link, THREAD);
  assert.equal(w[0].doing, 'Build the shelf');
  assert.deepEqual(w[0].steps.map((s) => s.text), ['Running a command', 'Reading a new message']);
});

test('two sessions reporting at once leave the chat unpaired', () => {
  assert.equal(pairChats(NODES, EVENTS, [...REPORTS, { ...REPORTS[0], node_id: 's2' }]).size, 0);
});

test('quiet work rests, work long gone is not there, an open ask waits', () => {
  const by = Object.fromEntries(floor().workers.map((w) => [w.title, w]));
  assert.equal(by['Old quiet one'].state, 'resting');
  assert.equal(by['Long ago'], undefined);
  assert.equal(by['Try the shelf'].state, 'waiting');
  assert.equal(by['Try the shelf'].ask, 'Try the shelf.');
});

test('helpers stand with their thread, crawlers are machines', () => {
  const f = floor();
  assert.deepEqual(f.helpers.map((x) => [x.of, x.title, x.state]), [['s1', 'Explore', 'working']]);
  assert.deepEqual(f.machines.map((m) => [m.title, m.app, m.per_min]), [['Hereford', 'cattle-graph', 13.2]]);
  assert.ok(!f.workers.some((w) => /Crawl/.test(w.title)));
});

test('no command, prompt or private line leaves in its own words', () => {
  const all = JSON.stringify(floor());
  assert.ok(!/secret|private prompt|\$ /.test(all));
  assert.equal(floor().feed[0].text, 'Shelf built');
  assert.equal(stepWords({ kind: 'tool', tool: 'mcp__Whatever__x' }), 'Using a tool');
  assert.equal(checklistLine('Checklist: Make sure nothing is lost'), 'Make sure nothing is lost');
});

test('reads only the key person’s rows, and steps without their text', async () => {
  const seen = [];
  const call = async (path) => {
    seen.push(path);
    if (path.startsWith('/rest/v1/rpc/key_user')) return new Response(JSON.stringify(ME));
    if (path.startsWith('/rest/v1/nodes') && path.includes('owner_id=eq.')) return new Response(JSON.stringify(NODES.filter((n) => n.owner_id)));
    if (path.startsWith('/rest/v1/nodes')) return new Response(JSON.stringify(NODES.filter((n) => !n.owner_id)));
    if (path.startsWith('/rest/v1/events')) return new Response(JSON.stringify(EVENTS));
    if (path.startsWith('/rest/v1/stream')) return new Response(JSON.stringify(path.includes('update_progress_checklist') ? LISTS : path.includes('Hive_Brain__report') ? REPORTS : STREAM));
    return new Response('{}', { status: 404 });
  };
  const r = await loadFloor(call, 'h', NOW);
  assert.equal(r.status, 200);
  assert.ok(seen.filter((p) => !p.includes('/rpc/') && !p.includes('id=in.')).every((p) => p.includes(`owner_id=eq.${ME}`)));
  assert.ok(seen.filter((p) => p.includes('/stream') && p.includes('body')).every((p) => p.includes('update_progress_checklist')));
  assert.ok(TOOLS.find((t) => t.name === 'project_floor').annotations.readOnlyHint);
  const out = await callTool('project_floor', {}, { call, h: 'h' });
  assert.ok(Array.isArray(out.structuredContent.workers));
});
