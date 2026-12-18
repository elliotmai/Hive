import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoteError, changeNote, cleanLabels, createNote, load, noteFields } from './hiveNotes.mjs';

const ctxFor = (rows = [], person = { uid: 'u1', name: 'Eli' }) => {
  const calls = [];
  const tx = (strings, ...v) => { calls.push({ sql: strings.join('?').replace(/\s+/g, ' '), v }); return Promise.resolve(calls.at(-1).sql.startsWith('select') ? rows : [{ id: 'new' }]); };
  return { person, calls, as: (fn) => fn(tx) };
};

test('labels are tidied', () => {
  assert.deepEqual(cleanLabels('#Farm, farm ,  Kitchen,,'), ['farm', 'kitchen']);
  assert.deepEqual(cleanLabels(['a', 'A', '#b']), ['a', 'b']);
  assert.equal(cleanLabels(Array.from({ length: 20 }, (_, i) => `l${i}`)).length, 12);
});

test('a note needs a title or a body', () => {
  assert.throws(() => noteFields({ title: ' ', body: '' }), NoteError);
  assert.deepEqual(noteFields({ body: 'hi', pinned: 1 }), { title: '', body: 'hi', pinned: true });
  assert.deepEqual(noteFields({ shared: true }, { partial: true }), { shared: true });
});

test('creating a note sends its fields', async () => {
  const ctx = ctxFor();
  const out = await createNote(ctx, { title: 'Gate', body: '1234', labels: 'farm', shared: true });
  assert.equal(out.id, 'new');
  const q = ctx.calls.at(-1);
  assert.match(q.sql, /insert into notes.items/);
  assert.deepEqual(q.v, ['Gate', '1234', ['farm'], false, true, null]);
});

test('changing a note keeps what is not given, and refuses to empty it', async () => {
  const ctx = ctxFor([{ id: 'n1', title: 'T', body: 'B' }]);
  await changeNote(ctx, { id: 'n1', pinned: true });
  assert.match(ctx.calls.at(-1).sql, /update notes.items/);
  await assert.rejects(changeNote(ctxFor([{ id: 'n1', title: 'T', body: 'B' }]), { id: 'n1', title: '', body: '' }), /can’t be empty/);
  await assert.rejects(changeNote(ctxFor([]), { id: 'zz', title: 'x' }), /gone/);
});

test('the household sees only what each member shares, read as them', async () => {
  const mine = ctxFor([{ id: 'a', title: 'mine' }]);
  const theirs = ctxFor([{ id: 'b', title: 'theirs' }], { uid: 'u2', name: 'Mom' });
  const out = await load(mine, { household: true }, {
    members: async () => [{ id: 'u1', name: 'Eli' }, { id: 'u2', name: 'Mom', email: 'm@x.com' }],
    contextOf: () => theirs,
  });
  assert.deepEqual(out.notes.map((n) => [n.title, n.mine, n.owner]), [['mine', true, 'Eli'], ['theirs', false, 'Mom']]);
  assert.match(theirs.calls[0].sql, /where shared and not archived/);
});

test('moving a note on the board keeps its place in the list', async () => {
  const ctx = ctxFor();
  await changeNote(ctx, { id: 'n1', x: 120.6, y: 40 });
  assert.equal(ctx.calls.length, 1);
  assert.match(ctx.calls[0].sql, /set board_x = \?, board_y = \? where id/);
  assert.doesNotMatch(ctx.calls[0].sql, /updated_at/);
  assert.deepEqual(ctx.calls[0].v, [121, 40, 'n1']);
  await assert.rejects(changeNote(ctxFor(), { id: 'n1', x: 'left' }), /isn’t a number/);
});

test('tidy and undo move many notes at once; null puts a note back in the grid', async () => {
  const ctx = ctxFor();
  const out = await changeNote(ctx, { moves: [{ id: 'a', x: null, y: null }, { id: 'b', x: 5, y: 99999 }] });
  assert.deepEqual(out, { ok: true, moved: 2 });
  assert.deepEqual(ctx.calls.map((c) => c.v), [[null, null, 'a'], [5, 20000, 'b']]);
  await assert.rejects(changeNote(ctxFor(), { moves: [{ x: 1, y: 1 }] }), /Which note/);
});

test('paper color is one of five, or none', () => {
  assert.deepEqual(noteFields({ color: 'mint' }, { partial: true }), { color: 'mint' });
  assert.deepEqual(noteFields({ color: '' }, { partial: true }), { color: null });
  assert.throws(() => noteFields({ color: 'gold' }, { partial: true }), /paper colors/);
});
