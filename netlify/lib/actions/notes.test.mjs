import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actions, commitNote } from './notes.mjs';

const rows = [
  { id: 'n1', title: 'Grocery list', body: '- [ ] milk\n- [x] eggs', labels: ['home'], pinned: false, archived: false, shared: false },
  { id: 'n2', title: 'Gate', body: 'code 4417', labels: ['farm'], pinned: true, archived: false, shared: false },
];
const ctx = { person: { name: 'T' }, as: async () => rows };
const by = (n) => actions.find((a) => a.name === n);

test('note_list finds by words and label', async () => {
  assert.match(await by('note_list').run(ctx, { search: 'gate' }), /code 4417/);
  assert.match(await by('note_list').run(ctx, { label: 'home' }), /Grocery list/);
  assert.equal(await by('note_list').run(ctx, { search: 'zzz' }), 'No notes match.');
});

test('note_change drafts, never writes, and find errors are clear', async () => {
  const d = await by('note_change').prepare(ctx, { title: 'grocery', body: '- [x] milk\n- [x] eggs' });
  assert.equal(d.plan.kind, 'note-write');
  assert.match(d.summary, /Grocery list/);
  assert.match((await by('note_change').prepare(ctx, { title: 'nothing here', pinned: true })).error, /No note matches/);
  assert.equal((await by('note_change').prepare(ctx, { id: 'n2', delete: true })).plan.what, 'delete');
});

test('note_add needs something to write and rejects unknown commits', async () => {
  assert.ok((await by('note_add').prepare(ctx, {})).error);
  assert.equal((await by('note_add').prepare(ctx, { title: 'Hay', labels: ['#farm'] })).plan.fields.labels[0], 'farm');
  await assert.rejects(commitNote(ctx, { what: 'zap' }));
});
