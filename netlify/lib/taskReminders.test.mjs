import test from 'node:test';
import assert from 'node:assert/strict';
import { projectNote, recipient, runTaskReminders, taskNote } from './taskReminders.mjs';
import { remindAt } from './hiveTasks.mjs';

test('who hears a reminder', () => {
  assert.deepEqual(recipient({ user_id: 'a' }), { user: 'a' });
  assert.deepEqual(recipient({ user_id: 'a', household_id: 'h', assignee_id: 'b' }), { user: 'b' });
  assert.deepEqual(recipient({ user_id: 'a', household_id: 'h', assignee_id: null }), { household: 'h' });
  assert.deepEqual(recipient({ user_id: 'a', household_id: 'h' }), { household: 'h' });
});

test('notes: task and project, urgent so quiet hours do not hold them', () => {
  const t = taskNote({ title: 'Drip the faucets', project: 'Farm' }, 'https://h');
  assert.equal(t.message, 'Drip the faucets (Farm)');
  assert.equal(t.priority, 4);
  assert.equal(taskNote({ title: 'x' }, 'https://h').message, 'x');
  assert.equal(projectNote({ name: 'Trips', open: 3 }, 'https://h').message, 'Trips: 3 tasks open');
  assert.equal(projectNote({ name: 'Trips', open: 1 }, 'https://h').message, 'Trips: 1 task open');
  assert.equal(projectNote({ name: 'Trips', open: 0 }, 'https://h').message, 'Trips: nothing open');
});

test('runTaskReminders sends each due one, skips very late ones, survives a failed send', async () => {
  const sent = [];
  const out = await runTaskReminders({
    take: async () => ({
      tasks: [{ id: '1', title: 'Faucets', user_id: 'eli' }, { id: '2', title: 'Old', user_id: 'eli', late: true }, { id: '3', title: 'Boom', user_id: 'x' }],
      projects: [{ id: 'p', name: 'Farm', user_id: 'eli', household_id: 'h', open: 2 }],
    }),
    send: async (to, note) => { if (to.user === 'x') throw new Error('nope'); sent.push([to, note.message]); return { sent: 1, queued: 0 }; },
    hive: 'https://h',
  });
  assert.deepEqual(sent, [[{ user: 'eli' }, 'Faucets'], [{ household: 'h' }, 'Farm: 2 tasks open']]);
  assert.deepEqual(out, { tasks: 3, projects: 1, sent: 2 });
});

test('remindAt takes a moment or clears it', () => {
  assert.equal(remindAt('2026-12-23T04:30:00Z'), '2026-12-23T04:30:00.000Z');
  assert.equal(remindAt(''), null);
  assert.equal(remindAt(null), null);
  assert.throws(() => remindAt('soon'), /reminder time/);
});
