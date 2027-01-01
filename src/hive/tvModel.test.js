import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mod from './tvModel.js';
import { askKeys, chimeFor, claudeLimit, compactCount, crawlLine, crawls, drift, feed, fireFor, isNight, laneFor, lanes, planetFor, planets, pulse, stats, tally, ticker, tvClock } from './tvModel.js';

const NOW = Date.parse('2026-12-03T16:00:00Z');
const at = (min) => new Date(NOW - min * 60_000).toISOString();

const nodes = [
  { id: 'r1', key: 'repo:elliotmai/ticket-booth', kind: 'repo', title: 'elliotmai/ticket-booth', status: 'working', last_seen_at: at(1) },
  { id: 'r2', key: 'repo:elliotmai/GalaxyFarm', kind: 'repo', title: 'elliotmai/GalaxyFarm', status: 'idle', last_seen_at: at(20) },
  { id: 'r3', key: 'repo:elliotmai/old', kind: 'repo', title: 'elliotmai/old', status: 'idle', last_seen_at: at(60 * 24 * 30) },
  { id: 's1', key: 'session:1', kind: 'session', title: 'Move Ticket Booth', parent_id: 'r1', status: 'working', last_seen_at: at(1) },
  { id: 's2', key: 'session:2', kind: 'thread', title: 'Edit owner herds', parent_id: 'r2', status: 'waiting', last_seen_at: at(20) },
  { id: 's3', key: 'session:3', kind: 'session', title: 'Old work', parent_id: 'r3', status: 'done', last_seen_at: at(60 * 24 * 30) },
  { id: 's4', key: 'session:4', kind: 'session', title: 'Done today', parent_id: 'r2', status: 'done', last_seen_at: at(90) },
  { id: 'a1', key: 'subagent:1', kind: 'subagent', title: 'Explore', parent_id: 's1', status: 'working', last_seen_at: at(2) },
];
const events = [
  { id: 1, node_id: 's1', at: at(50), type: 'reply', next_owner: 'claude', next_line: 'Merge both PRs', summary: 'Opened PRs' },
  { id: 2, node_id: 's1', at: at(5), type: 'prompt', summary: 'my secret prompt' },
  { id: 3, node_id: 's2', at: at(20), type: 'reply', next_owner: 'you', next_line: 'Pick a design', summary: 'Posted mockups' },
  { id: 4, node_id: 's4', at: at(90), type: 'done', next_owner: 'nothing', summary: 'Finished' },
  { id: 5, node_id: 'a1', at: at(2), type: 'subagent_stop', summary: 'Explored' },
  { id: 6, node_id: 's1', at: at(3), type: 'reply', summary: 'private thing', private: true },
];

test('lanes: waiting on you first, recent only, with planet and pulse', () => {
  const l = lanes(nodes, events, NOW);
  assert.deepEqual(l.map((x) => x.id), ['s2', 's1', 's4']);
  assert.equal(l[0].status, 'Needs you');
  assert.equal(l[0].step, 'Pick a design');
  assert.equal(l[0].planet, 'GalaxyFarm');
  assert.equal(l[1].planet, 'Ticket Booth');
  assert.equal(l[1].pulse.length, 12);
  assert.equal(l[1].pulse.reduce((a, b) => a + b, 0), 3); // events 1, 2 and 6 in the last hour
});

test('tally: outstanding for you and Claude, done today', () => {
  assert.deepEqual(tally(nodes, events, NOW), { you: 1, claude: 1, nothing: 1, held: 0 });
  const old = [{ id: 'x', kind: 'session', status: 'working', last_seen_at: at(60 * 30) }, { id: 'y', kind: 'session', status: 'done', last_seen_at: at(60 * 30) }];
  assert.deepEqual(tally(old, [], NOW), { you: 0, claude: 1, nothing: 0, held: 0 });
});

test('tally: Wren Workshop chats are not anyone\'s plate', () => {
  const ws = [{ id: 'w', key: 'app:workshop', kind: 'app', status: 'working', last_seen_at: at(1) },
    ...Array.from({ length: 50 }, (_, i) => ({ id: `c${i}`, key: `chat:${i}`, kind: 'chat', parent_id: 'w', status: 'idle', title: 'Updated claude.spend', last_seen_at: at(i + 1) }))];
  assert.deepEqual(tally(ws, [], NOW), { you: 0, claude: 0, nothing: 0, held: 0 });
});

test('feed never shows prompts in words or private events', () => {
  const f = feed(nodes, events);
  assert.ok(!f.some((x) => x.text.includes('secret')));
  assert.ok(!f.some((x) => x.text.includes('private thing')));
  assert.equal(f[0].text, 'Explored');
  assert.equal(f[1].text, 'New message');
  assert.equal(f[1].who, 'Ticket Booth');
  assert.ok(f.some((x) => x.text === 'Posted mockups · YOU: Pick a design'));
});

test('feed says what happened, skips empty lines and twin reports', () => {
  const ev = [
    { id: 10, node_id: 's1', at: at(9), type: 'start' },
    { id: 11, node_id: 's1', at: at(8), type: 'reply' },
    { id: 12, node_id: 's1', at: at(7), type: 'reply', summary: 'PR #80 is merged, so the orbits have more room.', headline: 'Merged orbit spacing fix' },
    { id: 13, node_id: 's1', at: at(6), type: 'reply', summary: 'PR #80 is merged, so the orbits have more room.', headline: 'Merged orbit spacing fix' },
    { id: 14, node_id: 's1', at: at(5), type: 'end' },
  ];
  const f = feed(nodes, ev);
  assert.deepEqual(f.map((x) => x.text), ['Merged orbit spacing fix', 'Started Move Ticket Booth']);
});

test('planets: every project, the quiet ones dimmed, moons from the last day', () => {
  const p = planets(nodes, events, NOW);
  const live = p.filter((x) => !x.dim);
  assert.deepEqual(live.map((x) => x.name).sort(), ['GalaxyFarm', 'Ticket Booth']);
  assert.equal(p.find((x) => x.name === 'GalaxyFarm').moons.length, 2);
  assert.equal(p.find((x) => x.name === 'Ticket Booth').key, 'repo:elliotmai/ticket-booth');
  assert.ok(p.every((x) => typeof x.dim === 'boolean'));
});

test('planetFor and laneFor follow parents', () => {
  assert.equal(planetFor({ node_id: 'a1' }, nodes), 'r1');
  assert.equal(laneFor({ node_id: 'a1' }, nodes), 's1');
  assert.equal(laneFor({ node_id: 's2' }, nodes), 's2');
});

test('pulse buckets the last hour', () => {
  const p = pulse([{ node_id: 'x', at: at(1) }, { node_id: 'x', at: at(59) }, { node_id: 'x', at: at(61) }], 'x', NOW);
  assert.equal(p[11], 1); assert.equal(p[0], 1); assert.equal(p.reduce((a, b) => a + b, 0), 2);
});

test('ticker: weather first, then chores and the newest workshop idea (no waits, breeding or tickets)', () => {
  const t = ticker({
    weather: { days: [{ date: '2026-12-03', lo: 30, hi: 50, rain: 10 }, { date: '2026-12-04', lo: 40, rain: 80 }] },
    choresLeft: 2, idea: 'Dim the TV at night', thinking: 'How small a robot can be',
    waiting: ['Pick a design'], breedDays: 8, tickets: { open: 3, items: [{ title: 'Sticky bars' }] },
  });
  assert.deepEqual(t.map((x) => x.text), [
    'Freeze tonight, low 30°', '80% chance of rain Friday', '2 farm chores left today', 'Latest idea: Dim the TV at night',
    'Thinking about: How small a robot can be',
  ]);
  assert.equal(t[0].tone, 'alert');
  assert.match(ticker({ now: new Date(NOW) })[0].text, /^All quiet/);
});

test('clock, night and drift', () => {
  assert.equal(tvClock(new Date(2026, 11, 3, 22, 5)), '10:05');
  assert.equal(tvClock(new Date(2026, 11, 3, 0, 5)), '12:05');
  assert.equal(isNight(new Date(2026, 11, 3, 23)), true);
  assert.equal(isNight(new Date(2026, 11, 3, 12)), false);
  const d = drift(new Date(2026, 11, 3, 12, 15));
  assert.ok(Math.abs(d.x) <= 6 && Math.abs(d.y) <= 4);
});

test('planetStyle: fixed per project, listed or worked out from the name', () => {
  const { planetStyle, PLANET_STYLES } = mod;
  assert.deepEqual(planetStyle('repo:elliotmai/Fridge-Board'), { look: 'gas', rings: true, ...PLANET_STYLES['fridge-board'] });
  assert.deepEqual(planetStyle('repo:elliotmai/GalaxyFarm'), { look: 'terra', rings: false, ...PLANET_STYLES.galaxyfarm });
  const a = planetStyle('repo:someone/new-thing');
  assert.deepEqual(planetStyle('repo:someone/new-thing'), a);
  assert.ok(a.glyph && a.look && a.size >= 0.8 && a.color.startsWith('#'));
  const p = planets(nodes, events, NOW);
  assert.equal(p[0].style.glyph, 'ticket'); // ticket-booth
  assert.equal(p[0].style.look, 'violet');
});

test('stats count today only', () => {
  const now = new Date(2026, 11, 3, 15).getTime();
  const t = (h) => new Date(2026, 11, 3, h).toISOString();
  const ns = [{ id: 's1', kind: 'session' }, { id: 's2', kind: 'thread' }, { id: 'a1', kind: 'subagent' }];
  const ev = [
    { node_id: 's1', at: t(9), type: 'prompt' }, { node_id: 's1', at: t(9), type: 'reply' },
    { node_id: 's2', at: t(10), type: 'reply' }, { node_id: 'a1', at: t(11), type: 'subagent_stop' },
    { node_id: 's2', at: new Date(2026, 11, 2, 23).toISOString(), type: 'prompt' },
  ];
  const kn = [{ created_at: t(8) }, { created_at: new Date(2026, 11, 1).toISOString() }];
  assert.deepEqual(stats(ns, ev, kn, now), { sessions: 2, prompts: 1, replies: 2, facts: 1 });
});

test('a thread and its chat count once, in lanes and the tally', () => {
  const url = 'https://claude.ai/code/project/x?thread=1';
  const ns = [
    { id: 'r', key: 'repo:elliotmai/a', kind: 'repo', title: 'a', last_seen_at: at(1) },
    { id: 't', kind: 'session', title: 'Fix it', parent_id: 'r', status: 'working', last_seen_at: at(1), attrs: { url } },
    { id: 'c', kind: 'chat', title: 'Fix it', parent_id: 'r', status: 'working', last_seen_at: at(2), attrs: { url } },
  ];
  const ev = [{ id: 1, node_id: 'c', at: at(3), type: 'reply', next_owner: 'you', next_line: 'Look' }];
  assert.equal(lanes(ns, ev, NOW).length, 1);
  assert.deepEqual(tally(ns, ev, NOW), { you: 1, claude: 0, nothing: 0, held: 0 });
});

test('fireFor: moon to planet to sun, subagents pulse, aimed events cross', () => {
  const shown = planets(nodes, events, NOW);
  assert.deepEqual(fireFor({ node_id: 's1', type: 'reply' }, nodes, shown), [{ from: 's1', to: 'r1', kind: 'report' }, { from: 'r1', to: 'sun', kind: 'report' }]);
  assert.deepEqual(fireFor({ node_id: 'a1', type: 'subagent_stop' }, nodes, shown).map((h) => `${h.from}>${h.to}:${h.kind}`), ['s1>s1:agent', 's1>r1:report', 'r1>sun:report']);
  assert.deepEqual(fireFor({ node_id: 's1', type: 'reply', to_node_id: 'r2' }, nodes, shown), [{ from: 's1', to: 'r2', kind: 'link' }]);
  assert.deepEqual(fireFor({ node_id: 'r2', type: 'learned' }, nodes, shown), [{ from: 'r2', to: 'sun', kind: 'brain' }]);
  assert.deepEqual(fireFor({ node_id: 'nope' }, nodes, shown), []);
});

test('lanes show old work that still needs you, like the tally', () => {
  const ns = [
    { id: 'r', key: 'repo:elliotmai/a', kind: 'repo', title: 'a', last_seen_at: at(1) },
    { id: 'o', kind: 'session', title: 'Old ask', parent_id: 'r', status: 'idle', last_seen_at: at(60 * 20) },
  ];
  const ev = [{ id: 1, node_id: 'o', at: at(60 * 20), type: 'reply', next_owner: 'you', next_line: 'Pick one' }];
  assert.deepEqual(lanes(ns, ev, NOW).map((l) => l.id), ['o']);
  assert.equal(tally(ns, ev, NOW).you, 1);
});

test('a chat with no project rides with the thread session it shares a link with', () => {
  const url = 'https://claude.ai/code/project/chan_A?thread=cmsg_B';
  const ns = [
    { id: 'r', key: 'repo:a/cattle', kind: 'repo', title: 'a/cattle', last_seen_at: at(1) },
    { id: 's', kind: 'session', parent_id: 'r', title: 'Fix crawlers', status: 'working', last_seen_at: at(1), attrs: { url } },
    { id: 'c', kind: 'chat', title: 'Fix crawlers', status: 'working', last_seen_at: at(1), attrs: { url } },
  ];
  const ps = planets(ns, [], NOW, { moons: 8 });
  assert.deepEqual(ps.map((p) => p.key), ['repo:a/cattle']);
  assert.equal(ps[0].moons.length, 2);
});

test('a stopped session whose move was Claude\'s reads as done, not as Claude working', () => {
  const now = Date.parse('2026-12-03T18:00:00Z');
  const ns = [
    { id: 'r', kind: 'repo', key: 'repo:a/b', title: 'a/b' },
    { id: 'a', kind: 'session', parent_id: 'r', owner_id: 'me', title: 'Still going', status: 'working', last_seen_at: '2026-12-03T17:50:00Z' },
    { id: 'b', kind: 'session', parent_id: 'r', owner_id: 'me', title: 'Container stopped', status: 'done', last_seen_at: '2026-12-03T17:40:00Z' },
    { id: 'c', kind: 'session', parent_id: 'r', owner_id: 'me', title: 'Ended', status: 'working', last_seen_at: '2026-12-03T17:30:00Z' },
  ];
  const ev = [
    { id: 1, node_id: 'a', at: '2026-12-03T17:50:00Z', type: 'reply', next_owner: 'claude', next_line: 'Fixing tests' },
    { id: 2, node_id: 'b', at: '2026-12-03T17:40:00Z', type: 'reply', next_owner: 'claude', next_line: 'Merge once CI passes' },
    { id: 3, node_id: 'c', at: '2026-12-03T17:20:00Z', type: 'reply', next_owner: 'claude', next_line: 'Next step' },
    { id: 4, node_id: 'c', at: '2026-12-03T17:30:00Z', type: 'end' },
  ];
  const by = Object.fromEntries(lanes(ns, ev, now).map((l) => [l.id, l]));
  assert.equal(by.a.owner, 'claude');
  assert.equal(by.b.owner, 'nothing');
  assert.equal(by.b.status, 'Done');
  assert.equal(by.c.owner, 'nothing');
  assert.equal(tally(ns, ev, now).claude, 1);
});

test('lanes: needs you, then Claude working, then done, newest first in each', () => {
  const ns = [
    { id: 'r', key: 'repo:elliotmai/x', kind: 'repo', title: 'elliotmai/x', status: 'working', last_seen_at: at(1) },
    { id: 'y1', key: 'session:y1', kind: 'session', title: 'Old ask', parent_id: 'r', status: 'waiting', last_seen_at: at(1) },
    { id: 'y2', key: 'session:y2', kind: 'session', title: 'New ask', parent_id: 'r', status: 'waiting', last_seen_at: at(30) },
    { id: 'c1', key: 'session:c1', kind: 'session', title: 'Older work', parent_id: 'r', status: 'working', last_seen_at: at(40) },
    { id: 'c2', key: 'session:c2', kind: 'session', title: 'Newer work', parent_id: 'r', status: 'working', last_seen_at: at(40) },
    { id: 'd1', key: 'session:d1', kind: 'session', title: 'Done early', parent_id: 'r', status: 'done', last_seen_at: at(100) },
    { id: 'd2', key: 'session:d2', kind: 'session', title: 'Done late', parent_id: 'r', status: 'done', last_seen_at: at(10) },
  ];
  const ev = [
    { id: 1, node_id: 'y1', at: at(60), type: 'reply', next_owner: 'you', next_line: 'Pick one' },
    { id: 2, node_id: 'y2', at: at(30), type: 'reply', next_owner: 'you', next_line: 'Say yes' },
    { id: 3, node_id: 'c1', at: at(40), type: 'reply', next_owner: 'claude', next_line: 'Working' },
    { id: 4, node_id: 'c2', at: at(40), type: 'reply', next_owner: 'claude', next_line: 'Working' },
    { id: 5, node_id: 'c2', at: at(2), type: 'tool' },
    { id: 6, node_id: 'd1', at: at(100), type: 'done', next_owner: 'nothing' },
    { id: 7, node_id: 'd2', at: at(10), type: 'done', next_owner: 'nothing' },
  ];
  const l = lanes(ns, ev, NOW, { max: 10 });
  assert.deepEqual(l.map((x) => x.id), ['y2', 'y1', 'c2', 'c1', 'd2', 'd1']);
});

test('chime: only for a new ask, never first look, at night or twice in 20s', () => {
  const T0 = 1_000_000;
  assert.equal(chimeFor(null, ['a|1'], { now: T0 }), null); // first look
  assert.equal(chimeFor(['a|1'], ['a|1'], { now: T0 }), null); // refresh
  assert.equal(chimeFor(['a|1', 'b|1'], ['a|1'], { now: T0 }), null); // Done
  assert.equal(chimeFor(['a|1'], ['a|1', 'b|1'], { now: T0 }), T0); // new work asks
  assert.equal(chimeFor(['a|1'], ['a|2'], { now: T0 }), T0); // same work asks again
  assert.equal(chimeFor(['a|1'], ['a|1', 'b|1'], { now: T0, night: true }), null);
  assert.equal(chimeFor(['a|1'], ['a|1', 'b|1'], { now: T0, last: T0 - 5000 }), null);
  assert.deepEqual(askKeys(nodes, events, NOW).length, 1);
});

test('feed names the project, never the session title: twins, subagents, none', () => {
  const ns = [
    { id: 'r', key: 'repo:elliotmai/GalaxyFarm', kind: 'repo', title: 'elliotmai/GalaxyFarm', last_seen_at: at(1) },
    { id: 'hook', key: 'session:h', kind: 'session', title: 'Search the whole catalog', status: 'working', last_seen_at: at(1), attrs: { url: 'https://claude.ai/code/project/x?thread=1' } },
    { id: 'chat', key: 'chat:c', kind: 'chat', title: 'Search the catalog', parent_id: 'r', status: 'working', last_seen_at: at(1), attrs: { url: 'https://claude.ai/code/project/x?thread=1' } },
    { id: 'sub', key: 'subagent:s', kind: 'subagent', title: 'Explore the crawler', parent_id: 'hook', status: 'working', last_seen_at: at(1) },
    { id: 'lone', key: 'session:l', kind: 'session', title: 'Build the FlightWall for Christmas', status: 'working', last_seen_at: at(1) },
  ];
  const ev = [
    { id: 1, node_id: 'hook', at: at(4), type: 'reply', summary: 'Linked 18 bulls.' },
    { id: 2, node_id: 'sub', at: at(3), type: 'subagent_stop', summary: 'Found the bug.' },
    { id: 3, node_id: 'lone', at: at(2), type: 'reply', summary: 'Wired the LEDs.' },
  ];
  assert.deepEqual(feed(ns, ev).map((x) => `${x.who}: ${x.text}`), ['Claude: Wired the LEDs', 'GalaxyFarm: Found the bug', 'GalaxyFarm: Linked 18 bulls']);
});

test('crawls: shown only while one runs; stalled after 10 minutes; not in lanes', () => {
  const c = (code, state, mins, extra = {}) => ({ id: code, key: `crawl:${code}`, kind: 'session', title: `Crawl ${code}`, status: 'working', last_seen_at: at(mins),
    attrs: { source: 'cattle-graph', breed: code, code, state, done: 50, total: 200, per_min: 12, updated_at: at(mins), ...extra } });
  assert.deepEqual(crawls([c('A', 'finished', 1), c('B', 'blocked', 1)], NOW), []);
  const list = crawls([c('A', 'running', 1), c('B', 'blocked', 2, { blocked_reason: 'Login needed' }), c('C', 'running', 30), c('D', 'finished', 1)], NOW);
  assert.deepEqual(list.map((x) => [x.breed, x.state]), [['A', 'running'], ['B', 'blocked'], ['C', 'stale']]);
  assert.equal(list[0].pct, 25);
  assert.equal(list[1].blocked, 'Login needed');
  assert.ok(!lanes([...nodes, c('A', 'running', 1)], events, NOW).some((l) => l.id === 'A'));
});

test('claudeLimit: until it lifts, an hour without a time, gone once Claude replies', () => {
  const lim = (mins, resets) => ({ id: 'L', node_id: 's1', at: at(mins), type: 'limit', payload: resets ? { resets_at: resets } : {} });
  const later = new Date(NOW + 2 * 3_600_000).toISOString();
  assert.deepEqual(claudeLimit([lim(5, later)], NOW), { resetsAt: later });
  assert.equal(claudeLimit([lim(5, new Date(NOW - 1000).toISOString())], NOW), null);
  assert.deepEqual(claudeLimit([lim(5)], NOW), { resetsAt: null });
  assert.equal(claudeLimit([lim(90)], NOW), null);
  assert.equal(claudeLimit([lim(5, later), { id: 'R', node_id: 's1', at: at(1), type: 'reply' }], NOW), null);
  assert.equal(claudeLimit(events, NOW), null);
});

test('crawlLine: read / total and rate, or why it is stopped', () => {
  assert.equal(crawlLine({ state: 'running', done: 1234, total: 56789, perMin: 41.6, pct: 2 }), '1,234 / 56,789 · 42/min');
  assert.equal(crawlLine({ state: 'running', done: 12, total: null, perMin: null, pct: null }), '12');
  assert.equal(crawlLine({ state: 'running', done: null, total: null, perMin: null, pct: 5 }), '5%');
  assert.equal(crawlLine({ state: 'blocked', blocked: 'Login needed' }), 'Blocked: Login needed');
  assert.equal(crawlLine({ state: 'stale' }), 'Stalled');
});

test('compactCount: short numbers, K then M', () => {
  assert.deepEqual([0, 7, 999, 1000, 1234, 12345, 999949, 999950, 1234567, 12_345_678].map(compactCount),
    ['0', '7', '999', '1.0K', '1.2K', '12.3K', '999.9K', '1.0M', '1.2M', '12.3M']);
  assert.equal(compactCount(null), '0');
});
