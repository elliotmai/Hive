/*
 * Hive Tasks through the chatbot: the caller's own to-dos (netlify/lib/hiveTasks.mjs,
 * the same list as the Tasks tool, synced to Google Tasks when the task lives on
 * a linked account). Only the caller's own tasks are read or changed. A change is
 * only drafted, as every write tool is.
 */
import { TaskError, changeTask, createTask, deleteTask, load } from '../hiveTasks.mjs';
import { clip } from './util.mjs';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const line = (t) => `- ${t.done ? '[done] ' : ''}${t.title}${t.due ? ` (due ${t.due})` : ''}${t.notes ? `: ${clip(t.notes, 120)}` : ''}${t.account ? ` · ${t.account}` : ''} · id ${t.id}`;

/** The one open task a title means, or why not. Whole title first, then a unique part of one. */
function findTask(tasks, a) {
  if (a.id) {
    const t = tasks.find((x) => x.id === a.id);
    return t ? { task: t } : { error: 'No task of yours has that id.' };
  }
  const q = clip(a.title, 500).toLowerCase();
  if (!q) return { error: 'Give the task id or its title.' };
  const open = tasks.filter((t) => !t.done);
  const exact = open.filter((t) => t.title.toLowerCase() === q);
  const hits = exact.length ? exact : open.filter((t) => t.title.toLowerCase().includes(q));
  if (hits.length === 1) return { task: hits[0] };
  if (!hits.length) return { error: `No open task matches "${clip(a.title, 80)}".` };
  return { error: `More than one task matches: ${hits.map((t) => `"${t.title}" (id ${t.id})`).join(', ')}. Use the id.` };
}

export const actions = [
  {
    name: 'task_list',
    title: 'Your Hive tasks',
    description: "The caller's own Hive Tasks (the regular to-do list, not GalaxyFarm chores): open ones, soonest due first, plus anything finished in the last two weeks when asked.",
    inputSchema: {
      type: 'object',
      properties: { include_done: { type: 'boolean', default: false } },
    },
    async run(ctx, a) {
      const { tasks } = await load(ctx);
      const shown = a.include_done ? tasks : tasks.filter((t) => !t.done);
      if (!shown.length) return 'No open tasks in Hive Tasks.';
      return shown.map(line).join('\n');
    },
  },
  {
    name: 'task_add',
    title: 'Add a Hive task',
    description: 'Draft adding a to-do to Hive Tasks (the personal list; for farm work use farm_add_chore instead). Optional due date (YYYY-MM-DD) and notes.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', maxLength: 500 },
        notes: { type: 'string', maxLength: 8000 },
        due: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Due day, YYYY-MM-DD.' },
      },
      required: ['title'],
    },
    async prepare(ctx, a) {
      const title = clip(a.title, 500).trim();
      if (!title) return { error: 'Give the task a name.' };
      if (a.due && !DAY.test(a.due)) return { error: 'due is a day like 2026-12-08.' };
      const fields = { title, ...(a.notes ? { notes: clip(a.notes, 8000) } : {}), ...(a.due ? { due: a.due } : {}) };
      const { tasks } = await load(ctx);
      const dupe = tasks.find((t) => !t.done && t.title.toLowerCase() === title.toLowerCase());
      return {
        plan: { kind: 'task-write', what: 'add', fields, done: `Added "${title}" to Hive Tasks${a.due ? ` (due ${a.due})` : ''}.` },
        summary: `Add to Hive Tasks: "${title}"${a.due ? `, due ${a.due}` : ''}${a.notes ? `, notes: ${clip(a.notes, 200)}` : ''}`,
        warnings: dupe ? [`An open task called "${dupe.title}" already exists.`] : [],
      };
    },
  },
  {
    name: 'task_change',
    title: 'Change or finish a Hive task',
    description: 'Draft changing a Hive Task: rename, new notes or due day, mark done (or not done), or delete it. Say which by id (from task_list) or by title.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string', maxLength: 500, description: 'Find the task by this title when there is no id.' },
        new_title: { type: 'string', maxLength: 500 },
        notes: { type: 'string', maxLength: 8000 },
        due: { type: 'string', description: 'YYYY-MM-DD, or "" to clear.' },
        done: { type: 'boolean' },
        delete: { type: 'boolean', description: 'Remove the task.' },
      },
    },
    async prepare(ctx, a) {
      const { tasks } = await load(ctx);
      const f = findTask(tasks, a);
      if (f.error) return f;
      const t = f.task;
      if (a.delete) {
        return { plan: { kind: 'task-write', what: 'delete', id: t.id, done: `Deleted "${t.title}".` }, summary: `Delete the task "${t.title}"`, warnings: [] };
      }
      const fields = {};
      if (a.new_title !== undefined) fields.title = clip(a.new_title, 500).trim();
      if (a.notes !== undefined) fields.notes = clip(a.notes, 8000);
      if (a.due !== undefined) {
        if (a.due && !DAY.test(a.due)) return { error: 'due is a day like 2026-12-08, or "" to clear it.' };
        fields.due = a.due || null;
      }
      if (a.done !== undefined) fields.done = Boolean(a.done);
      if (!Object.keys(fields).length) return { error: 'Nothing to change: give a new title, notes, due, done or delete.' };
      if ('title' in fields && !fields.title) return { error: 'The new title is empty.' };
      return {
        plan: { kind: 'task-write', what: 'change', id: t.id, fields, done: `Updated "${t.title}".` },
        summary: `Change the task "${t.title}": ${Object.entries(fields).map(([k, v]) => `${k} → ${v === null || v === '' ? '(cleared)' : v}`).join(', ')}`,
        warnings: [],
      };
    },
  },
];

/** Save a confirmed Tasks draft, as the person. */
export async function commitTask(ctx, p) {
  try {
    if (p.what === 'add') await createTask(ctx, p.fields);
    else if (p.what === 'change') await changeTask(ctx, { id: p.id, ...p.fields });
    else if (p.what === 'delete') await deleteTask(ctx, { id: p.id });
    else throw new Error('That draft asks for something Hive does not do in Tasks');
  } catch (e) {
    if (e instanceof TaskError) throw new Error(e.message);
    throw e;
  }
  return p.done;
}
