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
  const mine = tasks.filter((t) => t.mine && !t.done);
  const groups = groupTasks(mine, today);
  const pick = (k) => groups.find((g) => g.key === k)?.tasks || [];
  const all = [...pick('late'), ...pick('today'), ...pick('soon'), ...pick('none')];
  const cards = all.filter((t) => !handled.has(t.id));
  return { cards, at: handled.size + 1, of: handled.size + cards.length, farOff: pick('later').length };
}

/** The day after `today` (YYYY-MM-DD). */
export const nextDay = (today) => iso(addDays(parseDate(today), 1));
