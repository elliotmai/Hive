import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FolksError, change, claimPing, create, fieldsFor, load, remove } from './hiveFolks.mjs';

const P1 = '11111111-1111-4111-8111-111111111111';
const ctxFor = (rows = [], person = { uid: 'u1' }) => {
  const calls = [];
  // Called as a template it is a query; called with a name or a row it is postgres.js's helper.
  const tx = (a, ...v) => {
    if (Array.isArray(a) && a.raw) {
      const sql = a.join('?').replace(/\s+/g, ' ');
      calls.push({ sql, v });
      return Promise.resolve(sql.startsWith('select') || sql.startsWith('update') ? rows : [{ id: 'new', key: 'k' }]);
    }
    return { helper: a };
  };
  return { person, calls, as: (fn) => fn(tx) };
};

test('a person needs a name; reach-out rhythm is bounded', () => {
  assert.throws(() => fieldsFor('person', { name: '  ' }), /Add a name/);
  assert.throws(() => fieldsFor('person', { name: 'A', reach_every_days: 3 }), /whole number/);
  assert.deepEqual(fieldsFor('person', { name: ' Mark ', reach_every_days: '60' }), {
    name: 'Mark', relationship: '', reach_every_days: 60, last_talked: null, archived: false,
  });
});

test('dates must exist on the calendar and default to birthdays', () => {
  const row = fieldsFor('date', { person_id: P1, month: 2, day: 29 });
  assert.equal(row.kind, 'birthday');
  assert.throws(() => fieldsFor('date', { person_id: P1, month: 2, day: 30 }), /calendar/);
  assert.throws(() => fieldsFor('date', { person_id: 'nope', month: 1, day: 1 }), /Which person/);
});

test('gifts: price tidied, given ones get a year, a bad status is refused', () => {
  const g = fieldsFor('gift', { person_id: P1, title: 'Boots', price: '49.999', status: 'given' });
  assert.equal(g.price, 50);
  assert.equal(g.year, new Date().getUTCFullYear());
  assert.throws(() => fieldsFor('gift', { person_id: P1, title: 'x', status: 'stolen' }), /status/);
});

test('a change keeps only what is given and can never move a row to another person', () => {
  assert.deepEqual(fieldsFor('note', { body: 'new job', person_id: P1 }, { partial: true }), { body: 'new job' });
  assert.throws(() => fieldsFor('note', {}, { partial: true }), /Nothing to change/);
});

test('create checks the person is yours, then inserts', async () => {
  const ctx = ctxFor([{ id: P1 }]);
  const out = await create(ctx, { what: 'note', person_id: P1, body: 'Dog is sick' });
  assert.equal(out.id, 'new');
  assert.match(ctx.calls[0].sql, /select id from folks.people where id/);
  assert.match(ctx.calls[1].sql, /^insert into folks\.\? \? returning id/);
  await assert.rejects(create(ctxFor([]), { what: 'note', person_id: P1, body: 'x' }), /gone/);
});

test('change and remove name their table from a fixed list', async () => {
  const ctx = ctxFor([{ id: P1 }]);
  await change(ctx, { what: 'person', id: P1, last_talked: '2026-12-06' });
  assert.match(ctx.calls.at(-1).sql, /update folks\.people set \?, updated_at = now\(\)/);
  await remove(ctx, { what: 'gift', id: P1 });
  assert.match(ctx.calls.at(-1).sql, /delete from folks\.\? where id/);
  await assert.rejects(remove(ctx, { what: 'users; drop', id: P1 }), FolksError);
  await assert.rejects(change(ctxFor([]), { what: 'person', id: P1, name: 'x' }), /gone/);
});

test('load reads the four lists as you, and a reminder is claimed once', async () => {
  const ctx = ctxFor([{ id: 'r' }]);
  const out = await load(ctx);
  assert.deepEqual(Object.keys(out), ['people', 'dates', 'notes', 'gifts']);
  assert.equal(ctx.calls.length, 4);
  assert.equal(await claimPing(ctxFor(), 'date:1'), true);
});
