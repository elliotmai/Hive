import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueLabel, groupTasks, parseTaskBatch, parseTaskLine, parseTaskSmart } from './tasksModel.js';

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

test('smart add makes one task per item under each day label', () => {
  const r = parseTaskBatch('today: Walmart, gas, CVS, fix chicken water, mount coop heater\nMonday: Mow, clean house', NOW);
  assert.deepEqual(r.map((t) => [t.title, t.due]), [['Walmart', '2026-12-04'], ['gas', '2026-12-04'], ['CVS', '2026-12-04'], ['fix chicken water', '2026-12-04'], ['mount coop heater', '2026-12-04'], ['Mow', '2026-12-07'], ['clean house', '2026-12-07']]);
  assert.deepEqual(parseTaskBatch('today: a, b; tomorrow: c', NOW).map((t) => t.due), ['2026-12-04', '2026-12-04', '2026-12-05']);
  assert.deepEqual(parseTaskBatch('Monday: mow, call Dad tomorrow', NOW).map((t) => t.due), ['2026-12-07', '2026-12-05']);
  assert.deepEqual(parseTaskBatch('buy hay tomorrow', NOW).map((t) => [t.title, t.due]), [['buy hay', '2026-12-05']]);
  assert.deepEqual(parseTaskBatch('re: the vet', NOW).map((t) => t.title), ['re: the vet']);
  assert.equal(parseTaskBatch('  \n ', NOW).length, 0);
});

test('the deck holds my open tasks due by next week, most urgent first, minus the ones dealt with', async () => {
  const { deckOf, nextDay } = await import('./tasksModel.js');
  const t = (id, due, extra = {}) => ({ id, title: id, due, done: false, mine: true, ...extra });
  const tasks = [t('none', null), t('soon', '2026-12-08'), t('far', '2026-12-30'), t('late', '2026-12-01'), t('today', '2026-12-04'),
    t('theirs', '2026-12-04', { mine: false }), t('finished', '2026-12-04', { done: true })];
  const d = deckOf(tasks, '2026-12-04');
  assert.deepEqual(d.cards.map((x) => x.id), ['late', 'today', 'soon', 'none']);
  assert.deepEqual([d.at, d.of, d.farOff], [1, 4, 1]);
  const after = deckOf(tasks, '2026-12-04', new Set(['late', 'finished']));
  assert.deepEqual(after.cards.map((x) => x.id), ['today', 'soon', 'none']);
  assert.deepEqual([after.at, after.of], [3, 5]);
  assert.equal(nextDay('2026-12-31'), '2027-01-01');
});
