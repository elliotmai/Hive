import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueLabel, groupTasks, guessProject, withProjects, parseTaskBatch, parseTaskLine, parseTaskSmart } from './tasksModel.js';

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

import { backlogGroups, boardTasks, columnsOf, eventText, filterTasks, listTasks, ownerChange, ownerName, pullChange, statusOf, swipeOf, dropChange } from './tasksModel.js';

const T = (o) => ({ id: o.id || Math.random().toString(36), title: 'x', done: false, mine: false, pool: false, ...o });

test('status falls back to done, then to do', () => {
  assert.equal(statusOf(T({ done: true })), 'done');
  assert.equal(statusOf(T({})), 'todo');
  assert.equal(statusOf(T({ status: 'doing' })), 'doing');
});

test('the board shows yours and the household’s, not another person’s private shared ones', () => {
  const ts = [T({ id: 'a', mine: true }), T({ id: 'b', pool: true }), T({ id: 'c' })];
  assert.deepEqual(boardTasks(ts).map((t) => t.id), ['a', 'b']);
});

test('filtering by project and by who', () => {
  const ts = [T({ id: 'a', mine: true, project_id: 'p1' }), T({ id: 'b', pool: true, project_id: 'p1' }), T({ id: 'c', pool: true, assignee_id: 'k', project_id: 'p2' }), T({ id: 'd', mine: true })];
  assert.deepEqual(filterTasks(ts, { project: 'p1' }).map((t) => t.id), ['a', 'b']);
  assert.deepEqual(filterTasks(ts, { project: 'none' }).map((t) => t.id), ['d']);
  assert.deepEqual(filterTasks(ts, { who: 'mine' }).map((t) => t.id), ['a', 'd']);
  assert.deepEqual(filterTasks(ts, { who: 'household' }).map((t) => t.id), ['b']);
});

test('columns sort by due day, and done by newest', () => {
  const cols = columnsOf([T({ id: 'b', title: 'B', status: 'doing', due: '2026-12-30' }), T({ id: 'a', title: 'A', status: 'doing', due: '2026-12-24' }),
    T({ id: 'x', status: 'done', done: true, done_at: '2026-12-01' }), T({ id: 'y', status: 'done', done: true, done_at: '2026-12-02' })]);
  assert.deepEqual(cols.find((c) => c.key === 'doing').tasks.map((t) => t.id), ['a', 'b']);
  assert.deepEqual(cols.find((c) => c.key === 'done').tasks.map((t) => t.id), ['y', 'x']);
});

test('backlog groups follow the projects, with no project last', () => {
  const projects = [{ id: 'p1', name: 'Home' }, { id: 'p2', name: 'Farm' }];
  const g = backlogGroups([T({ id: 'a', status: 'backlog', project_id: 'p2' }), T({ id: 'b', status: 'backlog' }), T({ id: 'c', status: 'todo', project_id: 'p1' })], projects);
  assert.deepEqual(g.map((x) => [x.key, x.tasks.length]), [['p2', 1], ['none', 1]]);
});

test('pulling takes it to you and to do; owner choices map to the API', () => {
  assert.deepEqual(pullChange(T({ status: 'backlog' })), { owner: 'me', status: 'todo' });
  assert.deepEqual(pullChange(T({ status: 'doing' })), { owner: 'me', status: 'doing' });
  assert.deepEqual(ownerChange(T({}), 'backlog'), { owner: 'household', status: 'backlog' });
  assert.deepEqual(ownerChange(T({}), 'k1'), { owner: 'k1' });
});

test('owner names and the list filter', () => {
  const members = [{ id: 'k', name: 'Katy' }];
  assert.equal(ownerName(T({ mine: true }), 'e', members), 'You');
  assert.equal(ownerName(T({ pool: true }), 'e', members), 'Household');
  assert.equal(ownerName(T({ pool: true, assignee_id: 'k' }), 'e', members), 'Katy');
  const ts = [T({ id: 'a', pool: true }), T({ id: 'b', pool: true, assignee_id: 'k' }), T({ id: 'c', mine: true })];
  assert.deepEqual(listTasks(ts, false).map((t) => t.id), ['a', 'c']);
  assert.deepEqual(listTasks(ts, true).map((t) => t.id), ['a', 'b', 'c']);
});

test('activity lines read as sentences', () => {
  const nameOf = (id) => ({ k: 'Katy', e: 'Eli' }[id] || 'Someone');
  assert.equal(eventText({ who: 'k', kind: 'status', detail: 'doing' }, nameOf), 'Katy moved it to Doing');
  assert.equal(eventText({ who: 'e', kind: 'owner', detail: 'k' }, nameOf), 'Eli gave it to Katy');
  assert.equal(eventText({ who: 'e', kind: 'owner', detail: 'household' }, nameOf), 'Eli gave it to the household');
});

test('swiping right moves a task on: pull, start, finish; nothing past done', () => {
  const free = { id: 'a', title: 'A', status: 'backlog', pool: true, assignee_id: null };
  assert.deepEqual(swipeOf(free, 'right').change, { owner: 'me', status: 'todo' });
  assert.deepEqual(swipeOf({ id: 'b', title: 'B', status: 'todo', mine: true }, 'right').change, { status: 'doing' });
  assert.deepEqual(swipeOf({ id: 'c', title: 'C', status: 'doing', mine: true }, 'right').change, { status: 'done' });
  assert.equal(swipeOf({ id: 'd', title: 'D', status: 'done', done: true, mine: true }, 'right'), null);
});

test('swiping left steps a task back; a to-do goes back to the backlog', () => {
  assert.deepEqual(swipeOf({ id: 'c', title: 'C', status: 'doing', mine: true }, 'left').change, { status: 'todo' });
  assert.deepEqual(swipeOf({ id: 'b', title: 'B', status: 'todo', mine: true }, 'left').change, { owner: 'household', status: 'backlog' });
  assert.equal(swipeOf({ id: 'a', title: 'A', status: 'backlog', pool: true }, 'left'), null);
});

test('dropping on a status or a person sets the change; a free task also becomes yours', () => {
  const free = { id: 'a', title: 'A', status: 'backlog', pool: true, assignee_id: null };
  const mine = { id: 'b', title: 'B', status: 'todo', mine: true };
  assert.deepEqual(dropChange(free, 's:doing'), { status: 'doing', owner: 'me' });
  assert.deepEqual(dropChange(mine, 's:doing'), { status: 'doing' });
  assert.equal(dropChange(mine, 's:todo'), null);
  assert.deepEqual(dropChange(free, 'o:u2'), { owner: 'u2', status: 'todo' });
  assert.deepEqual(dropChange(mine, 'o:household'), { owner: 'household' });
  assert.deepEqual(dropChange(mine, 'o:backlog'), { owner: 'household', status: 'backlog' });
});

const PROJ = [{ id: 'f', name: 'Farm chores' }, { id: 'h', name: 'House' }, { id: 'k', name: 'Kitchen' }];

test('our own project guess needs exactly one clear match', () => {
  assert.equal(guessProject('clean the kitchen', PROJ), 'k');
  assert.equal(guessProject('fix farm fence', PROJ), 'f');
  assert.equal(guessProject('buy gas', PROJ), null);
  assert.equal(guessProject('farm kitchen party', PROJ), null); // two matches is no guess
});

test('withProjects fills a missing project but keeps one that is set', () => {
  const out = withProjects([{ title: 'wipe kitchen', due: null }, { title: 'wipe kitchen', due: null, project_id: 'h' }, { title: 'x', due: null }], [...PROJ, { id: 'z', name: 'Wipe', archived: true }]);
  assert.deepEqual(out.map((t) => t.project_id), ['k', 'h', undefined]);
});
