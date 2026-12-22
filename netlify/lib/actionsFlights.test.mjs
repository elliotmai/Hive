import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actions, commitFlight, findWatch } from './actions/flights.mjs';
import { ACTION_TOOLS } from './actions/index.mjs';

const tool = (n) => actions.find((a) => a.name === n);
const ID = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const watch = (o) => ({
  id: ID(1), name: 'Airshows', from_airports: ['DFW'], to_airports: ['FTW'], airlines: [], who: [], interests: '',
  max_price: 300, min_nights: 2, max_nights: 4, days_ahead: 60, watch: true, archived: false, created_at: '2026-12-01T00:00:00Z', ...o,
});

// A context whose database answers the flight queries with the rows given. Tagged
// templates are queries; a bare call (tx(row) inside a template) is a helper fragment.
function fakeCtx({ watches = [], sightings = [], log = [] } = {}) {
  const tx = (s, ...v) => {
    if (!Array.isArray(s)) return { fragment: s };
    const q = s.join('?');
    log.push({ q, v });
    if (q.includes('from flights.watches')) return watches;
    if (q.includes('from flights.sightings')) return sightings;
    if (q.includes('from flights.scans') || q.includes('from flights.usage')) return [];
    return [{ id: ID(9) }];
  };
  return {
    person: { uid: 'u1', name: 'Eli' },
    tz: 'America/Chicago',
    now: () => Date.parse('2026-12-22T12:00:00Z'),
    as: async (fn) => fn(tx),
    log,
  };
}

const TWO = [watch({ id: ID(1), name: 'Airshows' }), watch({ id: ID(2), name: 'Beach weekend', from_airports: ['AUS'], to_airports: [], interests: 'surf', watch: false })];

test('flight_watches lists each watch in plain lines and counts the new chances', async () => {
  const sightings = [{ id: ID(5), watch_id: ID(1), status: 'new' }, { id: ID(6), watch_id: ID(1), status: 'saved' }];
  const out = await tool('flight_watches').run(fakeCtx({ watches: TWO, sightings }), {});
  assert.equal(typeof out, 'string');
  assert.match(out, /Airshows: DFW → FTW/);
  assert.match(out, /under \$300/);
  assert.match(out, /2–4 nights/);
  assert.match(out, /on/);
  assert.match(out, /Beach weekend: AUS → anywhere, looking for surf/);
  assert.match(out, /off/);
  assert.match(out, new RegExp(`id ${ID(1)}`));
  assert.match(out, /1 new chance/);
});

test('flight_watches says so when there are no watches', async () => {
  assert.equal(await tool('flight_watches').run(fakeCtx(), {}), 'No flight watches yet.');
});

test('flight_add_watch drafts a watch with the cleaned fields and never books', async () => {
  const out = await tool('flight_add_watch').prepare(fakeCtx(), {
    name: '  Airshows ', from_airports: 'DFW', to_airports: ['FTW'], max_price: 300, min_nights: 2, max_nights: 3,
  });
  assert.equal(out.error, undefined);
  assert.equal(out.plan.kind, 'flight-write');
  assert.equal(out.plan.what, 'add');
  assert.equal(out.plan.fields.name, 'Airshows');
  assert.deepEqual(out.plan.fields.from_airports, ['DFW']);
  assert.deepEqual(out.plan.fields.to_airports, ['FTW']);
  assert.equal(out.plan.fields.max_price, 300);
  assert.equal(out.plan.fields.days_ahead, 60);
  assert.match(out.summary, /Airshows/);
  assert.match(tool('flight_add_watch').description, /never book|does not book|not book/i);
});

test('flight_add_watch refuses a watch with no airport to fly from, and one with nowhere to look', async () => {
  assert.match((await tool('flight_add_watch').prepare(fakeCtx(), { name: 'x', to_airports: 'FTW' })).error, /airport you fly from/);
  assert.match((await tool('flight_add_watch').prepare(fakeCtx(), { name: 'x', from_airports: 'DFW' })).error, /Say where to look/);
  assert.match((await tool('flight_add_watch').prepare(fakeCtx(), { from_airports: 'DFW', to_airports: 'FTW' })).error, /Name this watch/);
});

test('findWatch: the whole name wins, then a unique part, and a clash names the candidates', () => {
  const list = [watch({ id: ID(1), name: 'Fort Worth' }), watch({ id: ID(2), name: 'Fort Worth trips' }), watch({ id: ID(3), name: 'Airline sale' }), watch({ id: ID(4), name: 'Air shows' })];
  assert.equal(findWatch(list, { name: 'fort worth' }).watch.id, ID(1));
  assert.equal(findWatch(list, { name: 'trips' }).watch.id, ID(2));
  assert.match(findWatch(list, { name: 'air' }).error, /More than one flight watch matches "air": Airline sale, Air shows/);
  assert.match(findWatch(list, { name: 'Tahoe' }).error, /No flight watch called "Tahoe"/);
  assert.equal(findWatch(list, { id: ID(3) }).watch.name, 'Airline sale');
  assert.match(findWatch(list, { id: ID(8) }).error, /No flight watch of yours has that id/);
  assert.match(findWatch(list, {}).error, /Say which flight watch/);
});

test('flight_change_watch finds the watch by name and drafts only the fields given', async () => {
  const out = await tool('flight_change_watch').prepare(fakeCtx({ watches: TWO }), { name: 'airshow', max_price: 250, watch: false });
  assert.equal(out.plan.kind, 'flight-write');
  assert.equal(out.plan.what, 'change');
  assert.equal(out.plan.id, ID(1));
  assert.deepEqual(out.plan.fields, { max_price: 250, watch: false });
});

test('flight_change_watch can rename, archive, and find by id', async () => {
  const renamed = await tool('flight_change_watch').prepare(fakeCtx({ watches: TWO }), { name: 'Airshows', new_name: 'Airshows Texas', archived: true });
  assert.deepEqual(renamed.plan.fields, { name: 'Airshows Texas', archived: true });
  const byId = await tool('flight_change_watch').prepare(fakeCtx({ watches: TWO }), { id: ID(2), min_nights: 1 });
  assert.equal(byId.plan.id, ID(2));
});

test('flight_change_watch refuses an empty change, a bad value and an unknown watch', async () => {
  assert.match((await tool('flight_change_watch').prepare(fakeCtx({ watches: TWO }), { name: 'Airshows' })).error, /Nothing to change/);
  assert.match((await tool('flight_change_watch').prepare(fakeCtx({ watches: TWO }), { name: 'Airshows', max_price: -5 })).error, /Top price/);
  assert.match((await tool('flight_change_watch').prepare(fakeCtx({ watches: TWO }), { name: 'Tahoe', max_price: 5 })).error, /No flight watch called/);
});

test('flight_delete_watch drafts the removal by name, plainly', async () => {
  const out = await tool('flight_delete_watch').prepare(fakeCtx({ watches: TWO }), { name: 'Beach' });
  assert.equal(out.plan.what, 'delete');
  assert.equal(out.plan.id, ID(2));
  assert.match(out.summary, /Delete the flight watch "Beach weekend"/);
  assert.match(out.summary, /chances it found stay/);
});

test('flight_delete_watch with an ambiguous name deletes nothing', async () => {
  const out = await tool('flight_delete_watch').prepare(fakeCtx({ watches: [...TWO, watch({ id: ID(3), name: 'Beach trip' })] }), { name: 'Beach' });
  assert.match(out.error, /More than one flight watch matches/);
  assert.equal(out.plan, undefined);
});

test('the flight tools are registered for the Brain connector, with the draft note on writes', () => {
  const names = ['flight_watches', 'flight_add_watch', 'flight_change_watch', 'flight_delete_watch'];
  for (const n of names) assert.ok(ACTION_TOOLS.find((t) => t.name === n), n);
  const write = ACTION_TOOLS.find((t) => t.name === 'flight_add_watch');
  assert.match(write.description, /This is only a draft/);
  assert.equal(ACTION_TOOLS.find((t) => t.name === 'flight_watches').annotations.readOnlyHint, true);
});

test('commitFlight saves each kind of draft as the person, and refuses anything else', async () => {
  const log = [];
  const ctx = fakeCtx({ log });
  assert.equal(await commitFlight(ctx, { kind: 'flight-write', what: 'delete', id: ID(2), done: 'Deleted "Beach weekend".' }, 'k'), 'Deleted "Beach weekend".');
  assert.ok(log.some((l) => /delete from flights\.watches/.test(l.q)));

  log.length = 0;
  const added = { kind: 'flight-write', what: 'add', fields: { name: 'Airshows', from_airports: ['DFW'], to_airports: ['FTW'], airlines: [], who: [], interests: '', max_price: 300, min_nights: 2, max_nights: 4, days_ahead: 60, watch: true, archived: false }, done: 'Added "Airshows".' };
  assert.equal(await commitFlight(ctx, added, 'k'), 'Added "Airshows".');
  assert.ok(log.some((l) => /insert into flights\.watches/.test(l.q)));

  await assert.rejects(() => commitFlight(ctx, { kind: 'flight-write', what: 'nope' }, 'k'), /does not do/);
});
