import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actions, commitTask } from './actions/tasks.mjs';

const tool = (n) => actions.find((a) => a.name === n);
// A context whose database answers every query with the rows given.
const ctxWith = (rows, log = []) => ({
  person: { uid: 'u1', name: 'Eli' },
  as: async (fn) => fn(Object.assign((s, ...v) => { log.push(s.join('?')); return rows; }, {})),
});
const row = (o) => ({ id: 'a1', title: 'Clean kitchen', notes: '', due: '2026-12-08', done: false, account_id: null, ...o });

test('task_add drafts with a due day and warns about a duplicate', async () => {
  const out = await tool('task_add').prepare(ctxWith([row()]), { title: 'clean kitchen', due: '2026-12-08' });
  assert.equal(out.plan.kind, 'task-write');
  assert.equal(out.plan.fields.due, '2026-12-08');
  assert.match(out.warnings[0], /already exists/);
});

test('task_add refuses an empty title and a bad day', async () => {
  assert.ok((await tool('task_add').prepare(ctxWith([]), { title: ' ' })).error);
  assert.ok((await tool('task_add').prepare(ctxWith([]), { title: 'x', due: 'tomorrow' })).error);
});

test('task_change finds by title and drafts done; many matches ask for the id', async () => {
  const one = await tool('task_change').prepare(ctxWith([row()]), { title: 'kitchen', done: true });
  assert.equal(one.plan.id, 'a1');
  assert.equal(one.plan.fields.done, true);
  const many = await tool('task_change').prepare(ctxWith([row(), row({ id: 'a2', title: 'Clean car' })]), { title: 'clean' });
  assert.match(many.error, /More than one/);
});

test('commitTask refuses an unknown draft', async () => {
  await assert.rejects(() => commitTask(ctxWith([]), { what: 'nope' }), /does not do/);
});
