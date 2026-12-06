import { test } from 'node:test';
import assert from 'node:assert/strict';
import { system, firings, needsYou, usage, knowledgeBy, ago, compact, layout, label, systemSpan } from './brainModel.js';

const NOW = Date.parse('2026-11-28T12:00:00Z');
const at = (min) => new Date(NOW - min * 60_000).toISOString();

const nodes = [
  { id: 'r1', key: 'repo:elliotmai/muster', kind: 'repo', title: 'elliotmai/muster', status: 'working', last_seen_at: at(1) },
  { id: 'r2', key: 'repo:elliotmai/Fridge-Board', kind: 'repo', title: 'elliotmai/Fridge-Board', status: 'idle', last_seen_at: at(90) },
  { id: 's1', key: 'session:1', kind: 'session', title: 'Build the brain', parent_id: 'r1', status: 'waiting', last_seen_at: at(2) },
  { id: 's2', key: 'session:2', kind: 'session', title: 'Fix tests', parent_id: 'r1', status: 'done', last_seen_at: at(30) },
  { id: 's3', key: 'session:3', kind: 'session', title: 'Many repos', status: 'working', last_seen_at: at(5) },
  { id: 'a1', key: 'subagent:1', kind: 'subagent', title: 'Explore', parent_id: 's1', status: 'done', last_seen_at: at(3) },
];

const events = [
  { id: 1, node_id: 's1', at: at(10), type: 'reply', next_owner: 'claude', next_line: 'Build it', tokens: 1000 },
  { id: 2, node_id: 's1', at: at(2), type: 'reply', next_owner: 'you', next_line: 'Approve the plan', tokens: 500, cost_usd: 0.25 },
  { id: 3, node_id: 's2', at: at(30), type: 'reply', next_owner: 'nothing', tokens: 2000 },
  { id: 4, node_id: 's3', at: at(60 * 24 * 3), type: 'reply', tokens: 300 },
  { id: 5, node_id: 's3', at: at(60 * 24 * 30), type: 'reply', tokens: 99999 },
];

test('planets carry their sessions, subagents ride with their session, orphans go on Other work', () => {
  const sys = system(nodes);
  assert.deepEqual(sys.map((p) => p.node.id), ['r1', 'other', 'r2'], 'busiest first, empty planets still shown');
  const muster = sys[0];
  assert.deepEqual(muster.moons.map((m) => m.node.id), ['s1', 's2']);
  assert.deepEqual(muster.moons[0].subs.map((s) => s.id), ['a1']);
  assert.equal(muster.active, 1);
  assert.equal(sys[1].node.title, 'Other work');
  assert.equal(label(nodes[0]), 'muster');
});

test('firings go to the target, else up to the parent, and only for recent events', () => {
  const ev = [
    { id: 'a', node_id: 's1', at: new Date(NOW - 1000).toISOString() },
    { id: 'b', node_id: 's1', to_node_id: 'r2', at: new Date(NOW - 500).toISOString() },
    { id: 'c', node_id: 's1', at: new Date(NOW - 60_000).toISOString() },
    { id: 'd', node_id: 's3', at: new Date(NOW - 100).toISOString() },
  ];
  assert.deepEqual(firings(ev, nodes, NOW).map((f) => [f.id, f.to]), [['a', 'r1'], ['b', 'r2']]);
});

test('needs you lists waiting sessions with the YOU: line they ended on', () => {
  const list = needsYou(nodes, events, null, NOW);
  assert.equal(list.length, 1);
  assert.equal(list[0].node.id, 's1');
  assert.equal(list[0].line, 'Approve the plan');
  assert.equal(list[0].planet.id, 'r1');
});

test('usage adds up tokens per day and per planet, inside the window only', () => {
  const u = usage(events, nodes, NOW, 14);
  assert.equal(u.days.length, 14);
  assert.equal(u.days.at(-1).tokens, 3500);
  assert.equal(u.total.tokens, 3800, 'the 30-day-old event is outside');
  assert.equal(u.total.sessions, 3);
  assert.equal(u.total.cost, 0.25);
  assert.deepEqual(u.planets.map((p) => [p.node.id, p.tokens, p.sessions]), [['r1', 3500, 2], ['other', 300, 1]]);
});

test('knowledge shows what is believed now, with what it replaced', () => {
  const rows = [
    { id: 'k1', subject: 'hive.region', title: 'Region', body: 'us-east-1', status: 'superseded', created_at: '2026-11-01' },
    { id: 'k2', subject: 'hive.region', title: 'Region', body: 'us-west-2', status: 'current', created_at: '2026-11-20' },
    { id: 'k3', subject: 'muster.deploy', title: 'Deploy', body: 'Netlify', status: 'disputed', created_at: '2026-11-21' },
    { id: 'k4', subject: null, title: 'Loose note', body: 'x', status: 'current', created_at: '2026-11-22' },
    { id: 'k5', subject: 'old.thing', title: 'Gone', body: 'y', status: 'superseded', created_at: '2026-11-02' },
  ];
  const g = knowledgeBy(rows);
  assert.deepEqual(g.map((x) => x.name), ['hive', 'muster', 'notes'], 'a subject with only replaced versions is left out');
  assert.equal(g[0].items[0].now[0].body, 'us-west-2');
  assert.equal(g[0].items[0].history[0].body, 'us-east-1');
  assert.equal(g[1].items[0].now[0].status, 'disputed');
});

test('small helpers read at a glance', () => {
  assert.equal(ago(at(0), NOW), 'now');
  assert.equal(ago(at(5), NOW), '5m');
  assert.equal(ago(at(180), NOW), '3h');
  assert.equal(ago(at(60 * 49), NOW), '2d');
  assert.equal(compact(950), '950');
  assert.equal(compact(1234), '1.2k');
  assert.equal(compact(56_000), '56k');
  assert.equal(compact(3_400_000), '3.4M');
});

test('the solar layout puts every planet and moon inside the square', () => {
  const sys = system(nodes);
  const size = systemSpan(sys);
  for (const t of [0, 100, 5000]) {
    const pos = layout(sys, size, t);
    for (const id of ['sun', 'r1', 'r2', 'other', 's1', 's2', 's3', 'a1']) {
      const p = pos.get(id);
      assert.ok(p, id);
      assert.ok(p.x - p.r >= 0 && p.x + p.r <= size && p.y - p.r >= 0 && p.y + p.r <= size, `${id} at ${t}`);
    }
  }
});

test('an app with no sessions rides on the repo that ships it', () => {
  const ns = [
    { id: 'r', key: 'repo:a/kitchen', kind: 'repo', title: 'a/kitchen', last_seen_at: at(1) },
    { id: 'app1', key: 'app:kitchenhub', kind: 'app', title: 'KitchenHub', last_seen_at: at(1) },
    { id: 'app2', key: 'app:loner', kind: 'app', title: 'Loner', last_seen_at: at(1) },
  ];
  const sys = system(ns, [{ src: 'r', dst: 'app1', rel: 'works_on' }]);
  assert.deepEqual(sys.map((p) => p.node.id).sort(), ['app2', 'r'], 'a linked, empty app is folded in; an unlinked one stays');
  assert.deepEqual(sys.find((p) => p.node.id === 'r').apps.map((a) => a.title), ['KitchenHub']);
});

test('zooming keeps the point under the finger still, and stays within limits', async () => {
  const { zoomAt, centerOn } = await import('./brainModel.js');
  const v = zoomAt({ x: 0, y: 0, k: 1 }, 2, 100, 50);
  assert.deepEqual(v, { k: 2, x: -100, y: -50 });
  assert.equal(100, v.x + 100 * v.k, 'content point 100 still drawn at 100');
  assert.equal(zoomAt({ x: 0, y: 0, k: 10 }, 5, 0, 0).k, 12);
  assert.equal(zoomAt({ x: 0, y: 0, k: 1 }, 0.1, 0, 0).k, 0.6);
  assert.deepEqual(centerOn(50, 80, 3, 400), { k: 3, x: 50, y: -40 });
});

test('a focused planet opens up to 36 moons; active-only keeps what is running', async () => {
  const { layout: lay, onlyActive, eventsFor } = await import('./brainModel.js');
  const many = { node: { id: 'p', kind: 'repo', title: 'p' }, moons: Array.from({ length: 40 }, (_, i) => ({ node: { id: `m${i}`, status: i % 2 ? 'done' : 'working' }, subs: [] })), active: 20 };
  assert.equal([...lay([many], 400, 0).keys()].filter((k) => k.startsWith('m')).length, 12);
  assert.equal([...lay([many], 400, 0, { focus: 'p' }).keys()].filter((k) => k.startsWith('m')).length, 36);
  const act = onlyActive([many, { node: { id: 'q' }, moons: [{ node: { id: 'x', status: 'done' }, subs: [] }] }]);
  assert.deepEqual(act.map((p) => [p.node.id, p.moons.length]), [['p', 20]]);
  assert.deepEqual(eventsFor(events, 's1', 1).map((e) => e.id), [2]);
});

test('messages read as from and to people, with what waits on me', async () => {
  const { messageList } = await import('./brainModel.js');
  const mates = [{ user_id: 'n', name: 'Nate Mertz' }];
  const list = messageList([
    { id: 1, from_user: 'e', to_user: 'n', body: 'Fence quote is in', created_at: '2026-11-28T10:00:00Z', read_at: null },
    { id: 2, from_user: 'n', to_user: 'e', body: 'Thanks', created_at: '2026-11-28T11:00:00Z', read_at: null },
    { id: 3, from_user: 'n', to_user: 'e', body: 'Old', created_at: '2026-11-27T11:00:00Z', read_at: '2026-11-27T12:00:00Z' },
  ], 'e', mates);
  assert.deepEqual(list.map((m) => [m.id, m.fromName, m.toName, m.unread, m.other]), [
    [2, 'Nate Mertz', 'You', true, 'n'], [1, 'You', 'Nate Mertz', false, 'n'], [3, 'Nate Mertz', 'You', false, 'n'],
  ]);
});

test('each household member gets their own system; a shared repo appears in both with only their sessions', async () => {
  const { galaxy, placeSystems, homes, firingEnds, sk, lookOf } = await import('./brainModel.js');
  const ns = [
    { id: 'r', key: 'repo:a/hive', kind: 'repo', title: 'a/hive', owner_id: 'e', last_seen_at: at(1) },
    { id: 'r2', key: 'repo:a/farm', kind: 'repo', title: 'a/farm', owner_id: 'e', last_seen_at: at(1) },
    { id: 'se', key: 'session:e', kind: 'session', title: 'Eli works', parent_id: 'r', owner_id: 'e', status: 'working', last_seen_at: at(1) },
    { id: 'sn', key: 'session:n', kind: 'session', title: 'Nate works', parent_id: 'r', owner_id: 'n', status: 'working', last_seen_at: at(1) },
    { id: 'an', key: 'subagent:n', kind: 'subagent', title: 'Explore', parent_id: 'sn', owner_id: 'n', status: 'done', last_seen_at: at(1) },
  ];
  const g = galaxy(ns, [], [{ id: 'e', name: 'Eli' }, { id: 'n', name: 'Nate' }]);
  assert.deepEqual(g.map((x) => [x.name, x.planets.map((p) => [p.node.id, p.moons.map((m) => m.node.id)])]), [
    ['Eli', [['r', ['se']], ['r2', []]]],
    ['Nate', [['r', ['sn']]]],
  ], 'an empty repo stays with whoever owns it');
  assert.equal(galaxy(ns.filter((n) => n.owner_id === 'e'), [], [{ id: 'e', name: 'Eli' }]).length, 1);

  const { pos, cells, world, fit } = placeSystems(g, 800, 400, 0);
  assert.equal(cells.length, 2);
  assert.ok(cells[1].x - (cells[0].x + cells[0].s) >= cells[0].s, 'more than a system of empty space between systems');
  assert.ok(cells[0].s >= 400, 'each system is at least a whole screen when you fly to it');
  assert.ok(pos.has(sk('e', 'r')) && pos.has(sk('n', 'r')) && pos.has(sk('n', 'sun')) && pos.has(sk('n', 'an')));
  for (const [k, p] of pos) assert.ok(p.x - p.r >= 0 && p.x + p.r <= world.w && p.y - p.r >= 0 && p.y + p.r <= world.h, k);
  assert.ok(world.w * fit.k <= 800.001 && world.h * fit.k <= 400.001, 'the zoomed-out view shows everyone');
  assert.ok(placeSystems(g, 400, 800).cells[1].y > 400, 'stacked when tall');
  const one = placeSystems(g.slice(0, 1), 800, 400);
  assert.ok(Math.abs(Math.min(800 / one.world.w, 400 / one.world.h) - one.fit.k) < 1e-9, 'one system fills the screen');

  const home = homes(g);
  assert.deepEqual(firingEnds({ from: 'sn', to: 'r' }, home, pos), { from: 'n|sn', to: 'n|r' });
  assert.deepEqual(firingEnds({ from: 'sn', to: 'se' }, home, pos), { from: 'n|sn', to: 'e|se' }, 'a message across systems');
  assert.deepEqual(firingEnds({ from: 'sn', to: 'nowhere' }, home, pos), { from: 'n|sn', to: 'n|sun' });
  assert.equal(lookOf('repo:a/hive'), lookOf('repo:a/hive'));
});

test('the starfield never runs out: it wraps however far you go', async () => {
  const { stars, starsAt } = await import('./brainModel.js');
  const list = stars(300, 200, 50);
  for (const [dx, dy] of [[0, 0], [12345, -9876], [-1e6, 3e5]]) {
    for (const s of starsAt(list, 300, 200, dx, dy)) assert.ok(s.x >= 0 && s.x < 300 && s.y >= 0 && s.y < 200);
  }
});

test('no two planets share or cross an orbit, even with a planet opened', () => {
  const ns = [];
  for (let i = 0; i < 14; i++) {
    ns.push({ id: `r${i}`, key: `repo:a/p${i}`, kind: 'repo', title: `a/p${i}`, last_seen_at: at(1) });
    for (let j = 0; j < (i * 5) % 40; j++) {
      ns.push({ id: `s${i}-${j}`, key: `session:${i}-${j}`, kind: 'session', title: 'x', parent_id: `r${i}`, status: 'working', last_seen_at: at(1) });
      if (j % 3 === 0) ns.push({ id: `a${i}-${j}`, key: `subagent:${i}-${j}`, kind: 'subagent', title: 'y', parent_id: `s${i}-${j}`, status: 'working', last_seen_at: at(1) });
    }
  }
  const sys = system(ns);
  assert.equal(sys.length, 14);
  const size = systemSpan(sys);
  for (const focus of [null, 'r7', 'r13']) for (const t of [0, 333, 9000]) {
    const pos = layout(sys, size, t, { focus });
    const sun = pos.get('sun');
    // Each planet's band: the nearest and farthest anything of it gets from the sun.
    const bands = sys.map((p) => {
      const pl = pos.get(p.node.id);
      const ds = [pl, ...p.moons.flatMap((m) => [pos.get(m.node.id), ...m.subs.map((s) => pos.get(s.id))])].filter(Boolean)
        .map((q) => Math.hypot(q.x - sun.x, q.y - sun.y));
      const ringR = p.moons.length >= 6 ? pl.r * 2.31 : pl.r;
      return { lo: Math.min(pl.orbit - ringR, ...ds.map((d) => d - 3.5)), hi: Math.max(pl.orbit + ringR, ...ds.map((d) => d + 3.5)), orbit: pl.orbit };
    }).sort((a, b) => a.orbit - b.orbit);
    assert.equal(new Set(bands.map((b) => Math.round(b.orbit))).size, sys.length, 'every planet has its own orbit');
    assert.ok(bands[0].lo > sun.r, 'clear of the sun');
    for (let i = 1; i < bands.length; i++) assert.ok(bands[i].lo > bands[i - 1].hi, `lanes ${i - 1} and ${i} apart (focus ${focus}, t ${t})`);
    assert.ok(bands[bands.length - 1].hi <= size / 2, 'inside the square');
  }
});

test('needs you: only my work, everything whose latest What\'s Next is YOU, until I clear it', async () => {
  const { needsYou: nv, waitingCount } = await import('./brainModel.js');
  const ns = [
    { id: 'r', kind: 'repo', key: 'repo:a/b', title: 'a/b' },
    { id: 'm1', kind: 'chat', parent_id: 'r', owner_id: 'me', status: 'waiting', last_seen_at: '2026-11-29T10:00:00Z' },
    { id: 'm5', kind: 'chat', parent_id: 'r', owner_id: 'me', status: 'done', last_seen_at: '2026-11-29T10:00:00Z' },
    { id: 'm6', kind: 'session', parent_id: 'r', owner_id: 'me', status: 'idle', last_seen_at: '2026-11-01T10:00:00Z' },
    { id: 'm2', kind: 'session', parent_id: 'r', owner_id: 'me', status: 'waiting', last_seen_at: '2026-11-29T11:00:00Z', attrs: { cleared_at: '2026-11-29T12:00:00Z' } },
    { id: 'm3', kind: 'session', parent_id: 'r', owner_id: 'mate', status: 'waiting', last_seen_at: '2026-11-29T11:00:00Z' },
    { id: 'm4', kind: 'session', parent_id: 'r', owner_id: 'me', status: 'idle', last_seen_at: '2026-11-29T11:00:00Z' },
  ];
  const ev = [
    { id: 1, node_id: 'm1', at: '2026-11-29T10:00:00Z', next_owner: 'you', next_line: 'Try the timeline' },
    { id: 2, node_id: 'm2', at: '2026-11-29T11:00:00Z', next_owner: 'you', next_line: 'Old ask' },
    { id: 3, node_id: 'm3', at: '2026-11-29T11:00:00Z', next_owner: 'you', next_line: 'Theirs' },
    { id: 4, node_id: 'm4', at: '2026-11-29T09:00:00Z', next_owner: 'you', next_line: 'Superseded' },
    { id: 5, node_id: 'm4', at: '2026-11-29T11:00:00Z', next_owner: 'claude', next_line: 'Mine now' },
    { id: 6, node_id: 'm5', at: '2026-11-29T10:00:00Z', next_owner: 'you', next_line: 'Ended chat' },
    { id: 7, node_id: 'm6', at: '2026-11-01T10:00:00Z', next_owner: 'you', next_line: 'Long quiet' },
  ];
  const list = nv(ns, ev, 'me', Date.parse('2026-11-29T13:00:00Z'));
  assert.deepEqual(list.map((x) => x.node.id), ['m1', 'm5', 'm6'], 'an ask stays, ended or quiet, until answered or cleared; a housemate\'s and a superseded ask do not count');
  assert.deepEqual(list.map((x) => x.stale), [false, false, true], 'a long-quiet ask is marked stale, not hidden');
  assert.equal(list[0].line, 'Try the timeline');
  assert.equal(list[0].planet.id, 'r');
  assert.equal(waitingCount(ns, ev, [{ to_user: 'me', read_at: null }, { to_user: 'me', read_at: 'x' }, { to_user: 'mate' }], 'me', Date.parse('2026-11-29T13:00:00Z')), 4);
});

test('raw markup titles become readable, and links go to the work', async () => {
  const { readableTitles, linkFor } = await import('./brainModel.js');
  const ns = [
    { id: 'r', kind: 'repo', key: 'repo:elliotmai/muster', title: 'elliotmai/muster' },
    { id: 's', kind: 'session', parent_id: 'r', title: '<wake reason="mention" current-time="x">', attrs: { url: 'https://claude.ai/code/session_01A' } },
    { id: 't', kind: 'session', parent_id: 'r', title: '<wake reason="spawn">' },
    { id: 'a', kind: 'subagent', parent_id: 's', title: 'Explore' },
    { id: 'c', kind: 'task', parent_id: 'r', title: 'Fix', attrs: { commit: 'abc123' } },
    { id: 'x', kind: 'chat', title: 'Hi', attrs: { url: 'javascript:alert(1)' } },
  ];
  const out = readableTitles(ns, [{ node_id: 's', at: '1', summary: 'Merged the fix. Next I will tidy up.' }]);
  assert.equal(out[1].title, 'Merged the fix.');
  assert.equal(out[2].title, 'muster session');
  assert.equal(linkFor(ns[1]), 'https://claude.ai/code/session_01A');
  assert.equal(linkFor(ns[3], ns), 'https://claude.ai/code/session_01A', 'a subagent jumps to its session');
  assert.equal(linkFor(ns[0]), 'https://github.com/elliotmai/muster');
  assert.equal(linkFor(ns[4], ns), 'https://github.com/elliotmai/muster/commit/abc123');
  assert.equal(linkFor(ns[5]), null, 'only claude.ai and GitHub links');
});

test('constellations join planets that share work, strongest first', async () => {
  const { constellations, telemetry, transmissions, replayAt } = await import('./brainModel.js');
  const systems = [{ id: 'me', planets: [
    { node: { id: 'r1' }, moons: [{ node: { id: 's1', title: 'Brain' }, subs: [{ id: 'a1' }] }, { node: { id: 's2', title: 'Kitchen' }, subs: [] }] },
    { node: { id: 'r2' }, moons: [] },
    { node: { id: 'r3' }, moons: [], apps: [{ id: 'app' }] },
  ] }];
  const nodes = [{ id: 'r1', kind: 'repo' }, { id: 'r2', kind: 'repo' }, { id: 'r3', kind: 'repo' }, { id: 'app', kind: 'app' }, { id: 's1', kind: 'session' }, { id: 's2', kind: 'session' }, { id: 'a1', kind: 'subagent' }];
  const edges = [
    { src: 's1', dst: 'r2', rel: 'works_on' }, { src: 'a1', dst: 'r2', rel: 'works_on' },
    { src: 's2', dst: 'r2', rel: 'works_on' }, { src: 's2', dst: 'app', rel: 'works_on' },
  ];
  const links = constellations(systems, nodes, edges);
  assert.deepEqual(links.map((l) => [l.a, l.b, l.w]), [['r1', 'r2', 2], ['r1', 'r3', 1]], 'a session and its subagent count once; an app counts as its repo');
  assert.deepEqual(links[0].via, ['Brain', 'Kitchen']);

  const now = Date.parse('2026-11-29T12:00:00Z');
  const ev = [{ id: 1, node_id: 's1', at: '2026-11-29T11:30:00Z', tokens: 10 }, { id: 2, node_id: 's2', at: '2026-11-28T13:00:00Z' }, { id: 3, node_id: 'gone', at: '2026-11-29T11:59:00Z' }];
  const tm = telemetry([{ id: 's1', kind: 'session', status: 'working' }], ev, now);
  assert.equal(tm.working, 1); assert.equal(tm.hour, 2); assert.equal(tm.day, 3); assert.equal(tm.trace.length, 24); assert.equal(tm.trace[23], 2);
  assert.deepEqual(transmissions(ev, nodes).map((e) => e.id), [1, 2], 'newest first, only known work');

  const r = replayAt([{ id: 9, node_id: 's1', at: new Date(now + 60_000).toISOString() }], [{ id: 's1', parent_id: 'r1' }, { id: 'r1' }], { from: now, elapsedMs: 1000, speed: 120 });
  assert.equal(r.vnow, now + 120_000);
  assert.equal(r.lit.length, 1); assert.equal(r.lit[0].age, 500, 'age in real milliseconds');
});

test('needs you empties as the person acts: answers, twins, chats moving on, clearing', async () => {
  const { needsYou: nv, whoseMove } = await import('./brainModel.js');
  const url = 'https://claude.ai/code/project/chan_X?thread=cmsg_A';
  const ns = [
    { id: 'r', kind: 'repo', key: 'repo:a/b', title: 'a/b' },
    // A project thread: its session (hooks) and its connector chat share a link.
    { id: 'ts', kind: 'session', parent_id: 'r', owner_id: 'me', status: 'done', last_seen_at: '2026-12-03T10:10:00Z', attrs: { url } },
    { id: 'tc', kind: 'chat', parent_id: 'r', owner_id: 'me', status: 'waiting', last_seen_at: '2026-12-03T10:00:00Z', attrs: { url } },
    // A claude.ai chat that reported again after asking.
    { id: 'c2', kind: 'chat', parent_id: 'r', owner_id: 'me', status: 'waiting', last_seen_at: '2026-12-03T11:00:00Z' },
    // A thread whose session ended (container stopped) with the ask still open.
    { id: 's3', kind: 'session', parent_id: 'r', owner_id: 'me', status: 'done', last_seen_at: '2026-12-03T09:00:00Z', attrs: { url: 'u3' } },
    { id: 'c3', kind: 'chat', parent_id: 'r', owner_id: 'me', status: 'waiting', last_seen_at: '2026-12-03T09:00:00Z', attrs: { url: 'u3' } },
    // Asked, then cleared on the twin.
    { id: 's4', kind: 'session', parent_id: 'r', owner_id: 'me', status: 'waiting', last_seen_at: '2026-12-03T08:00:00Z', attrs: { url: 'u4', cleared_at: '2026-12-03T08:30:00Z' } },
    { id: 'c4', kind: 'chat', parent_id: 'r', owner_id: 'me', status: 'waiting', last_seen_at: '2026-12-03T08:00:00Z', attrs: { url: 'u4' } },
  ];
  const ev = [
    { id: 1, node_id: 'tc', at: '2026-12-03T10:00:00Z', type: 'reply', next_owner: 'you', next_line: 'Approve the card' },
    { id: 2, node_id: 'ts', at: '2026-12-03T10:05:00Z', type: 'prompt' }, // a machine wake: changes nothing
    { id: 3, node_id: 'c2', at: '2026-12-03T10:30:00Z', type: 'reply', next_owner: 'you', next_line: 'Pick one' },
    { id: 4, node_id: 'c2', at: '2026-12-03T11:00:00Z', type: 'decision', summary: 'Picked B' },
    { id: 5, node_id: 's3', at: '2026-12-03T09:00:00Z', type: 'reply', next_owner: 'you', next_line: 'Install the app' },
    { id: 6, node_id: 's3', at: '2026-12-03T09:05:00Z', type: 'end' },
    { id: 7, node_id: 'c4', at: '2026-12-03T08:00:00Z', type: 'reply', next_owner: 'you', next_line: 'Old' },
  ];
  const now = Date.parse('2026-12-03T12:00:00Z');
  let list = nv(ns, ev, 'me', now);
  assert.deepEqual(list.map((x) => x.node.id), ['tc', 's3'], 'twins count once; a stopped session keeps its ask; a chat that moved on and a cleared twin drop out');
  assert.equal(list[0].line, 'Approve the card');
  assert.equal(whoseMove(ns, ev).get('c2').owner, 'claude');
  assert.equal(whoseMove(ns, ev).get('c4').owner, 'nothing');

  // The person answers in the thread: the hook reports their prompt as Claude's move.
  const answered = [...ev, { id: 8, node_id: 'ts', at: '2026-12-03T10:20:00Z', type: 'prompt', next_owner: 'claude' }];
  list = nv(ns, answered, 'me', now);
  assert.deepEqual(list.map((x) => x.node.id), ['s3']);
  assert.equal(whoseMove(ns, answered).get('tc').owner, 'claude', 'the chat twin follows its session');

  // Quiet for more than three days: still listed, marked stale, until answered or Done.
  const later = nv(ns, ev, 'me', Date.parse('2026-12-20T12:00:00Z'));
  assert.deepEqual(later.map((x) => x.node.id), ['tc', 's3']);
  assert.ok(later.every((x) => x.stale));
  assert.ok(list.every((x) => !x.stale));
});

test('one app under several names is one planet, ignoring case, owner and kind', async () => {
  const { system: sys } = await import('./brainModel.js');
  const ns = [
    { id: 'a', kind: 'repo', key: 'repo:elliotmai/GalaxyFarm', title: 'elliotmai/GalaxyFarm', last_seen_at: '2026-12-01T00:00:00Z' },
    { id: 'b', kind: 'repo', key: 'repo:elliotmai/galaxyfarm', title: 'elliotmai/GalaxyFarm', last_seen_at: '2026-12-03T00:00:00Z' },
    { id: 'c', kind: 'app', key: 'app:galaxyfarm', title: 'galaxyfarm', last_seen_at: '2026-12-02T00:00:00Z' },
    { id: 's1', kind: 'session', parent_id: 'a', last_seen_at: '2026-12-01T00:00:00Z' },
    { id: 's2', kind: 'chat', parent_id: 'c', last_seen_at: '2026-12-02T00:00:00Z' },
  ];
  const p = sys(ns);
  assert.equal(p.length, 1);
  assert.equal(p[0].node.id, 'b', 'the most recent repo stands for the group');
  assert.deepEqual(p[0].moons.map((m) => m.node.id).sort(), ['s1', 's2']);
});

test('the same ask reported from several places is one item, and Done covers them all', async () => {
  const { combineAsks } = await import('./brainModel.js');
  const gf = { id: 'gf' };
  const it = (id, title, line, planet = null, at = '2026-12-01') => ({ node: { id, title }, line, planet, at });
  const out = combineAsks([
    it('q', 'Bring FlightWall, Cortex and coop projects in', 'a Nov 29 GalaxyFarm item that says "Open Chickens › Coop once the deploy finishes and tell me what it says." I left it.'),
    it('s', 'Add chicken RFID screen to GalaxyFarm', 'Open Chickens › Coop after the deploy and tell me what it shows.', gf),
    it('c', 'GalaxyFarm chicken RFID screen', 'Open Chickens › Coop once the deploy finishes and tell me what it says.'),
    it('b1', 'Rebuild the breeding group flow', "Pair Dad's tablet in Settings, Devices, and lock it to ZNT Office"),
    it('b2', 'Rebuild the breeding group flow', "Pair Dad's tablet in Settings, Devices, and lock it to ZNT Office"),
    it('k', 'Redesign the Hive settings page', 'Open Hive Settings on your phone and check the new layout'),
    it('n', 'Add ntfy notifications to Hive', 'Open Hive, Account, Phone notifications, and send yourself a test.'),
  ]);
  assert.deepEqual(out.map((x) => x.nodes.map((n) => n.id)), [['q', 's', 'c'], ['b1', 'b2'], ['k'], ['n']]);
  assert.equal(out[0].node.id, 'q', 'the newest stands for the group');
});

test('a waiting chat with no What\'s Next left in view still clears on Done; Fridge-Board shows as Hive', async () => {
  const { whoseMove: wm, label: lb, system: sys } = await import('./brainModel.js');
  const ns = [{ id: 'c', kind: 'chat', status: 'waiting', attrs: { cleared_at: '2026-12-03T16:06:00Z' } }, { id: 'd', kind: 'chat', status: 'waiting' }];
  assert.equal(wm(ns, []).get('c').owner, 'nothing');
  assert.equal(wm(ns, []).get('d').owner, 'you');
  assert.equal(lb({ kind: 'repo', title: 'elliotmai/Fridge-Board' }), 'Hive');
  const p = sys([
    { id: 'r', kind: 'repo', key: 'repo:elliotmai/Fridge-Board', title: 'elliotmai/Fridge-Board', last_seen_at: '2026-12-03' },
    { id: 'h', kind: 'app', key: 'app:hive', title: 'hive', last_seen_at: '2026-12-02' },
    { id: 's', kind: 'session', parent_id: 'h', last_seen_at: '2026-12-02' },
  ]);
  assert.equal(p.length, 1);
  assert.equal(lb(p[0].node), 'Hive');
});

test('on hold: out of Needs you and its count, listed apart, back on resume, gone on Done', async () => {
  const { needsYou: nv, heldAsks, whoseMove } = await import('./brainModel.js');
  const base = [
    { id: 'r', kind: 'repo', key: 'repo:a/b', title: 'a/b' },
    { id: 'ts', kind: 'session', parent_id: 'r', owner_id: 'me', status: 'done', last_seen_at: '2026-12-03T10:00:00Z', attrs: { url: 'u1' } },
    { id: 'tc', kind: 'chat', parent_id: 'r', owner_id: 'me', status: 'waiting', last_seen_at: '2026-12-03T10:00:00Z', attrs: { url: 'u1' } },
    { id: 'x', kind: 'chat', parent_id: 'r', owner_id: 'me', status: 'waiting', last_seen_at: '2026-12-03T09:00:00Z' },
  ];
  const ev = [
    { id: 1, node_id: 'tc', at: '2026-12-03T10:00:00Z', type: 'reply', next_owner: 'you', next_line: 'Plug in the coop readers' },
    { id: 2, node_id: 'x', at: '2026-12-03T09:00:00Z', type: 'reply', next_owner: 'you', next_line: 'Pick a color' },
  ];
  const now = Date.parse('2026-12-03T12:00:00Z');
  const hold = (ns, id, attrs) => ns.map((n) => (n.id === id ? { ...n, attrs: { ...n.attrs, ...attrs } } : n));
  // Held on one twin: the whole piece of work is parked, even a later YOU line from it.
  let ns = hold(base, 'ts', { held_at: '2026-12-03T11:00:00Z' });
  const later = [...ev, { id: 3, node_id: 'tc', at: '2026-12-03T11:30:00Z', type: 'reply', next_owner: 'you', next_line: 'Plug in the coop readers' }];
  assert.deepEqual(nv(ns, later, 'me', now).map((x) => x.node.id), ['x']);
  const held = heldAsks(ns, later, 'me', now);
  assert.deepEqual(held.map((x) => x.node.id), ['tc']);
  assert.equal(held[0].heldAt, '2026-12-03T11:00:00.000Z');
  assert.equal(whoseMove(ns, later).get('tc').owner, 'nothing');
  assert.equal(whoseMove(ns, later).get('tc').held, true);
  // Brought back (the hold taken off): it asks again.
  assert.deepEqual(nv(base, later, 'me', now).map((x) => x.node.id), ['tc', 'x']);
  assert.equal(heldAsks(base, later, 'me', now).length, 0);
  // Done after the hold: in neither list.
  ns = hold(ns, 'tc', { cleared_at: '2026-12-03T11:45:00Z' });
  assert.deepEqual(nv(ns, later, 'me', now).map((x) => x.node.id), ['x']);
  assert.equal(heldAsks(ns, later, 'me', now).length, 0);
});

test('a YOU line that asks nothing is not an ask; a computer session and its linkless chat answer as one', async () => {
  const { needsYou: nv } = await import('./brainModel.js');
  const now = Date.parse('2026-12-03T21:30:00Z');
  const ns = [
    { id: 'r', kind: 'repo', key: 'repo:a/b', title: 'a/b' },
    { id: 'desk', kind: 'session', parent_id: 'r', owner_id: 'me', title: 'Desktop session', status: 'working', last_seen_at: '2026-12-03T21:21:00Z', attrs: { source: 'claude-code' } },
    { id: 'chat', kind: 'chat', parent_id: 'r', owner_id: 'me', title: 'Crawl investigation', status: 'waiting', last_seen_at: '2026-12-03T21:10:15Z', attrs: { source: 'claude.ai' } },
    { id: 'other', kind: 'chat', parent_id: 'r', owner_id: 'me', title: 'Garden', status: 'waiting', last_seen_at: '2026-12-03T18:00:00Z' },
  ];
  const ev = [
    { id: 1, node_id: 'chat', at: '2026-12-03T21:10:15Z', type: 'reply', next_owner: 'you', next_line: 'Should the refresh leave blocked crawlers stopped?' },
    { id: 2, node_id: 'desk', at: '2026-12-03T21:10:25Z', type: 'reply', next_owner: 'you', next_line: 'Answer the question.' },
    { id: 3, node_id: 'other', at: '2026-12-03T18:00:00Z', type: 'reply', next_owner: 'you', next_line: 'Pick the beds' },
  ];
  const open = nv(ns, ev, 'me', now).map((x) => x.node.id);
  assert.equal(open.length, 2, 'one ask for the desk and its chat');
  assert.ok(open.includes('other'));
  // The person answers in the session: the chat's ask goes too, the unrelated one stays.
  const answered = [...ev, { id: 4, node_id: 'desk', at: '2026-12-03T21:14:37Z', type: 'prompt', next_owner: 'claude' }];
  assert.deepEqual(nv(ns, answered, 'me', now).map((x) => x.node.id), ['other']);
  // Then the session says there is nothing for the person: still nothing.
  const nothing = [...answered, { id: 5, node_id: 'desk', at: '2026-12-03T21:17:07Z', type: 'reply', next_owner: 'you', next_line: 'Nothing right now.' }];
  assert.deepEqual(nv(ns, nothing, 'me', now).map((x) => x.node.id), ['other']);
  for (const l of ['None', 'nothing', 'Nothing for you.', 'N/A']) {
    assert.deepEqual(nv(ns, [...answered, { id: 6, node_id: 'desk', at: '2026-12-03T21:20:00Z', type: 'reply', next_owner: 'you', next_line: l }], 'me', now).map((x) => x.node.id), ['other'], l);
  }
  assert.equal(nv(ns, [...answered, { id: 7, node_id: 'desk', at: '2026-12-03T21:20:00Z', type: 'reply', next_owner: 'you', next_line: 'Nothing works until you restart the Pi' }], 'me', now).length, 2, 'a real ask that starts with "Nothing" still counts');
});

test('a "Desktop session" takes the name of the thread it works for, or what it did', async () => {
  const { readableTitles } = await import('./brainModel.js');
  const url = 'https://claude.ai/code/project/chan_A?thread=cmsg_B';
  const ns = [
    { id: 't', kind: 'session', parent_id: 'r', title: 'Fix crawler errors', attrs: { url, source: 'claude-code' } },
    { id: 'd', kind: 'session', title: 'Desktop session', attrs: { url, source: 'claude-code' } },
    { id: 'e', kind: 'session', title: 'Desktop session', attrs: { source: 'claude-code' } },
    { id: 'g', kind: 'session', parent_id: 'r', title: 'galaxyfarm session', attrs: { source: 'claude-code' } },
  ];
  const out = readableTitles(ns, [{ node_id: 'e', at: '1', summary: 'All five crawlers are running. More soon.' }]);
  assert.equal(out[1].title, 'Fix crawler errors');
  assert.equal(out[2].title, 'All five crawlers are running.');
  assert.equal(out[3].title, 'galaxyfarm session', "a repo's session keeps its name");
});

test('a project left with no work is not a planet', async () => {
  const { system } = await import('./brainModel.js');
  const ns = [
    { id: 'p', key: 'project:claude chats', kind: 'project', title: 'Claude chats' },
    { id: 'r', key: 'repo:a/b', kind: 'repo', title: 'a/b' },
    { id: 's', kind: 'session', parent_id: 'r', title: 'x', last_seen_at: '1' },
  ];
  assert.deepEqual(system(ns).map((p) => p.node.key), ['repo:a/b']);
});

test('foldWaiting adds what changed and drops what no longer counts', async () => {
  const { foldWaiting } = await import('./brainModel.js');
  const now = Date.parse('2026-12-04T12:00:00Z');
  const day = (d) => new Date(now - d * 86_400_000).toISOString();
  const first = foldWaiting(null, {
    nodes: [{ id: 'a', status: 'working', attrs: {} }],
    events: [
      { id: 1, node_id: 'a', at: day(1), type: 'reply', next_owner: 'you' },
      { id: 2, node_id: 'a', at: day(10), type: 'prompt', next_owner: null },
      { id: 3, node_id: 'a', at: day(10), type: 'reply', next_owner: 'you' },
      { id: 4, node_id: 'a', at: day(70), type: 'reply', next_owner: 'you' },
    ],
  }, now);
  assert.deepEqual([...first.events.keys()], [1, 3], 'old non-asks and anything over 60 days go');
  const next = foldWaiting(first, {
    nodes: [{ id: 'a', status: 'done', attrs: { cleared_at: day(0) } }, { id: 'b', status: 'idle', attrs: {} }],
    events: [{ id: 5, node_id: 'a', at: day(0), type: 'answered', next_owner: 'claude' }],
  }, now);
  assert.equal(next.nodes.get('a').status, 'done');
  assert.ok(next.nodes.get('a').attrs.cleared_at, 'the newest copy of a row wins');
  assert.equal(next.nodes.size, 2);
  assert.deepEqual([...next.events.keys()].sort(), [1, 3, 5]);
  assert.equal(first.nodes.get('a').status, 'working', 'the earlier look is not changed');
});

test('a finished chat whose closing line says CLAUDE is done, not Claude working', async () => {
  const { whoseMove: wm } = await import('./brainModel.js');
  const ns = [{ id: 'a', kind: 'chat', status: 'done' }, { id: 'b', kind: 'chat', status: 'working' }, { id: 'c', kind: 'chat', status: 'done' }];
  const ev = [
    { id: 1, node_id: 'a', type: 'done', next_owner: 'claude', at: '2026-12-05T22:00:00Z' },
    { id: 2, node_id: 'b', type: 'reply', next_owner: 'claude', at: '2026-12-05T22:00:00Z' },
    { id: 3, node_id: 'c', type: 'done', next_owner: 'you', at: '2026-12-05T22:00:00Z' },
  ];
  const m = wm(ns, ev);
  assert.equal(m.get('a').owner, 'nothing');
  assert.equal(m.get('b').owner, 'claude');
  assert.equal(m.get('c').owner, 'you');
});
