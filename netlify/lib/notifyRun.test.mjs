import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdsDue, itemsFor, learnleafNote, mergeItems, morningSlot, runAll, runDue, runEvents, runFreeze, runHolds } from './notifyRun.mjs';

const ELI = '11111111-1111-4111-8111-111111111111';
const SAM = '22222222-2222-4222-8222-222222222222';
const KIM = '33333333-3333-4333-8333-333333333333';

const look = {
  name: async (u) => ({ [ELI]: 'Eli', [SAM]: 'Sam' }[u] || 'Someone'),
  household: async () => [ELI, SAM, KIM],
  trip: async () => ({ name: 'Big Bend', members: [ELI, SAM, KIM] }),
  partners: async () => [ELI, SAM],
};

test('a trip change reaches every traveler but whoever made it', async () => {
  const items = await itemsFor({ app: 'wander', kind: 'activity', actor: ELI, ref: { trip_id: 't1', entity: 'event', action: 'create', summary: 'Added the event “Hike”', actor_name: 'Eli' } }, look);
  assert.deepEqual(items.map((i) => i.to), [SAM, KIM]);
  assert.equal(items[0].title, 'Big Bend');
  assert.equal(items[0].line, 'Eli added the event “Hike”');
  assert.match(items[0].click, /\/trips\/t1$/);
  // A private event's news goes only to those who can see it, and to nobody when that is unclear.
  const secret = { app: 'wander', kind: 'activity_private', actor: ELI, ref: { trip_id: 't1', entity: 'event', action: 'create', summary: 'Added event “Cake”', actor_name: 'Eli' } };
  assert.deepEqual(await itemsFor({ ...secret, ref: { ...secret.ref, viewers: [ELI] } }, look), []);
  assert.deepEqual((await itemsFor({ ...secret, ref: { ...secret.ref, viewers: [ELI, KIM] } }, look)).map((x) => x.to), [KIM]);
  assert.deepEqual(await itemsFor(secret, look), []);
  const added = await itemsFor({ app: 'wander', kind: 'added', actor: ELI, ref: { trip_id: 't1', user_id: KIM } }, look);
  assert.deepEqual(added.map((i) => [i.to, i.line]), [[KIM, 'Eli added you to Big Bend']]);
});

test('a Den answer says only that the partner answered', async () => {
  const items = await itemsFor({ app: 'den', kind: 'answered', actor: ELI, ref: { couple_id: 'c1', day: '2026-12-02' } }, look);
  assert.deepEqual(items.map((i) => i.to), [SAM]);
  assert.equal(items[0].line, 'Eli answered today’s question. Answer yours to see it.');
});

test('several shopping additions merge into one line per person', async () => {
  const take = async () => ['milk', 'eggs', 'bread', 'jam', 'tea'].map((name, i) => ({ id: i, app: 'kitchenhub', kind: 'shopping', actor: ELI, ref: { household_id: 'h1', name } }));
  const got = [];
  const send = async (to, note) => { got.push({ to, note }); return { sent: 1, queued: 0 }; };
  const out = await runEvents({ take, look, send });
  assert.equal(out.events, 5);
  assert.deepEqual(got.map((g) => g.to.user).sort(), [SAM, KIM].sort());
  assert.equal(got[0].note.message, 'Eli added milk, eggs, bread and 2 more to the shopping list');
  assert.equal(got[0].note.app, 'kitchenhub');
});

test('a sensor offline goes to the whole household, sensors merged', async () => {
  const take = async () => [{ app: 'pool', kind: 'offline', ref: { household_id: 'h1', name: 'Pool water' } }, { app: 'pool', kind: 'offline', ref: { household_id: 'h1', name: 'Heater out' } }];
  const got = [];
  await runEvents({ take, look, send: async (to, note) => { got.push(note); return { sent: 1, queued: 0 }; } });
  assert.equal(got.length, 3);
  assert.equal(got[0].message, 'Pool water and Heater out have gone quiet for 20 minutes. Check the sensors and the Pi.');
  assert.equal(got[0].priority, 4);
});

test('a SideQuest invite reaches the friend', async () => {
  const [i] = await itemsFor({ app: 'sidequest', kind: 'invite', actor: ELI, ref: { to: SAM, from_name: 'Eli', code: 'ABC123', pack: 'Beach Day' } }, look);
  assert.equal(i.to, SAM);
  assert.equal(i.line, 'Eli invited you to a game (Beach Day)');
  assert.match(i.click, /\/join\/ABC123$/);
});

test('different trip changes for one person become a short list', () => {
  const m = mergeItems([{ title: 'Big Bend', line: 'Eli added a hike', app: 'wander' }, { title: 'Big Bend', line: 'Eli moved dinner', app: 'wander' }]);
  assert.equal(m.message, '• Eli added a hike\n• Eli moved dinner');
});

test('held notifications go out one per person', async () => {
  const take = async () => [
    { user_id: ELI, reason: 'digest', note: { title: 'Pool', message: 'Freeze' } },
    { user_id: ELI, reason: 'digest', note: { title: 'LearnLeaf', message: 'Due today: Essay' } },
    { user_id: SAM, reason: 'quiet', note: { title: 'Wander', message: 'Changed' } },
  ];
  const got = [];
  const out = await runDue({ take, publishTo: async (uid, note) => { got.push({ uid, note }); return { sent: 1 }; } });
  assert.deepEqual(out, { due: 3, people: 2, sent: 2, retried: 0 });
  assert.equal(got[0].note.title, 'Good morning: 2 things today');
  assert.deepEqual(got[1].note, { title: 'Wander', message: 'Changed' });
});

test('LearnLeaf: tomorrow, today and overdue, nothing when nothing is due', () => {
  const s = { today: '2026-12-02', overdue: [{ taskName: 'Lab' }], dueToday: [], upcoming: [{ taskName: 'Quiz', taskDueDate: '2026-12-03' }, { taskName: 'Essay', taskDueDate: '2026-12-05' }] };
  const n = learnleafNote(s);
  assert.equal(n.message, 'Overdue: Lab\nDue tomorrow: Quiz');
  assert.equal(n.digest, true);
  assert.equal(n.app, 'learnleaf');
  assert.equal(learnleafNote({ today: '2026-12-02', overdue: [], dueToday: [], upcoming: [] }), null);
});

test('freeze warning only at or below freezing, to each pool household', async () => {
  const got = [];
  const send = async (to, note) => { got.push({ to, note }); return { sent: 0, queued: 2 }; };
  const warm = await runFreeze({ place: async () => ({ lat: 1, lon: 1 }), low: async () => 40, pools: async () => [{ household_id: 'h1' }], send });
  assert.equal(warm.sent, 0);
  const cold = await runFreeze({ place: async () => ({ lat: 1, lon: 1 }), low: async () => 27, pools: async () => [{ household_id: 'h1' }], send });
  assert.equal(cold.sent, 2);
  assert.deepEqual(got[0].to, { household: 'h1' });
  assert.match(got[0].note.message, /27°F/);
});

test('morning checks run once, just before the batch', async () => {
  let asked = 0;
  const once = async () => { asked += 1; return asked === 1; };
  assert.equal(await morningSlot('x', new Date('2026-12-02T14:50:00Z'), { once }), '2026-12-02'); // 8:50 Chicago
  assert.equal(await morningSlot('x', new Date('2026-12-02T14:52:00Z'), { once }), false); // already ran
  assert.equal(await morningSlot('x', new Date('2026-12-02T18:00:00Z'), { once }), false); // noon
  const out = await runAll(new Date('2026-12-02T18:00:00Z'), { once, runEvents: async () => ({ events: 0 }), runReminders: async () => ({ sent: 0 }), runTaskReminders: async () => ({}), runDue: async () => { throw new Error('db down'); } });
  assert.deepEqual(out, { events: { events: 0 }, reminders: { sent: 0 }, taskReminders: {}, due: { error: 'db down' } });
});

test('a held batch ntfy refuses is held again, a few times, not lost', async () => {
  const rows = [{ user_id: ELI, app: 'pool', reason: 'digest', note: { title: 'Pool', message: 'Freeze' } }, { user_id: ELI, app: null, reason: 'digest', note: { message: 'old', tries: 5 } }];
  const held = [];
  const out = await runDue({ take: async () => rows, publishTo: async () => ({ sent: 0 }), rehold: async (r) => held.push(...r), now: () => new Date('2026-12-02T15:10:00Z') });
  assert.equal(out.retried, 1);
  assert.deepEqual(held[0], { user_id: ELI, app: 'pool', reason: 'digest', note: { title: 'Pool', message: 'Freeze', tries: 1 }, due_at: '2026-12-02T15:20:00.000Z' });
});

test('a morning check that fails gives its day back so the next run retries', async () => {
  const forgot = [];
  const out = await runAll(new Date('2026-12-02T14:50:00Z'), {
    once: async () => true, forget: async (job, day) => forgot.push([job, day]),
    runEvents: async () => ({}), runDue: async () => ({}), runLearnleaf: async () => ({ ok: 1 }), runFreeze: async () => { throw new Error('open-meteo timeout'); }, runHolds: async () => 0, runBriefing: async () => ({}), runReminders: async () => ({}), runTaskReminders: async () => ({}),
  });
  assert.deepEqual(out.freeze, { error: 'open-meteo timeout' });
  assert.deepEqual(forgot, [['pool-freeze', '2026-12-02']]);
});

test('Brain asks on hold for a week are asked about once per person, each piece of work once', async () => {
  const now = new Date('2026-12-10T15:00:00Z');
  const rows = [
    { id: 'a1', owner_id: ELI, title: 'Get the chicken RFID readers working', attrs: { url: 'u/coop', held_at: '2026-12-03T10:00:00Z' } },
    { id: 'a2', owner_id: ELI, title: 'Get chicken RFID readers working', attrs: { url: 'u/coop', held_at: '2026-12-03T10:00:00Z' } },
    { id: 'b', owner_id: ELI, title: 'Set up Cortex', attrs: { held_at: '2026-11-20T10:00:00Z', held_asked_at: '2026-12-08T10:00:00Z' } }, // asked two days ago
    { id: 'c', owner_id: ELI, title: 'Old', attrs: { held_at: '2026-11-01T10:00:00Z', cleared_at: '2026-11-02T10:00:00Z' } }, // Done since
    { id: 'd', owner_id: ELI, title: 'New', attrs: { held_at: '2026-12-09T10:00:00Z' } }, // a day old
  ];
  const due = holdsDue(rows, now, 'https://hive.test');
  assert.equal(due.length, 1);
  assert.deepEqual(due[0].nodes.map((n) => n.id), ['a1', 'a2']);
  assert.equal(due[0].note.title, 'Still on hold?');
  assert.match(due[0].note.message, /^• Get the chicken RFID readers working\n/);
  assert.equal(due[0].note.app, 'brain');
  assert.equal(due[0].note.digest, true);

  const marked = [];
  const sent = await runHolds({ now, read: async () => rows, mark: async (n, at) => marked.push([n.id, at]), send: async () => ({ sent: 0, queued: 1 }) });
  assert.equal(sent, 1);
  assert.deepEqual(marked, [['a1', now.toISOString()], ['a2', now.toISOString()]]);
});
