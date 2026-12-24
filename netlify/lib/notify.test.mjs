import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NotifyError, notify, shape, subscription, topicFor } from './notify.mjs';
import { notifyMessage } from './brain.mjs';
import { allKeys, appFor, handle, madeKey, target } from '../functions/notify.mjs';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const U3 = '33333333-3333-4333-8333-333333333333';
// Noon in Texas: outside everyone's default quiet hours.
const NOON = new Date('2026-12-02T18:00:00Z');
const noPrefs = async (ids) => Object.fromEntries(ids.map((id) => [id, undefined]));

/** A fake ntfy: records what it was sent. */
function ntfy(ok = true) {
  const sent = [];
  const f = async (url, init) => { sent.push({ url, body: JSON.parse(init.body), headers: init.headers }); return new Response('{}', { status: ok ? 200 : 429 }); };
  return { f, sent };
}

test('a topic is long, unguessable, per person, and changes with the secret', () => {
  const a = topicFor(U1, 's1');
  assert.match(a, /^hive-[A-Za-z0-9_-]{32}$/);
  assert.equal(topicFor(U1, 's1'), a);
  assert.notEqual(topicFor(U2, 's1'), a);
  assert.notEqual(topicFor(U1, 's2'), a);
  assert.ok(!a.includes(U1.slice(0, 8)));
  assert.throws(() => topicFor(U1, null), /not set up/);
});

test('a notification needs a message; links must be https; tags and priority are checked', () => {
  assert.throws(() => shape({}), NotifyError);
  assert.deepEqual(shape({ message: ' Milk added ', title: 'Shopping' }), { message: 'Milk added', title: 'Shopping' });
  assert.throws(() => shape({ message: 'x', click: 'javascript:alert(1)' }), /https/);
  assert.equal(shape({ message: 'x', click: 'https://hive.flyingdoublemranch.com/apps/kitchen' }).click, 'https://hive.flyingdoublemranch.com/apps/kitchen');
  assert.throws(() => shape({ message: 'x', tags: ['ok', 'Not OK'] }), /tags/);
  assert.throws(() => shape({ message: 'x', priority: 9 }), /priority/);
  assert.equal(shape({ message: 'x'.repeat(5000) }).message.length, 1000);
});

test('a household notification reaches every person but the one who did it', async () => {
  const { f, sent } = ntfy();
  const members = async (hid) => (hid === 'h1' ? [{ id: U1 }, { id: U2 }, { id: U3 }] : []);
  const out = await notify({ household: 'h1', except: U1 }, { message: 'Bins go out tonight' }, { members, f, secret: 's', prefs: noPrefs, now: NOON });
  assert.deepEqual(out, { sent: 2, failed: 0, queued: 0, skipped: 0 });
  assert.deepEqual(sent.map((s) => s.body.topic).sort(), [topicFor(U2, 's'), topicFor(U3, 's')].sort());
  assert.equal(sent[0].url, 'https://ntfy.sh/');
  assert.equal(sent[0].body.message, 'Bins go out tonight');
});

test('a personal notification reaches only that person; ntfy refusing is counted, not thrown', async () => {
  const { f, sent } = ntfy(false);
  const out = await notify({ user: U2 }, { message: 'Your trip starts tomorrow' }, { f, secret: 's', prefs: noPrefs, now: NOON, members: async () => { throw new Error('not asked'); } });
  assert.deepEqual(out, { sent: 0, failed: 1, queued: 0, skipped: 0 });
  assert.equal(sent[0].body.topic, topicFor(U2, 's'));
  await assert.rejects(() => notify({}, { message: 'x' }, { f, secret: 's' }), /who it is for/);
  await assert.rejects(() => notify({ user: U1 }, { message: 'x' }, { f, secret: null }), /not set up/);
});

test('subscribe links point at the person’s own topic', () => {
  const s = subscription(U1, 's');
  assert.equal(s.web, `https://ntfy.sh/${s.topic}`);
  assert.equal(s.app, `ntfy://ntfy.sh/${s.topic}`);
});

test('app keys: each app its own, long keys only', () => {
  const keys = `wander=${'w'.repeat(32)}, kitchenhub=${'k'.repeat(32)},short=abc`;
  const req = (k) => new Request('http://x/api/notify', { headers: k ? { 'x-hive-notify-key': k } : {} });
  assert.equal(appFor(req('k'.repeat(32)), keys), 'kitchenhub');
  assert.equal(appFor(req('w'.repeat(32)), keys), 'wander');
  assert.equal(appFor(req('abc'), keys), null);
  assert.equal(appFor(req('nope'), keys), null);
  const all = allKeys({ HIVE_NOTIFY_KEYS: `kitchenhub=${'k'.repeat(32)}`, HIVE_NOTIFY_KEY_TICKETBOOTH: 't'.repeat(32), HIVE_NOTIFY_KEY: 'mine' });
  assert.equal(appFor(req('t'.repeat(32)), all), 'ticketbooth');
  assert.equal(appFor(req('k'.repeat(32)), all), 'kitchenhub');
  assert.equal(appFor(req(), keys), null);
});

test('an app names a person by email; household: true means everyone else in their household', async () => {
  const read = async (path) => (path.includes(encodeURIComponent('eli@example.com')) ? [{ id: U1 }] : []);
  const household = async (uid) => (uid === U1 ? 'h1' : null);
  assert.deepEqual(await target({ email: 'Eli@Example.com' }, { app: 'wander' }, { read, household }), { user: U1 });
  assert.deepEqual(await target({ email: 'eli@example.com', household: true }, { app: 'wander' }, { read, household }), { household: 'h1', except: U1 });
  await assert.rejects(() => target({ email: 'who@example.com' }, { app: 'wander' }, { read, household }), /No Hive person/);
  await assert.rejects(() => target({ user: U2, household: true }, { app: 'wander' }, { read, household }), /not in a household/);
});

test('a person can notify themself, their household, or a housemate, and no one else', async () => {
  const members = async () => [{ id: U1 }, { id: U2 }];
  const me = { user: { uid: U1 }, household: 'h1' };
  assert.deepEqual(await target('me', me, { members }), { user: U1 });
  assert.deepEqual(await target('household', me, { members }), { household: 'h1', except: U1 });
  assert.deepEqual(await target({ user: U2 }, me, { members }), { user: U2 });
  await assert.rejects(() => target({ user: U3 }, me, { members }), /not in your household/);
  await assert.rejects(() => target('household', { user: { uid: U1 }, household: null }, { members }), /household/);
});

test('the endpoint: signed out is refused, screens are refused, a person gets their own topic only', async () => {
  process.env.NTFY_TOPIC_SECRET = 'test-secret';
  const r = (path, init) => new Request(`http://x${path}`, init);
  const nobody = async () => ({ user: null });
  assert.equal((await handle(r('/api/notify/me'), { session: nobody })).status, 401);
  const screen = async () => ({ user: { uid: U3, screen: 'h1' } });
  assert.equal((await handle(r('/api/notify', { method: 'POST', body: '{}' }), { session: screen })).status, 403);
  const me = async () => ({ user: { uid: U1 } });
  const res = await handle(r('/api/notify/me'), { session: me });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).topic, topicFor(U1, 'test-secret'));
  let asked;
  const send = async (to, note) => { asked = { to, note }; return { sent: 1, failed: 0 }; };
  const t = await handle(r('/api/notify/test', { method: 'POST' }), { session: me, send });
  assert.deepEqual(await t.json(), { sent: 1, failed: 0 });
  assert.deepEqual(asked.to, { user: U1 });
  const bad = await handle(r('/api/notify', { method: 'POST', body: JSON.stringify({ to: 'household', message: 'x' }) }), { session: me, send, household: async () => null });
  assert.equal(bad.status, 403);
  delete process.env.NTFY_TOPIC_SECRET;
});

test('a person reads and saves their own notification settings, checked first', async () => {
  process.env.NTFY_TOPIC_SECRET = 'test-secret';
  const r = (path, init) => new Request(`http://x${path}`, init);
  const me = async () => ({ user: { uid: U1 } });
  let saved;
  const deps = { session: me, readPrefs: async (ids) => ({ [ids[0]]: { apps_off: [], quiet_start: 22, quiet_end: 7, time_zone: 'America/Chicago' } }),
    writePrefs: async (uid, p) => { saved = { uid, p }; return p; } };
  const got = await (await handle(r('/api/notify/prefs'), deps)).json();
  assert.equal(got.prefs.quiet_start, 22);
  assert.ok(got.apps.some((a) => a.id === 'wander'));
  const body = JSON.stringify({ apps_off: ['sidequest'], quiet_start: null, quiet_end: null, time_zone: 'America/Chicago' });
  const ok = await handle(r('/api/notify/prefs', { method: 'POST', body }), deps);
  assert.equal(ok.status, 200);
  assert.deepEqual(saved, { uid: U1, p: { apps_off: ['sidequest'], quiet_start: null, quiet_end: null, time_zone: 'America/Chicago' } });
  const bad = await handle(r('/api/notify/prefs', { method: 'POST', body: JSON.stringify({ apps_off: ['x'] }) }), deps);
  assert.equal(bad.status, 400);
  delete process.env.NTFY_TOPIC_SECRET;
});

test('an app key names the app, so a person’s switch for it works', async () => {
  process.env.NTFY_TOPIC_SECRET = 'test-secret';
  process.env.HIVE_NOTIFY_KEYS = `galaxyfarm=${'g'.repeat(32)}`;
  let asked;
  const send = async (to, note) => { asked = note; return { sent: 1, failed: 0, queued: 0, skipped: 0 }; };
  const body = JSON.stringify({ to: { user: U2 }, message: 'Freeze tonight' });
  const res = await handle(new Request('http://x/api/notify', { method: 'POST', body, headers: { 'x-hive-notify-key': 'g'.repeat(32) } }), { send });
  assert.equal(res.status, 200);
  assert.equal(asked.app, 'galaxyfarm');
  const odd = JSON.stringify({ to: { user: U2 }, message: 'x', app: 'galaxy-farm' });
  await handle(new Request('http://x/api/notify', { method: 'POST', body: odd, headers: { 'x-hive-notify-key': 'g'.repeat(32) } }), { send });
  assert.equal(asked.app, 'galaxyfarm');
  delete process.env.HIVE_NOTIFY_KEYS;
  delete process.env.NTFY_TOPIC_SECRET;
});

test('a Brain message notifies its recipient with who it is from, never what it says', async () => {
  process.env.NTFY_TOPIC_SECRET = 'test-secret';
  const id = '44444444-4444-4444-8444-444444444444';
  const call = async (path) => new Response(JSON.stringify(path.includes('/messages?') ? [{ to_user: U2, from_user: U1 }] : [{ display_name: 'Eli' }]));
  let asked;
  const send = async (to, note) => { asked = { to, note }; return { sent: 1, failed: 0 }; };
  assert.equal(await notifyMessage(call, id, { send }), true);
  assert.deepEqual(asked.to, { user: U2 });
  assert.equal(asked.note.title, 'Message from Eli');
  // Only for the sender, when the page asks for it.
  asked = null;
  assert.equal(await notifyMessage(call, id, { send, from: U3 }), false);
  assert.equal(asked, null);
  assert.equal(await notifyMessage(call, 'not-an-id', { send }), false);
  delete process.env.NTFY_TOPIC_SECRET;
  assert.equal(await notifyMessage(call, id, { send }), false);
});

test('Hive makes Ticket Booth its key: only the owner can copy it, and Hive accepts it', async () => {
  process.env.NTFY_TOPIC_SECRET = 'test-secret';
  const r = (path) => new Request(`http://x${path}`);
  const me = async () => ({ user: { uid: U1 } });
  const owner = { session: me, role: async () => 'owner' };
  const res = await handle(r('/api/notify/app-key?app=ticketbooth'), owner);
  assert.equal(res.status, 200);
  const { key } = await res.json();
  assert.equal(key, madeKey('ticketbooth', 'test-secret'));
  assert.ok(key.length >= 24);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal((await handle(r('/api/notify/app-key?app=ticketbooth'), { session: me, role: async () => 'member' })).status, 403);
  assert.equal((await handle(r('/api/notify/app-key?app=kitchenhub'), owner)).status, 404);
  assert.equal((await handle(r('/api/notify/app-key?app=ticketbooth'), { session: async () => ({ user: null }) })).status, 401);
  const keys = allKeys({ NTFY_TOPIC_SECRET: 'test-secret' });
  const req = new Request('http://x/api/notify', { method: 'POST', headers: { 'x-hive-notify-key': key } });
  assert.equal(appFor(req, keys), 'ticketbooth');
  assert.equal(appFor(req, allKeys({ NTFY_TOPIC_SECRET: 'other' })), null);
  assert.equal(allKeys({}), '');
  delete process.env.NTFY_TOPIC_SECRET;
});

test('a guest with no Hive account gets their own topic from an app, with no settings in the way', async () => {
  const { guestTopicFor, guestSubscription } = await import('./notify.mjs');
  const id = 'abcdefghijklmnop1234';
  const t = guestTopicFor('kitchenhub', id, 's');
  assert.match(t, /^hive-g-[A-Za-z0-9_-]{32}$/);
  assert.notEqual(t, guestTopicFor('wander', id, 's'));
  assert.notEqual(t, guestTopicFor('kitchenhub', 'zzzzzzzzzzzzzzzzzzzz', 's'));
  assert.throws(() => guestTopicFor('kitchenhub', 'short', 's'), NotifyError);
  const { f, sent } = ntfy();
  const to = await target({ guest: id }, { app: 'kitchenhub' });
  assert.deepEqual(to, { guest: { app: 'kitchenhub', id } });
  const out = await notify(to, { message: 'Dinner at 6' }, { f, secret: 's' });
  assert.deepEqual(out, { sent: 1, failed: 0, queued: 0, skipped: 0 });
  assert.equal(sent[0].body.topic, t);
  assert.equal(guestSubscription('kitchenhub', id, 's').topic, t);
});

test('the guest endpoint needs an app key and answers an app page’s own address', async () => {
  const keys = 'kitchenhub=' + 'k'.repeat(30);
  const post = (headers = {}, body = { id: 'abcdefghijklmnop1234' }) => new Request('https://hive.example/api/notify/guest', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  process.env.NTFY_TOPIC_SECRET = 's'; process.env.HIVE_NOTIFY_KEYS = keys;
  try {
    assert.equal((await handle(post())).status, 401);
    const ok = await handle(post({ 'x-hive-notify-key': 'k'.repeat(30) }));
    assert.equal(ok.status, 200);
    assert.match((await ok.json()).web, /ntfy\.sh\/hive-g-/);
    assert.equal((await handle(post({ 'x-hive-notify-key': 'k'.repeat(30) }, { id: 'x' }))).status, 400);
  } finally { delete process.env.NTFY_TOPIC_SECRET; delete process.env.HIVE_NOTIFY_KEYS; }
});
