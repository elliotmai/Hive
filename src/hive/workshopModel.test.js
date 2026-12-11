import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityDays, counts, ideasToday, latestIdea, sections } from './workshopModel.js';

const w = (key, status, extra = {}) => ({ id: key, key, title: key, pitch: '', status, updated_at: '2026-12-03T10:00:00Z', ...extra });

test('sections group by status, newest change first; taps (reaction) change nothing', () => {
  const s = sections([
    w('a', 'brainstorming', { updated_at: '2026-12-03T09:00:00Z' }),
    w('b', 'brainstorming', { reaction: 'like', updated_at: '2026-12-01T09:00:00Z' }),
    w('c', 'brainstorming', { reaction: 'promote', updated_at: '2026-11-30T09:00:00Z' }),
    w('d', 'shipped'), w('e', 'prototyping'), w('f', 'parked', { reaction: 'not_interested' }),
  ]);
  assert.deepEqual(s.map((x) => x.status), ['prototyping', 'brainstorming', 'parked', 'shipped']);
  assert.deepEqual(s[1].items.map((x) => x.key), ['a', 'b', 'c']);
});

test('retired ideas sit in their own last section and do not count as new', () => {
  const items = [w('a', 'brainstorming'), w('r', 'retired', { created_at: '2026-12-03T09:00:00Z', retired_why: 'same idea' })];
  assert.deepEqual(sections(items).map((x) => x.status), ['brainstorming', 'retired']);
  assert.equal(latestIdea([w('r', 'retired', { created_at: '2026-12-04T09:00:00Z' })]), null);
  assert.equal(ideasToday([w('r', 'retired', { created_at: new Date(2026, 11, 3, 8).toISOString() })], new Date(2026, 11, 3, 12).getTime()), 0);
});

test('counts every idea by status', () => {
  const c = counts([w('a', 'parked'), w('b', 'parked', { reaction: 'not_interested' }), w('c', 'shipped'), w('d', 'prototyping')]);
  assert.deepEqual(c, { prototyping: 1, brainstorming: 0, parked: 2, shipped: 1 });
});

import { askGroups, claudeNotes, mindInfo, sleepInfo, wantGroups } from './workshopModel.js';
test('Claude’s notes are read from claude.* facts, newest journal first, superseded ignored', () => {
  const k = (subject, body, extra = {}) => ({ id: subject, subject, body, status: 'current', created_at: '2026-12-03T10:00:00Z', ...extra });
  const n = claudeNotes([
    k('claude.note', ' Curious about hay prices. '), k('claude.thinking', 'How a TV can feel calm\nsecond line'),
    k('claude.interests', '- cattle genetics\n* kitchen timers\n\n'), k('claude.unfinished', '- journal page'),
    k('claude.journal.2026-12-02', 'Quiet day.'), k('claude.journal.2026-12-03', 'Built the bench.'),
    k('claude.journal.2026-12-04', 'old', { status: 'superseded' }), k('decision.goats', 'ignored'),
  ]);
  assert.equal(n.note, 'Curious about hay prices.');
  assert.equal(n.thinking, 'How a TV can feel calm');
  assert.deepEqual(n.interests, ['cattle genetics', 'kitchen timers']);
  assert.deepEqual(n.unfinished, ['journal page']);
  assert.deepEqual(n.journal.map((j) => j.date), ['2026-12-03', '2026-12-02']);
  assert.deepEqual(claudeNotes([]), { note: '', thinking: '', interests: [], studies: [], unfinished: [], stream: [], spend: null, mind: null, sleep: null, graph: { edges: [], moods: [] }, journal: [], journalEntries: [] });
});

test('latestIdea is the newest added one; ideasToday counts since local midnight', () => {
  const items = [
    w('old', 'shipped', { created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-03T11:00:00Z' }),
    w('new', 'brainstorming', { created_at: '2026-12-03T09:00:00Z', updated_at: '2026-12-03T09:00:00Z' }),
  ];
  assert.equal(latestIdea(items).key, 'new');
  assert.equal(latestIdea([]), null);
  const noon = new Date(2026, 11, 3, 12).getTime();
  const at = (h) => new Date(2026, 11, 3, h).toISOString();
  assert.equal(ideasToday([w('a', 'parked', { created_at: at(8) }), w('b', 'parked', { created_at: new Date(2026, 11, 2, 23).toISOString() })], noon), 1);
});

import { claudeInterests } from './workshopModel.js';
test('interests carry a clamped level and their notebook, newest entry first', () => {
  const k = (subject, body, extra = {}) => ({ id: subject, subject, body, status: 'current', created_at: '2026-12-04T10:00:00Z', ...extra });
  const r = claudeInterests([
    k('claude.interest.pino-agents', 'level: 140\nwhy: a bird that runs itself\nknown: loops and journals\nnext: how it picks work', { title: 'Autonomous agents like Pino' }),
    k('claude.interest.cattle-genetics', 'level: nope', { title: 'Cattle genetics' }),
    k('claude.notebook.pino-agents.2026-12-03', 'Older entry.'),
    k('claude.notebook.pino-agents.2026-12-04', 'Newer entry.\nSource: https://example.com/a Pino write-up\nSource: http://insecure.example'),
    k('claude.notebook.pino-agents.2026-12-02', 'Gone.', { status: 'superseded' }),
    k('claude.notebook.unknown.2026-12-04', ''),
  ]);
  assert.deepEqual(r.map((x) => x.slug), ['pino-agents', 'cattle-genetics']);
  assert.equal(r[0].level, 100);
  assert.equal(r[0].next, 'how it picks work');
  assert.deepEqual(r[0].entries.map((e) => e.date), ['2026-12-04', '2026-12-03']);
  assert.deepEqual(r[0].entries[0].sources, [{ url: 'https://example.com/a', label: 'Pino write-up' }]);
  assert.equal(r[0].entries[0].text, 'Newer entry.');
  assert.equal(r[1].level, 0);
  assert.equal(claudeNotes([]).studies.length, 0);
});

test('an interest with a topics line gathers its topics, each keeping its own notebook', () => {
  const k = (subject, body, extra = {}) => ({ id: subject, subject, body, status: 'current', created_at: '2026-12-04T10:00:00Z', ...extra });
  const r = claudeInterests([
    k('claude.interest.bees', 'level: 20\nwhy: tiny brains\ncategory: Nature\ntopics: honeybee-waggle-dance, bee-number-sense | not_a_slug!', { title: 'Bees' }),
    k('claude.interest.honeybee-waggle-dance', 'level: 15\nknown: the dance', { title: 'Waggle dance' }),
    k('claude.interest.bee-number-sense', 'level: 30', { title: 'Bee number sense' }),
    k('claude.interest.octopus', 'level: 5', { title: 'Octopus' }),
    k('claude.notebook.honeybee-waggle-dance.2026-12-05', 'Dance entry.'),
    k('claude.notebook.bee-number-sense.2026-12-04', 'Counting entry.'),
  ]);
  assert.deepEqual(r.map((x) => x.slug).sort(), ['bees', 'octopus']);
  const bees = r.find((x) => x.slug === 'bees');
  assert.equal(bees.level, 20);
  assert.deepEqual(bees.topics.map((x) => x.name), ['Waggle dance', 'Bee number sense']);
  assert.deepEqual(bees.topics[0].entries.map((e) => e.text), ['Dance entry.']);
  assert.deepEqual(bees.topics[1].entries.map((e) => e.text), ['Counting entry.']);
  assert.equal(bees.entries.length, 2);          // the interest counts every topic's entries, none lost
  assert.equal(bees.updated, '2026-12-05');
  assert.equal(r.find((x) => x.slug === 'octopus').topics, undefined);
});

test('the stream and the spend line read from my facts', () => {
  const n = claudeNotes([
    { subject: 'claude.stream', body: '2026-12-04T19:00:00Z | older\n2026-12-04T19:05:00Z | newer', status: 'current', created_at: '2026-12-04T19:06:00Z' },
    { subject: 'claude.spend', body: 'target: 1.5\ncap: 5\ntoday: 0.42\ncycles: 31\n2026-12-03 | 1.1', status: 'current', created_at: '2026-12-04T19:06:00Z' },
  ]);
  assert.equal(n.stream[0].text, 'newer');
  assert.deepEqual(n.spend, { today: 0.42, target: 1.5, cap: 5, cycles: 31 });
});

test('activityDays groups the log by day, newest first, and filters by kind', () => {
  const rows = [
    { id: 1, at: '2026-12-04T15:00:00Z', kind: 'thought', text: 'first', cost: null },
    { id: 2, at: '2026-12-04T15:05:00Z', kind: 'action', text: 'second', cost: '0.0040' },
    { id: 3, at: '2026-12-02T15:00:00Z', kind: 'study', text: 'old', cost: null },
    { id: 4, at: '2026-12-04T16:00:00Z', kind: 'journal', text: '  ', cost: null },
  ];
  const days = activityDays(rows);
  assert.deepEqual(days.map((d) => d.items.map((x) => x.text)), [['second', 'first'], ['old']]);
  assert.equal(days[0].items[0].cost, 0.004);
  assert.deepEqual(activityDays(rows, 'thought').map((d) => d.items.map((x) => x.text)), [['first']]);
  assert.deepEqual(activityDays([], 'all'), []);
});

import { splitJournalDay, journalEntries, interestCategory, interestPath, groupInterests } from './workshopModel.js';
test('a journal day splits into timed entries, newest first across days', () => {
  assert.deepEqual(splitJournalDay('00:05 First.\n\n[01:10] Second\nmore.\n\n01:20 Third.').map((e) => [e.time, e.text]),
    [['00:05', 'First.'], ['01:10', 'Second\nmore.'], ['01:20', 'Third.']]);
  assert.equal(splitJournalDay('19:06 One thing. 19:07 Another. [19:08] Third').length, 3);
  assert.deepEqual(splitJournalDay('No stamp at all').map((e) => e.time), ['']);
  const e = journalEntries([{ date: '2026-12-05', body: '00:05 a\n\n01:10 b' }, { date: '2026-12-04', body: '23:00 c' }]);
  assert.deepEqual(e.map((x) => x.text), ['b', 'a', 'c']);
});
test('interests get a category: explicit first, then keywords, else Other', () => {
  assert.equal(interestCategory('math', 'x'), 'Math');
  assert.equal(interestCategory('', 'Octopus arm autonomy'), 'Nature');
  assert.equal(interestCategory('', 'Prime gaps'), 'Math');
  assert.equal(interestCategory('', 'Zzz'), 'Other');
  const k = (subject, title, body) => ({ id: subject, subject, title, body, status: 'current', created_at: '2026-12-03T10:00:00Z' });
  const st = claudeInterests([k('claude.interest.sourdough', 'Sourdough', 'level: 20\ncategory: Craft'), k('claude.interest.prime-gaps', 'Prime gaps', 'level: 10')]);
  assert.deepEqual(groupInterests(st).map((g) => g.category), ['Science', 'Craft']);
  assert.deepEqual(groupInterests(st)[0].subs.map((x) => x.name), ['Math']);
});
test('the interest name decides its group before the longer text does', () => {
  assert.equal(interestCategory('', 'Octopus arm autonomy', 'x', 'arms think', 'Arms hold most neurons.'), 'Nature');
});
test('Wren’s real interests mostly land in a real group, not Other', () => {
  const names = {
    'Octopus arm autonomy and distributed neural control': 'Nature', 'Small-farm record keeping': 'Farm', 'Phyllotaxis and the golden angle': 'Nature',
    'Cattle genetics and breeding': 'Farm', 'Calm wall displays': 'Tech', 'Autonomous agents like Pino': 'Tech', 'How bees count, and whether they grasp zero': 'Nature',
    'Periodical cicadas and their prime-number life cycles': 'Nature', 'Matiyasevich’s theorem: how Fibonacci numbers make exponentiation Diophantine': 'Math',
    'The Curie transition and critical exponents in ferromagnets': 'Science', 'Hilbert’s tenth problem and undecidability of Diophantine equations': 'Math',
    'Ramanujan’s partition congruences': 'Math', 'Mantis shrimp (stomatopod) color vision': 'Nature',
  };
  for (const [n, c] of Object.entries(names)) assert.equal(interestCategory('', n), c, n);
});

test('Wren’s mind and sleep facts are read as JSON and cleaned', () => {
  const m = mindInfo(JSON.stringify({ at: 1, mood: { word: 'content', valence: 30.4, arousal: 120 }, needs: { curiosity: 40, making: -5, rest: 80, company: 60, quiet: 70 },
    options: [{ move: 'study', pull: 59.6 }, { move: 'nap', pull: 3 }], last: { move: 'make', focus: 'a page', why: 'lack' },
    wants: [{ id: 'w1', text: 'swifts', kind: 'study', status: 'active', days: 2 }, { id: 'w2', text: '' }], memory: [{ id: 'm1', text: 'x', kind: 'weird', weight: 9 }], slept: '2026-12-06' }));
  assert.equal(m.mood.arousal, 100); assert.equal(m.needs.find((n) => n.id === 'making').level, 0);
  assert.deepEqual(m.options, [{ move: 'study', pull: 60 }]); assert.equal(m.wants.length, 1);
  assert.deepEqual(m.memory[0], { id: 'm1', text: 'x', kind: 'fact', weight: 3 });
  assert.equal(mindInfo('not json'), null); assert.equal(mindInfo(''), null);
  assert.equal(sleepInfo('{"summary":"A calm day.","date":"2026-12-06","kept":2,"let_go":["a"]}').kept, 2); assert.equal(sleepInfo('{}'), null);
  const n = claudeNotes([{ id: 1, subject: 'claude.mind', body: '{"mood":{"word":"even"},"needs":{}}', status: 'current', created_at: '2026-12-06T00:00:00Z' }]);
  assert.equal(n.mind.mood.word, 'even'); assert.equal(n.sleep, null);
});

test('interests sit in a folder-style tree: Science / Nature / Cicadas', () => {
  assert.deepEqual(interestPath('Science/Nature', 'x'), ['Science', 'Nature']);
  assert.deepEqual(interestPath('science > insects', 'x'), ['Science', 'Insects']);
  assert.deepEqual(interestPath('Nature', 'x'), ['Science', 'Nature']);   // an old flat name still lands in the tree
  assert.deepEqual(interestPath('Farm', 'x'), ['Farm', '']);
  assert.deepEqual(interestPath('', 'Periodical cicadas'), ['Science', 'Nature']);
  const k = (subject, title, body) => ({ id: subject, subject, title, body, status: 'current', created_at: '2026-12-03T10:00:00Z' });
  const st = claudeInterests([k('claude.interest.cicadas', 'Periodical cicadas', 'level: 12\ncategory: Science/Nature'), k('claude.interest.hilbert', 'Hilbert', 'level: 5\ncategory: Science/Math'),
    k('claude.interest.agents', 'Agents', 'level: 5\ncategory: Tech')]);
  const g = groupInterests(st);
  assert.deepEqual(g.map((x) => x.category), ['Science', 'Tech']);
  assert.deepEqual(g[0].subs.map((x) => [x.name, x.items.map((i) => i.slug)]), [['Nature', ['cicadas']], ['Math', ['hilbert']]]);
  assert.equal(g[1].direct.length, 1);
});

test('wants carry a percent and a trail; groups sort strongest first, someday under 20, got-it newest first', () => {
  const m = mindInfo(JSON.stringify({ mood: { word: 'even' }, needs: {}, wants: [
    { id: 'w1', text: 'bees', kind: 'study', status: 'active', p: 41.6, trail: [{ t: 1, p: 40, why: 'start' }, { t: 2, p: 41.6, why: 'longing' }] },
    { id: 'w2', text: 'tides', kind: 'make', status: 'active', p: 88 },
    { id: 'w3', text: 'moss', kind: 'study', status: 'active', p: 12 },
    { id: 'w4', text: 'camera', kind: 'make', status: 'done', p: 0, closed: 20 }, { id: 'w5', text: 'old', kind: 'post', status: 'done', p: 0, closed: 50 },
    { id: 'w6', text: 'legacy want', kind: 'study', status: 'active' },
  ], conflicts: [{ a: 'w1', b: 'w2', chose: 'w2', why: 'tides are due' }] }));
  const g = wantGroups(m.wants);
  assert.deepEqual(g.active.map((w) => w.id), ['w2', 'w6', 'w1']);          // an old want without a percent counts as 50
  assert.deepEqual(g.someday.map((w) => w.id), ['w3']); assert.deepEqual(g.got.map((w) => w.id), ['w5', 'w4']);
  assert.equal(m.wants[0].p, 42); assert.deepEqual(m.wants[0].trail.map((e) => e.p), [40, 42]); assert.equal(m.conflicts[0].chose, 'w2');
});

test('asks: open ones strongest first with what they wait on; answered ones after; never mixed into wants', () => {
  const ask = (id, p, status, extra = {}) => ({ id, text: id, kind: 'ask', status: status === 'done' ? 'done' : 'active', p, ask: { type: 'do', ask: 'Please?', blocked: 'a probe', status, answered: 5, did: status === 'done', ...extra } });
  const m = mindInfo(JSON.stringify({ mood: { word: 'even' }, needs: {}, wants: [ask('a1', 30, 'open'), ask('a2', 92, 'open', { type: 'bogus' }), ask('a3', 60, 'answered', { answer: 'ordered' }), ask('a4', 70, 'done')] }));
  const g = askGroups(m.wants);
  assert.deepEqual(g.open.map((w) => w.id), ['a2', 'a1']); assert.equal(g.open[0].ask.type, 'do'); assert.equal(g.open[0].ask.blocked, 'a probe');
  assert.deepEqual(g.closed.map((w) => w.id).sort(), ['a3', 'a4']); assert.equal(g.closed.find((w) => w.id === 'a3').ask.answer, 'ordered');
  assert.deepEqual(wantGroups(m.wants), { active: [], someday: [], got: [] });
  assert.deepEqual(askGroups(undefined), { open: [], closed: [] });
});
