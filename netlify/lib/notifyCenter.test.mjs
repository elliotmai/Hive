import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPrefs, combine, decide, inQuiet, nextDigest, quietEnds, wall, withDefaults } from './notifyCenter.mjs';
import { notify, topicFor } from './notify.mjs';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const CHI = 'America/Chicago';
const at = (iso) => new Date(iso);

function ntfy() {
  const sent = [];
  const f = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
  return { f, sent };
}

test('the morning batch is the next 9:10 on the person’s own clock, across daylight saving', () => {
  // 8 AM in Chicago (CST, UTC-6) → 9:10 the same morning.
  assert.equal(nextDigest(at('2026-12-02T14:00:00Z'), CHI).toISOString(), '2026-12-02T15:10:00.000Z');
  // 9:10 exactly has gone → tomorrow.
  assert.equal(nextDigest(at('2026-12-02T15:10:00Z'), CHI).toISOString(), '2026-12-03T15:10:00.000Z');
  // Evening before daylight saving starts (March 8, 2026): next morning is CDT, UTC-5.
  assert.equal(nextDigest(at('2026-03-08T02:00:00Z'), CHI).toISOString(), '2026-03-08T14:10:00.000Z');
  assert.equal(nextDigest(at('2026-12-02T14:00:00Z'), 'Europe/London').toISOString(), '2026-12-03T09:10:00.000Z');
});

test('quiet hours wrap past midnight and end at the top of the hour', () => {
  const p = withDefaults(undefined);
  assert.equal(p.quiet_start, 22);
  assert.equal(inQuiet(at('2026-12-03T05:00:00Z'), p), true); // 11 PM
  assert.equal(inQuiet(at('2026-12-03T12:30:00Z'), p), true); // 6:30 AM
  assert.equal(inQuiet(at('2026-12-03T13:00:00Z'), p), false); // 7 AM
  assert.equal(quietEnds(at('2026-12-03T05:00:00Z'), p).toISOString(), '2026-12-03T13:00:00.000Z');
  assert.equal(inQuiet(at('2026-12-03T05:00:00Z'), withDefaults({ apps_off: [], quiet_start: null, quiet_end: null })), false);
  assert.equal(wall(at('2026-12-03T05:00:00Z'), CHI).h, 23);
});

test('each person decides: app off skips, digest waits for 9:10, quiet hours hold', () => {
  const noon = at('2026-12-02T18:00:00Z');
  const p = withDefaults({ apps_off: ['wander'], quiet_start: 22, quiet_end: 7, time_zone: CHI });
  assert.deepEqual(decide(p, { app: 'wander' }, noon), { skip: true });
  assert.deepEqual(decide(p, { app: 'den' }, noon), { now: true });
  assert.deepEqual(decide(p, {}, noon), { now: true });
  const d = decide(p, { app: 'den', digest: true }, noon);
  assert.equal(d.hold, 'digest');
  assert.equal(d.due.toISOString(), '2026-12-03T15:10:00.000Z');
  const q = decide(p, { app: 'den' }, at('2026-12-03T05:00:00Z'));
  assert.equal(q.hold, 'quiet');
  // A batch due inside quiet hours (someone sleeping in until 10) waits for them.
  const late = withDefaults({ apps_off: [], quiet_start: 22, quiet_end: 10, time_zone: CHI });
  assert.equal(decide(late, { digest: true }, noon).due.toISOString(), '2026-12-03T16:00:00.000Z');
});

test('notify follows each person’s settings and holds what should wait', async () => {
  const { f, sent } = ntfy();
  const held = [];
  const prefs = async () => ({ [U1]: { apps_off: ['kitchenhub'], quiet_start: null, quiet_end: null, time_zone: CHI }, [U2]: undefined });
  const members = async () => [{ id: U1 }, { id: U2 }];
  const noon = at('2026-12-02T18:00:00Z');
  const out = await notify({ household: 'h' }, { message: 'Milk added', app: 'kitchenhub' }, { members, f, secret: 's', prefs, hold: async (r) => held.push(...r), now: noon });
  assert.deepEqual(out, { sent: 1, failed: 0, queued: 0, skipped: 1 });
  assert.equal(sent[0].topic, topicFor(U2, 's'));
  assert.equal(sent[0].app, undefined); // app and digest never reach ntfy

  const out2 = await notify({ user: U2 }, { message: 'Essay due', app: 'learnleaf', digest: true }, { f, secret: 's', prefs, hold: async (r) => held.push(...r), now: noon });
  assert.deepEqual(out2, { sent: 0, failed: 0, queued: 1, skipped: 0 });
  assert.deepEqual(held[0], { user_id: U2, app: 'learnleaf', reason: 'digest', note: { message: 'Essay due' }, due_at: '2026-12-03T15:10:00.000Z' });

  await assert.rejects(() => notify({ user: U2 }, { message: 'x', app: 'nope' }, { f, secret: 's', prefs }), /app must be/);
});

test('when holding fails it sends on time rather than never', async () => {
  const { f, sent } = ntfy();
  const night = at('2026-12-03T05:00:00Z');
  const out = await notify({ user: U2 }, { message: 'Sensor offline' }, { f, secret: 's', prefs: async () => ({}), hold: async () => { throw new Error('db down'); }, now: night });
  assert.equal(out.sent, 1);
  assert.equal(sent.length, 1);
});

test('several held notifications become one short list', () => {
  const one = { title: 'Pool', message: 'Freeze tonight' };
  assert.deepEqual(combine([one]), one);
  const many = combine([one, { title: 'LearnLeaf', message: 'Essay due today\nmore', click: 'https://learnleaf.flyingdoublemranch.com' }], { morning: true });
  assert.equal(many.title, 'Good morning: 2 things today');
  assert.equal(many.message, '• Pool: Freeze tonight\n• LearnLeaf: Essay due today');
  assert.equal(many.click, 'https://learnleaf.flyingdoublemranch.com');
  const lots = combine(Array.from({ length: 11 }, (_, i) => ({ message: `n${i}` })));
  assert.match(lots.message, /…and 3 more$/);
});

test('settings are checked before they are saved', () => {
  assert.deepEqual(cleanPrefs({ apps_off: ['wander', 'wander'], quiet_start: 21, quiet_end: 6, time_zone: CHI }),
    { apps_off: ['wander'], quiet_start: 21, quiet_end: 6, time_zone: CHI });
  assert.deepEqual(cleanPrefs({ apps_off: [], quiet_start: null, quiet_end: null }).quiet_start, null);
  assert.throws(() => cleanPrefs({ apps_off: ['email'] }), /apps Hive knows/);
  assert.throws(() => cleanPrefs({ apps_off: [], quiet_start: 22 }), /start and an end/);
  assert.throws(() => cleanPrefs({ apps_off: [], quiet_start: 22, quiet_end: 7, time_zone: 'Mars/Base' }), /time zone/);
});

test('urgent notifications skip quiet hours; a late-morning digest goes now; priority survives a batch', () => {
  const p = withDefaults(undefined);
  const night = at('2026-12-03T05:00:00Z');
  assert.deepEqual(decide(p, { priority: 4 }, night), { now: true });
  assert.equal(decide(p, { priority: 3 }, night).hold, 'quiet');
  // 9:50 in New York: past the batch, still morning → now, not tomorrow.
  const ny = withDefaults({ apps_off: [], quiet_start: 22, quiet_end: 7, time_zone: 'America/New_York' });
  assert.deepEqual(decide(ny, { digest: true }, at('2026-12-02T14:50:00Z')), { now: true });
  assert.equal(decide(ny, { digest: true }, at('2026-12-02T18:00:00Z')).hold, 'digest'); // 1 PM → tomorrow
  assert.equal(combine([{ message: 'a' }, { message: 'b', priority: 4 }]).priority, 4);
});

test('Wren: the one Wren switch silences every kind, and each kind has its own switch', () => {
  const noon = new Date('2026-12-03T18:00:00Z');
  const p = (apps_off) => withDefaults({ apps_off, quiet_start: null, quiet_end: null, time_zone: 'America/Chicago' });
  assert.deepEqual(decide(p([]), { app: 'wren.asks' }, noon), { now: true });
  assert.deepEqual(decide(p(['wren.asks']), { app: 'wren.asks' }, noon), { skip: true });
  assert.deepEqual(decide(p(['wren.asks']), { app: 'wren.github' }, noon), { now: true });
  assert.deepEqual(decide(p(['wren']), { app: 'wren.github' }, noon), { skip: true });
  assert.deepEqual(decide(p(['wren']), { app: 'wander' }, noon), { now: true });
  assert.deepEqual(cleanPrefs({ apps_off: ['wren', 'wren.asks'] }).apps_off, ['wren', 'wren.asks']);
  assert.throws(() => cleanPrefs({ apps_off: ['wren.nope'] }));
});
