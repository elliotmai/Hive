import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueLabel, groupTasks, parseTaskLine, parseTaskSmart } from './tasksModel.js';

const NOW = new Date(2026, 11, 4, 10, 0); // Friday Dec 4

test('a day word in a typed task becomes its due date', () => {
  assert.deepEqual(parseTaskLine('buy hay tomorrow', NOW), { title: 'buy hay', due: '2026-12-05' });
  assert.deepEqual(parseTaskLine('call the vet', NOW), { title: 'call the vet', due: null });
  assert.equal(parseTaskLine('renew tags Dec 20', NOW).due, '2026-12-20');
  assert.deepEqual(parseTaskLine('   ', NOW), { title: '', due: null });
});

test('due dates read plainly', () => {
  assert.equal(dueLabel('2026-12-04', '2026-12-04'), 'Today');
  assert.equal(dueLabel('2026-12-05', '2026-12-04'), 'Tomorrow');
  assert.equal(dueLabel('2026-12-01', '2026-12-04'), '3 days late');
  assert.equal(dueLabel('2026-12-20', '2026-12-04'), 'Dec 20');
  assert.equal(dueLabel(null, '2026-12-04'), '');
});

test('tasks group by when they are due, finished last', () => {
  const t = (id, due, done = false) => ({ id, title: id, due, done, done_at: done ? '2026-12-03T10:00:00Z' : null });
  const groups = groupTasks([t('a', '2026-12-01'), t('b', '2026-12-04'), t('c', '2026-12-08'), t('d', '2026-12-30'), t('e', null), t('f', '2026-12-04', true)], '2026-12-04');
  assert.deepEqual(groups.map((g) => g.key), ['late', 'today', 'soon', 'later', 'none', 'done']);
  assert.deepEqual(groups.find((g) => g.key === 'done').tasks.map((x) => x.id), ['f']);
});

test('smart add understands relative days and keeps a time in the name', () => {
  assert.deepEqual(parseTaskSmart('pay vet in 3 days', NOW), { title: 'pay vet', due: '2026-12-07', found: [new Date(2026, 11, 7).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })] });
  assert.equal(parseTaskSmart('order feed next week', NOW).due, '2026-12-07');
  assert.equal(parseTaskSmart('clean tack this weekend', NOW).due, '2026-12-05');
  assert.equal(parseTaskSmart('call Dad tomorrow at 3pm', NOW).title, 'call Dad at 3 PM');
  assert.deepEqual(parseTaskSmart('call the vet', NOW), { title: 'call the vet', due: null, found: [] });
  assert.equal(parseTaskSmart('in two weeks renew tags', NOW).due, '2026-12-18');
});
