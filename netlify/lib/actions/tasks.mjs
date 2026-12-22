/*
 * Hive Tasks through the chatbot: the caller's own to-dos (netlify/lib/hiveTasks.mjs,
 * the same list as the Tasks tool, synced to Google Tasks when the task lives on
 * a linked account). Only the caller's own tasks are read or changed. A change is
 * only drafted, as every write tool is.
 */
import { STATUSES, TaskError, changeTask, createTask, deleteTask, load, loadBoard } from '../hiveTasks.mjs';
import { householdMembers, householdOf } from '../household.mjs';
import { clip } from './util.mjs';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const membersOf = async (uid) => { const hid = await householdOf(uid); return hid ? householdMembers(hid) : []; };
const deps = { members: membersOf };

/** Your tasks and the household's, with projects and housemates; just your own list when the household can't be read. */
async function board(ctx) {
  try {
    const b = await loadBoard(ctx, {}, { members: membersOf });
    return { ...b, tasks: b.tasks.filter((t) => t.mine || t.pool) };
  } catch {
    const b = await load(ctx);
    return { ...b, projects: [], members: [], me: {} };
  }
}

/** Project, status and owner from what was said (names, not ids). Returns { fields } or { error }. */
function placing(b, a) {
  const fields = {};
  if (a.project !== undefined) {
    if (!a.project) fields.project_id = null;
    else {
      const p = (b.projects || []).find((x) => !x.archived && x.name.toLowerCase() === String(a.project).trim().toLowerCase());
      if (!p) return { error: `No project called "${clip(a.project, 60)}". Projects: ${(b.projects || []).filter((x) => !x.archived).map((x) => x.name).join(', ') || 'none yet'}.` };
      fields.project_id = p.id;
    }
  }
  if (a.status !== undefined) {
    if (!STATUSES.includes(a.status)) return { error: `status is one of ${STATUSES.join(', ')}.` };
    fields.status = a.status;
  }
  if (a.owner !== undefined) {
    const o = String(a.owner).trim().toLowerCase();
    if (o === 'me' || o === 'myself') fields.owner = 'me';
    else if (o === 'household' || o === 'anyone' || o === 'nobody') fields.owner = 'household';
    else {
      const m = (b.members || []).find((x) => x.name.toLowerCase() === o || x.name.toLowerCase().split(' ')[0] === o);
      if (!m) return { error: `owner is me, household, or a housemate: ${(b.members || []).map((x) => x.name).join(', ') || 'none found'}.` };
      fields.owner = m.id;
    }
  }
  return { fields };
}
const nameOfOwner = (b, t) => (t.pool ? (t.assignee_id ? (b.members || []).find((m) => m.id === t.assignee_id)?.name || 'a housemate' : 'household') : 'you');
const placeLine = (b, t) => {
  const proj = (b.projects || []).find((p) => p.id === t.project_id);
  return ` · ${t.status || (t.done ? 'done' : 'todo')}${proj ? ` · ${proj.name}` : ''}${t.pool ? ` · ${nameOfOwner(b, t)}` : ''}`;
};
const PLACE_PROPS = {
  project: { type: 'string', description: 'A project name (Home, Farm, ...), or "" for none.' },
  status: { type: 'string', enum: STATUSES, description: 'backlog, todo, doing or done.' },
  owner: { type: 'string', description: 'Who does it: "me", "household" (nobody yet, anyone can take it), or a housemate\'s name.' },
};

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
    description: "The caller's Hive Tasks (the regular to-do list, not GalaxyFarm chores) and the household's shared ones, with status, project and owner: open ones, soonest due first, plus anything finished in the last two weeks when asked.",
    inputSchema: {
      type: 'object',
      properties: { include_done: { type: 'boolean', default: false } },
    },
    async run(ctx, a) {
      const b = await board(ctx);
      const shown = a.include_done ? b.tasks : b.tasks.filter((t) => !t.done);
      if (!shown.length) return 'No open tasks in Hive Tasks.';
      return shown.map((t) => `${line(t)}${placeLine(b, t)}`).join('\n');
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
        ...PLACE_PROPS,
      },
      required: ['title'],
    },
    async prepare(ctx, a) {
      const title = clip(a.title, 500).trim();
      if (!title) return { error: 'Give the task a name.' };
      if (a.due && !DAY.test(a.due)) return { error: 'due is a day like 2026-12-08.' };
      const b = await board(ctx);
      const p = placing(b, a);
      if (p.error) return p;
      const fields = { title, ...(a.notes ? { notes: clip(a.notes, 8000) } : {}), ...(a.due ? { due: a.due } : {}), ...p.fields };
      const dupe = b.tasks.find((t) => !t.done && t.title.toLowerCase() === title.toLowerCase());
      const where = [a.project && `project ${a.project}`, a.status && a.status, a.owner && `for ${a.owner}`].filter(Boolean).join(', ');
      return {
        plan: { kind: 'task-write', what: 'add', fields, done: `Added "${title}" to Hive Tasks${a.due ? ` (due ${a.due})` : ''}.` },
        summary: `Add to Hive Tasks: "${title}"${a.due ? `, due ${a.due}` : ''}${where ? `, ${where}` : ''}${a.notes ? `, notes: ${clip(a.notes, 200)}` : ''}`,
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
        ...PLACE_PROPS,
        delete: { type: 'boolean', description: 'Remove the task (kept in the trash for 30 days).' },
      },
    },
    async prepare(ctx, a) {
      const b = await board(ctx);
      const f = findTask(b.tasks, a);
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
      const p = placing(b, a);
      if (p.error) return p;
      Object.assign(fields, p.fields);
      if (!Object.keys(fields).length) return { error: 'Nothing to change: give a new title, notes, due, done, project, status, owner or delete.' };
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
    if (p.what === 'add') await createTask(ctx, p.fields, deps);
    else if (p.what === 'change') await changeTask(ctx, { id: p.id, ...p.fields }, deps);
    else if (p.what === 'delete') await deleteTask(ctx, { id: p.id });
    else throw new Error('That draft asks for something Hive does not do in Tasks');
  } catch (e) {
    if (e instanceof TaskError) throw new Error(e.message);
    throw e;
  }
  return p.done;
}
