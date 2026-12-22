import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actions, commitAuction, findWatch } from './actions/auctions.mjs';
import { ACTION_TOOLS } from './actions/index.mjs';

const tool = (n) => actions.find((a) => a.name === n);
const ID = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const watch = (o) => ({ id: ID(1), want: 'a small touchscreen for an esp32 project', sites: [], filters: {}, watch: true, archived: false, ...o });

function fakeCtx({ watches = [], lots = [], log = [] } = {}) {
  const tx = (s, ...v) => {
    if (!Array.isArray(s)) return { fragment: s };
    const q = s.join('?');
    log.push({ q, v });
    if (q.includes('from auctions.watches')) return watches;
    if (q.includes('from auctions.matches m join')) return lots;
    if (q.includes('from auctions.scans')) return [];
    return [{ id: ID(9) }];
  };
  return { person: { uid: 'u1' }, now: () => Date.parse('2026-12-22T21:00:00Z'), as: async (fn) => fn(tx), log };
}

test('auction_watches lists watches and the soonest-closing lots with why they fit', async () => {
  const lots = [{ id: ID(5), site: 'nellis', title: 'Hosyond 3.5" ESP32 Touch Display', url: 'https://www.nellisauction.com/p/x/1', price: 18.93, price_kind: 'retail', place: 'Katy, TX', closes_at: '2026-12-22T23:00:00Z', why: 'A touch display made for ESP32.' }];
  const out = await tool('auction_watches').run(fakeCtx({ watches: [watch()], lots }), {});
  assert.match(out, /a small touchscreen for an esp32 project" on every site · on · id /);
  assert.match(out, /Nellis: Hosyond 3\.5" ESP32 Touch Display · \$18\.93 retail · Katy, TX · closes in 2h 00m · A touch display made for ESP32\./);
});
test('auction_add_watch drafts the watch in words, with filters cleaned', async () => {
  const out = await tool('auction_add_watch').prepare(fakeCtx(), { want: 'a pressure washer', sites: ['nellis'], filters: { nellis: { price: 100, junk: 1 } } });
  assert.equal(out.plan.kind, 'auction-write');
  assert.deepEqual(out.plan.fields.filters, { nellis: { price: 100 } });
  assert.match(out.summary, /never bids or buys/);
});
test('auction_add_watch refuses an unknown site and empty words', async () => {
  assert.match((await tool('auction_add_watch').prepare(fakeCtx(), { want: 'tractor', sites: ['ebay'] })).error, /doesn’t know the site/);
  assert.match((await tool('auction_add_watch').prepare(fakeCtx(), { want: ' ' })).error, /Say what you want/);
});
test('changing and deleting find the watch by its words; ambiguous words change nothing', async () => {
  const two = [watch({ id: ID(1), want: 'tractor under 20k' }), watch({ id: ID(2), want: 'tractor implements' })];
  assert.match(findWatch(two, { want: 'tractor' }).error, /More than one/);
  const out = await tool('auction_change_watch').prepare(fakeCtx({ watches: two }), { want: 'tractor under', watch: false });
  assert.equal(out.plan.id, ID(1));
  assert.deepEqual(out.plan.fields, { watch: false });
  const del = await tool('auction_delete_watch').prepare(fakeCtx({ watches: two }), { id: ID(2) });
  assert.equal(del.plan.what, 'delete');
});
test('the tools are registered for the Brain connector, writes carry the draft note', () => {
  for (const n of ['auction_watches', 'auction_add_watch', 'auction_change_watch', 'auction_delete_watch']) assert.ok(ACTION_TOOLS.find((t) => t.name === n), n);
  assert.match(ACTION_TOOLS.find((t) => t.name === 'auction_add_watch').description, /This is only a draft/);
  assert.equal(ACTION_TOOLS.find((t) => t.name === 'auction_watches').annotations.readOnlyHint, true);
});
test('commitAuction saves each kind of draft as the person', async () => {
  const log = [];
  const ctx = fakeCtx({ log });
  assert.equal(await commitAuction(ctx, { what: 'delete', id: ID(2), done: 'Stopped.' }), 'Stopped.');
  assert.ok(log.some((l) => /delete from auctions\.watches/.test(l.q)));
  await commitAuction(ctx, { what: 'add', fields: { want: 'a tractor', sites: [], filters: {} }, done: 'Added.' });
  assert.ok(log.some((l) => /insert into auctions\.watches/.test(l.q)));
  await assert.rejects(commitAuction(ctx, { what: 'bid' }), /does not do/);
});
