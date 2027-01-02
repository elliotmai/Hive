import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { actions, tempsText, latestByKey, PLUGS } from './actions/house.mjs';
import { handlePlugs } from './plugQueue.mjs';
import { ASK_TOOLS } from './actions/index.mjs';
import { APPS } from './ask.mjs';
import { toolsForQuestion } from './alexa.mjs';

const NOW = 1_800_000_000;
const sensors = [
  { id: 'OriaID37', data: { displayName: 'Living Room', location: 'Downstairs', alive: true } },
  { id: 'OriaID54', data: { displayName: 'Garage', alive: true } },
  { id: 'OriaID57', data: { displayName: 'Old one', alive: false } },
  { id: 'OriaID82', data: { displayName: 'Bedroom', alive: true } },
];
const rows = [
  { ts: String(NOW - 60), data: { outside_temp_f: 71.6, outside_humidity: 60 } }, // weather only
  { ts: String(NOW - 300), data: { OriaID37: 22, OriaID54: 0, OriaID57: 19, unix_timestamp: NOW - 300 } },
  { ts: String(NOW - 7200), data: { OriaID82: 20 } },
];

test('latest value per sensor, skipping weather-only rows', () => {
  const l = latestByKey(rows);
  assert.equal(l.OriaID37.ts, NOW - 300);
  assert.equal(l.outside_temp_f.v, 71.6);
  assert.equal(l.unix_timestamp, undefined);
});

test('speaks Fahrenheit, skips dead sensors, flags old readings', () => {
  const t = tempsText({ sensors, rows, nowS: NOW });
  assert.match(t, /Living Room \(Downstairs\): 72°F, 5 min ago/);
  assert.doesNotMatch(t, /Old one/);
  assert.match(t, /Bedroom: 68°F, 2 hours ago \(old reading/);
  assert.match(t, /Outside: 72°F, humidity 60%/);
  assert.match(t, /Garage: 32°F/); // 0 °C is believable Fahrenheit; the Pi screens failed reads
});

test('a sensor with nothing says so; a name narrows', () => {
  assert.match(tempsText({ sensors: [sensors[0]], rows: [], nowS: NOW }), /no recent reading/);
  const t = tempsText({ sensors, rows, nowS: NOW, only: 'bedroom' });
  assert.match(t, /Bedroom/); assert.doesNotMatch(t, /Living/); assert.doesNotMatch(t, /Outside/);
});

test('plug_set only takes the three plugs and reports what Home Assistant said', async () => {
  const plug = actions.find((a) => a.name === 'plug_set');
  const mk = (status) => ({ as: async (fn) => fn(Object.assign(async (s, ...v) => (String(s).includes('plug_request') ? [{ id: 'r1' }] : [status]), {})) });
  assert.match((await plug.run(mk({}), { plug: 'Kitchen Oven', action: 'on' })).error, /Only these plugs/);
  assert.match((await plug.run(mk({}), { plug: PLUGS[0], action: 'dim' })).error, /on or off/);
  const run = (st) => plug.run(mk(st), { plug: PLUGS[2], action: 'off' }, { wait: async () => {}, waitMs: 1000 });
  assert.equal(await run({ status: 'done', changed: true }), 'Laundry Room Light is now off.');
  assert.equal(await run({ status: 'done', changed: false }), 'Laundry Room Light was already off.');
  assert.match(await run({ status: 'failed', detail: 'unreachable' }), /could not switch.*unreachable/);
  assert.match(await run({ status: 'expired' }), /Nothing at home picked that up/);
  assert.match(await plug.run(mk({ status: 'pending' }), { plug: PLUGS[1], action: 'on' }, { wait: async () => {}, waitMs: -1 }), /has not confirmed yet/);
});

test('the house tools are Ask-only and reach Alexa, never the Brain connector', () => {
  assert.ok(ASK_TOOLS.some((t) => t.name === 'plug_set'));
  for (const app of ['alexa', 'alexaPerson']) assert.ok(APPS[app].tools.includes('plug_set') && APPS[app].tools.includes('house_temps'));
  assert.deepEqual(toolsForQuestion('turn off the laundry room light'), ['house_temps', 'plug_set']);
  assert.ok(toolsForQuestion('how warm is the living room').includes('house_temps'));
});

const KEY = 'k'.repeat(24);
const HID = 'd990fc59-33aa-4ccd-8325-cecfe9b30782';
const RID = '11111111-1111-4111-8111-111111111111';
const env = { PLUG_QUEUE_KEY_HASH: createHash('sha256').update(KEY).digest('hex'), PLUG_HOUSEHOLD_ID: HID };
const req = (path, { key = KEY, method = 'GET', body } = {}) => new Request(`https://x.test${path}`, { method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });

test('the queue refuses without the key and when unset', async () => {
  const store = { collect: async () => { throw new Error('should not run'); } };
  assert.equal((await handlePlugs(req('/api/plugs', { key: 'wrong' }), { env, store })).status, 401);
  assert.equal((await handlePlugs(req('/api/plugs', { key: null }), { env, store })).status, 401);
  assert.equal((await handlePlugs(req('/api/plugs'), { env: {}, store })).status, 503);
});

test('collect hands out requests for the one household and can wait', async () => {
  let calls = 0; let seen;
  const store = { collect: async (hid) => { seen = hid; calls += 1; return calls < 3 ? [] : [{ id: RID, plug: PLUGS[0], action: 'on', created_at: 'a', expires_at: 'b' }]; } };
  const r = await handlePlugs(req('/api/plugs?wait=5'), { env, store, sleep: async () => {} });
  assert.deepEqual(await r.json(), { requests: [{ id: RID, plug: PLUGS[0], action: 'on', created: 'a', expires: 'b' }] });
  assert.equal(seen, HID); assert.equal(calls, 3);
  const none = await handlePlugs(req('/api/plugs'), { env, store: { collect: async () => [] } });
  assert.deepEqual(await none.json(), { requests: [] });
});

test('report checks its input and answers 409 for a request not waiting', async () => {
  let args;
  const store = { report: async (a) => { args = a; return a.rid === RID; } };
  const ok = await handlePlugs(req('/api/plugs/report', { method: 'POST', body: { id: RID, ok: true, changed: false, detail: 'x'.repeat(500) } }), { env, store });
  assert.equal(ok.status, 200); assert.equal(args.hid, HID); assert.equal(args.did_change, false); assert.equal(args.note.length, 200);
  assert.equal((await handlePlugs(req('/api/plugs/report', { method: 'POST', body: { id: 'nope', ok: true } }), { env, store })).status, 400);
  assert.equal((await handlePlugs(req('/api/plugs/report', { method: 'POST', body: { id: '22222222-2222-4222-8222-222222222222', ok: true } }), { env, store })).status, 409);
  assert.equal((await handlePlugs(req('/api/plugs/report'), { env, store })).status, 405);
});
