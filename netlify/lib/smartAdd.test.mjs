import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SmartUnavailable, smartItems, tidyItems } from './smartAdd.mjs';

const fake = (input) => ({ messages: { create: async (args) => { fake.last = args; return { content: [{ type: 'tool_use', input }] }; } } });

test('tasks come back tidy, with bad dates dropped', () => {
  assert.deepEqual(tidyItems('tasks', { items: [{ title: '  Walmart ', due: '2026-12-15' }, { title: 'gas', due: '2026-02-31' }, { title: '', due: null }, null] }), [{ title: 'Walmart', due: '2026-12-15' }, { title: 'gas', due: null }]);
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
