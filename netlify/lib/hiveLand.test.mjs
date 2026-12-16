import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LandError, change, create, fieldsFor, jobPlaces, load, remove, sweep } from './hiveLand.mjs';

const ID = '11111111-1111-4111-8111-111111111111';
const ctxFor = (rows = []) => {
  const calls = [];
  const tx = (a, ...v) => {
    if (Array.isArray(a) && a.raw) {
      const sql = a.join('?').replace(/\s+/g, ' ').trim();
      calls.push({ sql, v });
      return Promise.resolve(sql.startsWith('select') || sql.startsWith('update') ? rows : [{ id: 'new' }]);
    }
    return { helper: a };
  };
  return { person: { uid: 'u1' }, calls, as: (fn) => fn(tx) };
};

test('a wish list needs a name and keeps only sane rules', () => {
  assert.throws(() => fieldsFor('search', { name: ' ' }), /Name this/);
  const row = fieldsFor('search', { name: 'Farm', criteria: [{ field: 'acres', op: 'min', value: '40', weight: 'must' }, { field: 'x', op: 'min', value: 1 }] });
  assert.deepEqual(row.criteria, [{ field: 'acres', op: 'min', value: 40, weight: 'must' }]);
});

test('a listing needs something to call it, and numbers are checked', () => {
  assert.throws(() => fieldsFor('listing', { acres: 5 }), /title, an address or a link/);
  assert.throws(() => fieldsFor('listing', { title: 'x', condition: 9 }), /Condition/);
  assert.throws(() => fieldsFor('listing', { title: 'x', url: 'javascript:alert(1)' }), /web link/);
  const row = fieldsFor('listing', { title: ' Hill farm ', acres: '62.456', price: '450000.4', barns: 2, has_water: 'true', fenced: '', flood: null });
  assert.equal(row.acres, 62.46);
  assert.equal(row.price, 450000);
  assert.equal(row.has_water, true);
  assert.equal(row.fenced, null);
  assert.equal(row.status, 'new');
});

test('a change keeps only what is given', () => {
  assert.deepEqual(fieldsFor('listing', { notes: 'toured Sat' }, { partial: true }), { notes: 'toured Sat' });
  assert.throws(() => fieldsFor('listing', {}, { partial: true }), /Nothing to change/);
});

test('anchors: label needed, coordinates bounded', () => {
  assert.throws(() => fieldsFor('anchor', { label: '' }), /Name this place/);
  assert.throws(() => fieldsFor('anchor', { label: 'Work', lat: 95 }), /Latitude/);
  assert.equal(fieldsFor('anchor', { label: 'Work', address: '1 Main St' }).kind, 'work');
});

test('load, create, change and remove go through the person', async () => {
  const ctx = ctxFor([]);
  assert.deepEqual(await load(ctx), { searches: [], anchors: [], listings: [], feeds: [], scan: null, gmail: 0, jobs: [] });
  assert.deepEqual(await create(ctxFor(), { what: 'listing', title: 'A' }), { id: 'new' });
  await assert.rejects(change(ctxFor([]), { what: 'listing', id: ID, notes: 'x' }), /gone/);
  await assert.rejects(change(ctxFor([]), { what: 'listing', id: 'nope', notes: 'x' }), /Which one/);
  const ctx2 = ctxFor([{ guessed: ['neighbors', 'flood'] }]);
  await change(ctx2, { what: 'listing', id: ID, neighbors: 3 });
  const upd = ctx2.calls.find((c) => c.sql.startsWith('update land.listings'));
  assert.deepEqual(upd.v.find(Array.isArray), ['flood']);
  const ctx3 = ctxFor();
  await remove(ctx3, { what: 'anchor', id: ID });
  assert.equal(ctx3.calls.length, 3);
  await assert.rejects(remove(ctx3, { what: 'x', id: ID }), LandError);
});

test('job places: roles you want near, remote ones dropped, and no Job Search means none', async () => {
  const rows = [{ id: 'a', company: 'Acme', title: 'Vet tech', location: 'Stroud, OK', stage: 'interested' }, { id: 'b', company: 'Z', title: 'Dev', location: ' Remote ', stage: 'applied' }];
  const out = await jobPlaces({ as: async () => rows });
  assert.deepEqual(out.map((r) => r.id), ['a']);
  assert.deepEqual(await jobPlaces({ as: async () => { throw new Error('schema "jobs" does not exist'); } }), []);
});

test('sweep passes new found places that miss a must in every list, and leaves the rest', async () => {
  const lists = [{ criteria: [{ field: 'price', op: 'max', value: 800000, weight: 'must' }, { field: 'location', op: 'in', value: ['TX, OK'], weight: 'must' }] }];
  const listings = [
    { id: 'a', status: 'new', source: 'link', price: 14990000, state: 'NC', address: 'Peachland, NC 28133', notes: '' },
    { id: 'b', status: 'new', source: 'link', price: 530000, state: 'TX', address: 'De Kalb, TX 75559', notes: '' },
    { id: 'c', status: 'new', source: 'link', price: null, state: '', address: '', notes: '' },
  ];
  const updated = [];
  const tx = (a, ...v) => {
    const sql = a.join('?').replace(/\s+/g, ' ').trim();
    if (sql.startsWith('select criteria')) return Promise.resolve(lists);
    if (sql.startsWith('select *')) return Promise.resolve(listings);
    if (sql.startsWith('update')) { updated.push({ sql, v }); return Promise.resolve([]); }
    return Promise.resolve([]);
  };
  const n = await sweep({ as: (fn) => fn(tx) });
  assert.equal(n, 1);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].v[1], 'a');
  assert.match(updated[0].v[0], /^Passed automatically: it misses/);
});
