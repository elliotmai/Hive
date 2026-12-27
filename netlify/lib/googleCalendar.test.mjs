import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seal } from './finances.mjs';
import { calendarsOf, eventsOf, load, range, readOwner, windowOf } from './googleCalendar.mjs';

process.env.HIVE_SIGNING_KEY = 'test-signing-key-for-calendar';
process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
const UID = '11111111-2222-3333-4444-555555555555';

const json = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });

/** A fake Google: token endpoint (refresh), calendar list, and events by calendar. */
function google({ cals, events, gone = false }) {
  const seen = [];
  const f = async (url, init = {}) => {
    seen.push(String(url));
    if (String(url).includes('oauth2.googleapis.com/token')) return gone ? json({ error: 'invalid_grant' }, false, 400) : json({ access_token: 'at' });
    if (String(url).includes('/calendarList')) return json({ items: cals });
    const m = String(url).match(/calendars\/([^/]+)\/events/);
    return json({ items: events[decodeURIComponent(m[1])] || [] });
  };
  f.seen = seen;
  return f;
}

/** ctx.as answers: the account rows first, then token_for's select and update per account. */
const ctxFor = (rows, person = { uid: UID, name: 'Eli' }) => {
  const calls = [];
  const tx = (strings) => {
    const sql = strings.join('?');
    calls.push(sql);
    if (/from google.accounts where status = 'ok' and calendar_on/.test(sql)) return Promise.resolve(rows.map(({ token_cipher, ...r }) => r));
    if (/select id, email, status, token_cipher/.test(sql)) return Promise.resolve(rows.map((r) => ({ ...r, status: 'ok' })));
    return Promise.resolve([]);
  };
  return { person, calls, as: (fn) => fn(tx) };
};

test('the day range is checked', () => {
  assert.deepEqual(range('2026-12-01', '2026-12-08'), { from: '2026-12-01', to: '2026-12-08' });
  assert.throws(() => range('x', '2026-12-08'), /YYYY-MM-DD/);
  assert.throws(() => range('2026-12-08', '2026-12-01'), /between one/);
  assert.throws(() => range('2026-01-01', '2026-12-31'), /between one/);
  const w = windowOf('2026-12-01', '2026-12-08');
  assert.equal(w.timeMin, '2026-11-30T00:00:00.000Z');
  assert.equal(w.timeMax, '2026-12-09T00:00:00.000Z');
});

test('only calendars ticked in Google, and readable, are used', async () => {
  const f = google({ cals: [
    { id: 'a@x.com', summary: 'Eli', primary: true, accessRole: 'owner', selected: true },
    { id: 'hol', summary: 'Holidays', accessRole: 'reader', selected: false },
    { id: 'fam', summary: 'Family', summaryOverride: 'Us', accessRole: 'reader', selected: true },
  ] });
  const cals = await calendarsOf('at', { f });
  assert.deepEqual(cals.map((c) => [c.id, c.name, c.canWrite]), [['a@x.com', 'Eli', true], ['fam', 'Us', false]]);
});

test('events are normalized and cancelled ones dropped', async () => {
  const f = google({ cals: [], events: { c: [
    { id: '1', summary: 'Dentist', start: { dateTime: '2026-12-04T15:00:00-06:00' }, end: { dateTime: '2026-12-04T16:00:00-06:00' }, htmlLink: 'https://g/1' },
    { id: '2', start: { date: '2026-12-05' }, end: { date: '2026-12-06' } },
    { id: '3', summary: 'Gone', status: 'cancelled', start: { date: '2026-12-05' } },
  ] } });
  const ev = await eventsOf('at', 'c', { from: '2026-12-01', to: '2026-12-08' }, { f });
  assert.deepEqual(ev.map((e) => [e.title, e.allDay]), [['Dentist', false], ['(No title)', true]]);
});

test('your accounts are read with their colour; a broken account is reported, not fatal', async () => {
  const row = (id, email, color) => ({ id, email, color, token_cipher: seal('r'.repeat(30)) });
  const ctx = ctxFor([row('a1', 'a@x.com', 'sky')]);
  const f = google({ cals: [{ id: 'a@x.com', summary: 'Eli', primary: true, accessRole: 'owner', selected: true }], events: { 'a@x.com': [{ id: '1', summary: 'Lunch', start: { dateTime: '2026-12-04T12:00:00Z' }, end: { dateTime: '2026-12-04T13:00:00Z' } }] } });
  const r = await readOwner(ctx, { name: 'Eli', me: true }, { from: '2026-12-01', to: '2026-12-08' }, { f });
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0].color, 'sky');
  assert.equal(r.events[0].account, 'a@x.com');
  assert.equal(r.events[0].mine, true);
  const bad = await readOwner(ctxFor([row('a1', 'a@x.com', 'sky')]), { name: 'Eli', me: true }, { from: '2026-12-01', to: '2026-12-08' }, { f: google({ cals: [], events: {}, gone: true }) });
  assert.deepEqual(bad.events, []);
  assert.match(bad.problems[0].error, /Link this account again/);
});

test('household: only other members\' shared accounts are read, as them', async () => {
  const OTHER = '99999999-2222-3333-4444-555555555555';
  const asked = [];
  const row = (id, email) => ({ id, email, color: 'plum', token_cipher: seal('r'.repeat(30)) });
  const contexts = { [UID]: ctxFor([row('a1', 'me@x.com')]), [OTHER]: ctxFor([row('b1', 'her@x.com')], { uid: OTHER, name: 'Sam' }) };
  const contextOf = (p) => { asked.push(p.uid); return contexts[p.uid]; };
  const f = google({ cals: [{ id: 'c', summary: 'Cal', primary: true, accessRole: 'owner', selected: true }], events: { c: [{ id: '1', summary: 'Event', start: { dateTime: '2026-12-04T12:00:00Z' }, end: { dateTime: '2026-12-04T13:00:00Z' } }] } });
  const members = async () => [{ id: UID, name: 'Eli' }, { id: OTHER, name: 'Sam', email: 's@x.com' }];
  const own = await load(contexts[UID], { from: '2026-12-01', to: '2026-12-08' }, { f, members, contextOf });
  assert.equal(own.events.length, 1);
  assert.deepEqual(asked, []); // nobody else is read unless asked
  const both = await load(contexts[UID], { from: '2026-12-01', to: '2026-12-08', household: true }, { f, members, contextOf });
  assert.deepEqual(asked, [OTHER]);
  assert.equal(both.events.length, 2);
  assert.deepEqual(both.events.map((e) => e.owner).sort(), ['Eli', 'Sam']);
  assert.ok(contexts[OTHER].calls.some((s) => /share_household/.test(s))); // the other person's rows only when shared
  assert.ok(!contexts[UID].calls.some((s) => /share_household/.test(s)));
});

test('a household screen reads only what people share, never an account of its own', async () => {
  const SCREEN = '77777777-2222-3333-4444-555555555555';
  const OTHER = '99999999-2222-3333-4444-555555555555';
  const row = { id: 'b1', email: 'ranch@x.com', color: 'plum', token_cipher: seal('r'.repeat(30)) };
  const screenCtx = ctxFor([], { uid: SCREEN, name: 'Kitchen screen', screen: 'h1' });
  const contexts = { [OTHER]: ctxFor([row], { uid: OTHER, name: 'Sam' }) };
  const f = google({ cals: [{ id: 'c', summary: 'Cal', primary: true, accessRole: 'owner', selected: true }], events: { c: [{ id: '1', summary: 'Vet', start: { dateTime: '2026-12-04T12:00:00Z' }, end: { dateTime: '2026-12-04T13:00:00Z' } }] } });
  const out = await load(screenCtx, { from: '2026-12-01', to: '2026-12-08', screen: true }, { f, members: async () => [{ id: OTHER, name: 'Sam', email: 's@x.com' }], contextOf: (p) => contexts[p.uid] });
  assert.equal(out.events.length, 1);
  assert.equal(out.screen, true);
  assert.equal(screenCtx.calls.length, 0); // the screen's own (empty) account list is never read
  assert.ok(contexts[OTHER].calls.some((s) => /share_household/.test(s)));
});

import { changeEvent, createEvent, deleteEvent, eventBody, writableCalendars } from './googleCalendar.mjs';

test('event bodies: all-day end is the day after, timed needs a zone, bad input is a 400', () => {
  assert.deepEqual(eventBody({ title: ' Sale ', allDay: true, start: '2026-12-04', end: '2026-12-05', location: 'Barn' }),
    { summary: 'Sale', location: 'Barn', start: { date: '2026-12-04' }, end: { date: '2026-12-06' } });
  assert.deepEqual(eventBody({ title: 'One day', allDay: true, start: '2026-12-31' }).end, { date: '2027-01-01' });
  const timed = eventBody({ title: 'Dentist', start: '2026-12-04T15:00', end: '2026-12-04T16:00', timeZone: 'America/Chicago' });
  assert.deepEqual(timed.start, { dateTime: '2026-12-04T15:00:00', timeZone: 'America/Chicago' });
  assert.throws(() => eventBody({ title: '', allDay: true, start: '2026-12-04' }), /name/);
  assert.throws(() => eventBody({ title: 'x', start: '2026-12-04T15:00', end: '2026-12-04T16:00' }), /time zone/);
  assert.throws(() => eventBody({ title: 'x', start: '2026-12-04T16:00', end: '2026-12-04T15:00', timeZone: 'America/Chicago' }), /end after/);
  assert.throws(() => eventBody({ title: 'x', allDay: true, start: '2026-12-05', end: '2026-12-04' }), /before/);
  assert.deepEqual(eventBody({ title: 'Renamed' }, { partial: true }), { summary: 'Renamed' }); // an edit sends only what changed
});

/** A fake Google that records writes. */
function writer(status = 200) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', body: (() => { try { return JSON.parse(init.body); } catch { return null; } })() });
    if (String(url).includes('oauth2.googleapis.com/token')) return json({ access_token: 'at' });
    if (String(url).includes('/calendarList')) return json({ items: [
      { id: 'me@x.com', summary: 'Me', primary: true, accessRole: 'owner', selected: true },
      { id: 'fam', summary: 'Family', accessRole: 'reader', selected: true },
    ] });
    if ((init.method || 'GET') === 'DELETE') return { ok: status < 300, status: status < 300 ? 204 : status, json: async () => ({}) };
    return json({ id: 'new1', htmlLink: 'https://g/new1' }, status < 300, status);
  };
  f.calls = calls;
  return f;
}
const ownCtx = () => ctxFor([{ id: 'a1', email: 'me@x.com', color: 'sky', token_cipher: seal('r'.repeat(30)) }]);

test('add, change and delete an event on your own account', async () => {
  const f = writer();
  const made = await createEvent(ownCtx(), { accountId: 'a1', calendarId: 'me@x.com', title: 'Dentist', start: '2026-12-04T15:00', end: '2026-12-04T16:00', timeZone: 'America/Chicago' }, { f });
  assert.equal(made.id, 'new1');
  const post = f.calls.find((c) => c.method === 'POST' && c.url.includes('/events'));
  assert.match(post.url, /calendars\/me%40x\.com\/events$/);
  assert.equal(post.body.summary, 'Dentist');
  await changeEvent(ownCtx(), { accountId: 'a1', calendarId: 'me@x.com', eventId: 'abc123', title: 'Dentist (moved)' }, { f });
  assert.ok(f.calls.some((c) => c.method === 'PATCH' && /events\/abc123$/.test(c.url) && c.body.summary === 'Dentist (moved)'));
  await deleteEvent(ownCtx(), { accountId: 'a1', calendarId: 'me@x.com', eventId: 'abc123' }, { f });
  assert.ok(f.calls.some((c) => c.method === 'DELETE'));
  await assert.rejects(changeEvent(ownCtx(), { accountId: 'a1', calendarId: 'me@x.com', eventId: 'abc123' }, { f }), /Nothing to change/);
  await assert.rejects(deleteEvent(ownCtx(), { accountId: 'a1', calendarId: '../x', eventId: 'abc' }, { f }), /can’t be found/);
});

test('someone else\'s account can\'t be written to, and Google refusing is explained', async () => {
  const nobody = { person: { uid: UID }, as: (fn) => fn(() => Promise.resolve([])) };
  await assert.rejects(createEvent(nobody, { accountId: 'zz', calendarId: 'c', title: 'x', allDay: true, start: '2026-12-04' }, { f: writer() }), /isn’t yours/);
  await assert.rejects(createEvent(ownCtx(), { accountId: 'a1', calendarId: 'fam', title: 'x', allDay: true, start: '2026-12-04' }, { f: writer(403) }), /won’t let/);
});

test('only calendars you can write to are offered', async () => {
  const out = await writableCalendars(ownCtx(), { f: writer() });
  assert.deepEqual(out[0].calendars.map((c) => c.id), ['me@x.com']);
});

import { syncEvents } from './googleCalendar.mjs';

test('sync adds new, updates known, removes what the app dropped, and only its own', async () => {
  const f = writer();
  const g = f;
  const wrapped = async (url, init = {}) => {
    if (String(url).includes('privateExtendedProperty')) {
      f.calls.push({ url: String(url), method: 'GET', body: null });
      return json({ items: [{ id: 'gone0000' }] });
    }
    return g(url, init);
  };
  wrapped.calls = f.calls;
  const out = await syncEvents(ownCtx(), { accountId: 'a1', calendarId: 'me@x.com', source: 'wander:t1', events: [
    { key: 'leg-1', title: 'Flight', start: '2026-12-04T15:00', end: '2026-12-04T09:00', timeZone: 'America/Chicago', endTimeZone: 'Europe/London' },
    { key: 'stay-1', title: 'Hotel', allDay: true, start: '2026-12-04', end: '2026-12-08' },
  ] }, { f: wrapped });
  assert.equal(out.added, 2);
  assert.equal(out.removed, 1);
  assert.ok(f.calls.some((c) => c.method === 'DELETE' && /gone0000$/.test(c.url)));
  const posts = f.calls.filter((c) => c.method === 'POST' && /\/events$/.test(c.url));
  assert.equal(posts.length, 2);
  assert.match(posts[0].body.id, /^[0-9a-f]{40}$/);
  assert.equal(posts[0].body.extendedProperties.private.hiveSource, 'wander:t1');
  await assert.rejects(syncEvents(ownCtx(), { accountId: 'a1', calendarId: 'c', source: 'BAD SOURCE', events: [] }, { f }), /source/);
});
