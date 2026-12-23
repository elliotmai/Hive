import { addDays, minLabel, parseQuick } from './calendarModel.js';
import { iso, parseDate, startOf } from '../lib/dates.js';

/*
 * The Tasks tool's plain functions (tasksModel.test.js): typing a task,
 * grouping the list by when it is due, and how a due date reads.
 */

/**
 * Smart add: turn a typed line into a task. Understands everything the
 * Calendar's quick add does for the day (today, tomorrow, Fri, next Fri,
 * Dec 25, 12/25) plus "in 3 days", "in 2 weeks", "next week" (Monday) and
 * "this weekend" (Saturday). A time ("at 3pm") has nowhere to live on a task,
 * so it stays in the name. `found` lists what was recognized, for the preview.
 * Returns { title, due (YYYY-MM-DD or null), found }.
 */
export function parseTaskSmart(text, now = new Date()) {
  let s = ` ${String(text || '').trim()} `;
  const today = startOf(now);
  let day = null;
  const cut = (re, fn) => { const m = re.exec(s); if (!m) return false; s = s.replace(m[0], ' '); fn(m); return true; };
  cut(/\sin\s+(\d{1,3}|a|an|one|two|three|four|five|six|seven)\s+(day|days|week|weeks)(?=\s)/i, (m) => {
    const words = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
    const n = Number(m[1]) || words[m[1].toLowerCase()];
    day = addDays(today, n * (/^w/i.test(m[2]) ? 7 : 1));
  });
  if (!day) cut(/\snext\s+week(?=\s)/i, () => { day = addDays(today, ((8 - today.getDay()) % 7) || 7); });
  if (!day) cut(/\s(?:this\s+)?weekend(?=\s)/i, () => { day = addDays(today, (6 - today.getDay() + 7) % 7); });
  const q = parseQuick(s.trim(), now);
  const due = day || (q.dayGiven ? q.day : null);
  if (!q.title && !due) return { title: '', due: null, found: [] };
  if (!due) return { title: String(text).trim(), due: null, found: [] };
  let title = day ? s.replace(/\s+/g, ' ').trim() : q.title;
  const found = [];
  if (!title) return { title: '', due: null, found: [] };
  found.push(due.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }));
  if (!day && q.startMin !== null) title = `${title} at ${minLabel(q.startMin)}`;
  return { title, due: iso(due), found };
}

/**
 * Smart add for several tasks at once. Lines (or ";") that start with a day
 * and a colon give every comma-separated item after it that day:
 *   today: Walmart, gas, CVS, fix chicken water
 *   Friday: Mow, clean house
 * An item with its own day ("mow tomorrow") keeps it. A line with no day
 * label is one ordinary smart-add task. Returns [{ title, due, found }].
 */
export function parseTaskBatch(text, now = new Date()) {
  const out = [];
  for (const raw of String(text || '').split(/\n|;/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([^:,]{2,30}):\s*(.*)$/.exec(line);
    const head = m ? parseTaskSmart(`${m[1]} x`, now) : null; // a label that is only a day
    if (head && head.due && head.title === 'x') {
      for (const item of m[2].split(',')) {
        const t = parseTaskSmart(item, now);
        if (!t.title) continue;
        out.push(t.due ? t : { title: t.title, due: head.due, found: head.found });
      }
    } else {
      const t = parseTaskSmart(line, now);
      if (t.title) out.push(t);
    }
  }
  const seen = new Set(); // the same task twice on one day is one task
  return out.filter((t) => { const k = `${t.title.toLowerCase()}|${t.due}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** "buy hay tomorrow" → { title: 'buy hay', due: '2026-12-05' }. No day word, no due date. */
export function parseTaskLine(text, now = new Date()) {
  const { title, due } = parseTaskSmart(text, now);
  return { title, due };
}

/** "Today", "Tomorrow", "Fri", "Dec 20", or "3 days late" for a due day, relative to `today` (YYYY-MM-DD). */
export function dueLabel(due, today) {
  if (!due) return '';
  const a = parseDate(today), b = parseDate(due);
  const n = Math.round((b - a) / 864e5);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n < 0) return `${-n} days late`;
  if (n < 7) return b.toLocaleDateString(undefined, { weekday: 'short' });
  return b.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Open tasks by when they're due, then finished ones: Late, Today, Soon (next 7 days), Later, No date, Done. */
export function groupTasks(tasks, today) {
  const soon = iso(addDays(parseDate(today), 7));
  const buckets = [['late', 'Late'], ['today', 'Today'], ['soon', 'This week'], ['later', 'Later'], ['none', 'No date'], ['done', 'Done']];
  const by = Object.fromEntries(buckets.map(([k]) => [k, []]));
  for (const t of tasks) {
    const k = t.done ? 'done' : !t.due ? 'none' : t.due < today ? 'late' : t.due === today ? 'today' : t.due < soon ? 'soon' : 'later';
    by[k].push(t);
  }
  for (const k of ['late', 'today', 'soon', 'later']) by[k].sort((x, y) => x.due.localeCompare(y.due) || x.title.localeCompare(y.title));
  by.none.sort((x, y) => x.title.localeCompare(y.title));
  by.done.sort((x, y) => String(y.done_at || '').localeCompare(String(x.done_at || '')));
  return buckets.map(([key, label]) => ({ key, label, tasks: by[key] })).filter((g) => g.tasks.length);
}

export const todayKey = (now = new Date()) => iso(startOf(now));

/** "Tue, Dec 15" for a due day (YYYY-MM-DD), for the add preview. */
export const dueText = (due) => (due ? parseDate(due).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : 'No date');

/**
 * The deck: your own open tasks that need a look now (late, today, this week,
 * then undated), most urgent first, minus the ones already dealt with this
 * pass (`handled`, a Set of ids). Tasks due after next week stay in the list
 * only (`farOff` counts them). `at` and `of` are the "3 of 7" counter.
 */
export function deckOf(tasks, today, handled = new Set()) {
  const mine = tasks.filter((t) => t.mine && !t.done && t.status !== 'backlog');
  const groups = groupTasks(mine, today);
  const pick = (k) => groups.find((g) => g.key === k)?.tasks || [];
  const all = [...pick('late'), ...pick('today'), ...pick('soon'), ...pick('none')];
  const cards = all.filter((t) => !handled.has(t.id));
  return { cards, at: handled.size + 1, of: handled.size + cards.length, farOff: pick('later').length };
}

/** The day after `today` (YYYY-MM-DD). */
export const nextDay = (today) => iso(addDays(parseDate(today), 1));

/* ------------------------------------------------------------------------
 * The board: projects, statuses and who does what (TaskBoard.jsx).
 * A task has a status (backlog, to do, doing, done), maybe a project, and an
 * owner: a person (`assignee_id`), or the household when it is a pool task
 * (`pool`) that nobody has taken yet.
 * ------------------------------------------------------------------------ */

export const STATUSES = [['backlog', 'Backlog'], ['todo', 'To do'], ['doing', 'Doing'], ['done', 'Done']];
export const statusLabel = (k) => STATUSES.find(([key]) => key === k)?.[1] || 'To do';

/** A task's status, also for old ones that only have `done`. */
export const statusOf = (t) => (t.done ? 'done' : t.status && t.status !== 'done' ? t.status : 'todo');

/** The tasks the board shows: yours, and the household's. Another person's private shared ones stay in the list. */
export const boardTasks = (tasks) => tasks.filter((t) => t.pool || t.mine);

/**
 * Narrow tasks by project (`null` = all, `'none'` = no project) and by who
 * (`mine`, `household` = nobody's yet, `everyone`).
 */
export function filterTasks(tasks, { project = null, who = 'everyone' } = {}) {
  return tasks.filter((t) => {
    if (project === 'none' ? t.project_id : project && t.project_id !== project) return false;
    if (who === 'mine') return t.mine;
    if (who === 'household') return t.pool && !t.assignee_id;
    return true;
  });
}

const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title);

/** Board tasks in four columns. Done keeps the last two weeks, newest first. */
export function columnsOf(tasks) {
  const by = { backlog: [], todo: [], doing: [], done: [] };
  for (const t of tasks) by[statusOf(t)].push(t);
  for (const k of ['backlog', 'todo', 'doing']) by[k].sort(byDue);
  by.done.sort((a, b) => String(b.done_at || '').localeCompare(String(a.done_at || '')));
  return STATUSES.map(([key, label]) => ({ key, label, tasks: by[key] }));
}

/** Backlog tasks grouped by project (no project last); projects in their own order. */
export function backlogGroups(tasks, projects) {
  const open = tasks.filter((t) => statusOf(t) === 'backlog');
  const groups = projects.filter((p) => !p.archived).map((p) => ({ key: p.id, project: p, tasks: open.filter((t) => t.project_id === p.id).sort(byDue) }));
  const known = new Set(projects.map((p) => p.id));
  groups.push({ key: 'none', project: null, tasks: open.filter((t) => !t.project_id || !known.has(t.project_id)).sort(byDue) });
  return groups.filter((g) => g.tasks.length);
}

/** What to send to take a task: it becomes yours and moves to "to do" unless it is already moving. */
export const pullChange = (t) => ({ owner: 'me', status: statusOf(t) === 'backlog' ? 'todo' : statusOf(t) });

/** What an owner choice means for the API: a person's id, 'me', or 'household'. A backlog task given to nobody stays in the backlog. */
export function ownerChange(t, owner) {
  if (owner === 'backlog') return { owner: 'household', status: 'backlog' };
  return { owner };
}

/** Who a task is with, in words: "You", "Katy", "Household". */
export function ownerName(t, me, members = []) {
  if (!t.pool) return t.mine ? 'You' : t.owner || 'Someone';
  if (!t.assignee_id) return 'Household';
  if (t.assignee_id === me) return 'You';
  return members.find((m) => m.id === t.assignee_id)?.name || t.owner || 'Someone';
}

/** One or two letters for a face. */
export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

/** The list view's tasks: yours, unowned household ones, and others' only while "household" is on. */
export const listTasks = (tasks, household) => tasks.filter((t) => (t.mine ? true : t.pool ? (!t.assignee_id || household) : household));

/** Status counts for the phone tabs. */
export const countBy = (tasks) => Object.fromEntries(STATUSES.map(([k]) => [k, tasks.filter((t) => statusOf(t) === k).length]));

/** The sentence under a task's activity line: "Katy moved it to Doing". */
export function eventText(e, nameOf) {
  const who = nameOf(e.who);
  if (e.kind === 'status') return `${who} moved it to ${statusLabel(e.detail)}`;
  if (e.kind === 'owner') return e.detail === 'household' ? `${who} gave it to the household` : `${who} gave it to ${nameOf(e.detail)}`;
  if (e.kind === 'created') return `${who} created it. ${e.detail}`.trim();
  return `${who} changed it`;
}

/** What a swipe right does to a task, in words and as a change (null = nothing to do). */
export function swipeOf(t, dir) {
  const st = statusOf(t);
  if (dir === 'right') {
    if (st === 'backlog') return { change: pullChange(t), text: `Pulled: ${t.title}`, label: 'Take it' };
    if (st === 'todo') return { change: { status: 'doing' }, text: `Doing: ${t.title}`, label: 'Start' };
    if (st === 'doing') return { change: { status: 'done' }, text: `Done: ${t.title}`, label: 'Done' };
    return null;
  }
  if (st === 'doing') return { change: { status: 'todo' }, text: `Back to To do: ${t.title}`, label: 'Back' };
  if (st === 'todo') return { change: ownerChange(t, 'backlog'), text: `Back to the backlog: ${t.title}`, label: 'Backlog' };
  if (st === 'done') return { change: { status: 'doing' }, text: `Reopened: ${t.title}`, label: 'Reopen' };
  return null;
}

/** The change a drop on a dock or column zone means ("s:doing", "o:me", "o:<id>", "o:household", "o:backlog"). */
export function dropChange(t, zone) {
  const [kind, v] = zone.split(':');
  const free = t.pool && !t.assignee_id;
  const st = statusOf(t);
  if (kind === 's') {
    if (st === v) return null;
    return v !== 'backlog' && free ? { status: v, owner: 'me' } : { status: v };
  }
  if (v === 'backlog') return st === 'backlog' && free ? null : ownerChange(t, 'backlog');
  const change = ownerChange(t, v);
  if (st === 'backlog' && v !== 'household') change.status = 'todo';
  return change;
}

const STOP = new Set(['the', 'and', 'for', 'our', 'house', 'home', 'task', 'tasks', 'misc', 'other', 'stuff', 'general']);
const stem = (w) => w.toLowerCase().replace(/(ing|es|s)$/, '');

/**
 * Our own guess at which project a typed task belongs to, for when Claude
 * can't be reached: the one project whose name (or any word in it) appears
 * in the text. Two projects matching is no guess, so it returns null.
 * `projects` is [{ id, name }].
 */
export function guessProject(text, projects) {
  const words = new Set(String(text || '').toLowerCase().match(/[a-z0-9]+/g)?.map(stem) || []);
  const hits = (projects || []).filter((p) => {
    const parts = String(p.name || '').toLowerCase().match(/[a-z0-9]+/g) || [];
    return parts.some((w) => w.length >= 3 && !STOP.has(w) && words.has(stem(w)));
  });
  return hits.length === 1 ? hits[0].id : null;
}

/** Items from the add box with a project filled in (Claude's choice, else our guess). Never overwrites one already set. */
export function withProjects(items, projects) {
  const live = (projects || []).filter((p) => !p.archived);
  return items.map((t) => (t.project_id ? t : { ...t, project_id: guessProject(t.title, live) || undefined }));
}

/** What the page tells the server so Claude can sort each task: the open projects. */
export const projectOptions = (projects) => (projects || []).filter((p) => !p.archived).map((p) => ({ id: p.id, name: p.name }));
