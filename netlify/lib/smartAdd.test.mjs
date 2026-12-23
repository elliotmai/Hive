import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SmartUnavailable, pickOption, smartItems, tidyItems } from './smartAdd.mjs';

const fake = (input) => ({ messages: { create: async (args) => { fake.last = args; return { content: [{ type: 'tool_use', input }] }; } } });

test('tasks come back tidy, with bad dates dropped', () => {
  assert.deepEqual(tidyItems('tasks', { items: [{ title: '  Walmart ', due: '2026-12-15' }, { title: 'gas', due: '2026-02-31' }, { title: '', due: null }, null] }), [{ title: 'Walmart', due: '2026-12-15', project_id: null }, { title: 'gas', due: null, project_id: null }]);
});

test('notes come back tidy', () => {
  assert.deepEqual(tidyItems('notes', { items: [{ title: 'Gate', body: '4417', labels: ['#Farm', 'farm', ''], pinned: 1, shared: true }] }), [{ title: 'Gate', body: '4417', labels: ['farm'], pinned: false, shared: true }]);
});

test('asks Claude with today and returns the items', async () => {
  const items = await smartItems('tasks', 'today: a, b', '2026-12-15', { claude: fake({ items: [{ title: 'a', due: '2026-12-15' }, { title: 'b', due: '2026-12-15' }] }) });
  assert.equal(items.length, 2);
  assert.match(fake.last.system, /Tuesday, 2026-12-15/);
  assert.equal(fake.last.tool_choice.name, 'add_tasks');
});

test('says unavailable instead of guessing', async () => {
  await assert.rejects(smartItems('tasks', 'x', 'nope', { claude: fake({ items: [] }) }), SmartUnavailable);
  await assert.rejects(smartItems('tasks', 'x', '2026-12-15', { claude: fake({ items: [] }) }), SmartUnavailable);
  await assert.rejects(smartItems('tasks', 'x', '2026-12-15', { claude: { messages: { create: async () => { throw new Error('boom'); } } } }), SmartUnavailable);
  await assert.rejects(smartItems('events', 'x', '2026-12-15', { claude: fake({}) }), SmartUnavailable);
});

test('the same task twice on the same day is one task', () => {
  assert.deepEqual(tidyItems('tasks', { items: [{ title: 'Gas', due: '2026-12-16' }, { title: 'gas', due: '2026-12-16' }, { title: 'gas', due: '2026-12-17' }] }).map((x) => x.due), ['2026-12-16', '2026-12-17']);
});

const PROJECTS = [{ id: 'p-farm', name: 'Farm' }, { id: 'p-home', name: 'House' }];

test('a task is sorted into the project Claude names, never one it made up', async () => {
  const items = await smartItems('tasks', 'fix chicken water, mop', '2026-12-15', { projects: PROJECTS, claude: fake({ items: [{ title: 'fix chicken water', due: null, project: 'farm' }, { title: 'mop', due: null, project: 'Garage' }] }) });
  assert.deepEqual(items.map((x) => x.project_id), ['p-farm', null]);
  assert.match(fake.last.system, /Projects: Farm; House/);
});

test('without projects the prompt does not mention them', async () => {
  await smartItems('tasks', 'a', '2026-12-15', { claude: fake({ items: [{ title: 'a', due: null }] }) });
  assert.doesNotMatch(fake.last.system, /Projects:/);
});

test('picks the calendar an event belongs to, or null', async () => {
  const opts = [{ id: 'a|1', name: 'Household' }, { id: 'a|2', name: 'GLXY' }];
  assert.equal(await pickOption('halter show Sat', opts, { claude: fake({ choice: 'GLXY' }) }), 'a|2');
  assert.equal(await pickOption('dentist', opts, { claude: fake({ choice: null }) }), null);
  assert.equal(await pickOption('dentist', opts, { claude: fake({ choice: 'Nope' }) }), null);
  await assert.rejects(pickOption('x', opts, { claude: { messages: { create: async () => { throw new Error('boom'); } } } }), SmartUnavailable);
});
