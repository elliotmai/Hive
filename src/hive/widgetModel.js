import { addDays } from './calendarModel.js';
import { iso, parseDate, startOf } from '../lib/dates.js';
import { groupTasks } from './tasksModel.js';
import { bodyLines, progressOf, sortNotes } from './notesModel.js';

/*
 * What the Calendar, Tasks, Notes and Workbench widgets show, as plain
 * functions (widgetModel.test.js). The widgets (widgetsHive.jsx) only draw it.
 */

/** Open tasks that are late, due today or due this week, in that order; `more` counts the rest. */
export function focusTasks(tasks, today) {
  const groups = groupTasks((tasks || []).filter((t) => !t.done), today);
  const pick = (k) => groups.find((g) => g.key === k)?.tasks || [];
  const late = pick('late'), due = pick('today'), soon = pick('soon');
  const rest = ['later', 'none'].reduce((n, k) => n + pick(k).length, 0);
  return { late, today: due, soon, list: [...late, ...due, ...soon], rest, open: late.length + due.length + soon.length + rest };
}

const startMs = (e) => (e.allDay ? parseDate(e.start).getTime() : new Date(e.start).getTime());
const endMs = (e) => (e.end ? (e.allDay ? parseDate(e.end).getTime() : new Date(e.end).getTime()) : startMs(e) + 36e5);

/** Today's events that haven't ended: all-day first, then timed ones by start. */
export function todayAgenda(events, now = new Date()) {
  const a = startOf(now).getTime(), b = addDays(now, 1).getTime();
  return (events || [])
    .filter((e) => !e.declined && startMs(e) < b && endMs(e) > Math.max(a, e.allDay ? a : now.getTime()))
    .sort((x, y) => Number(y.allDay) - Number(x.allDay) || startMs(x) - startMs(y));
}

/** The timed event that is on now or starts next (looking up to a week ahead), or null. */
export function nextEvent(events, now = new Date()) {
  const limit = now.getTime() + 7 * 864e5;
  const t = (events || []).filter((e) => !e.allDay && !e.declined && endMs(e) > now.getTime() && startMs(e) < limit)
    .sort((x, y) => startMs(x) - startMs(y))[0];
  if (!t) return null;
  const mins = Math.round((startMs(t) - now.getTime()) / 60000);
  return { event: t, mins, now: mins <= 0 };
}

/** "in 20 min", "in 2 hr", "Tomorrow", "Now". */
export function untilLabel(mins, startAt, now = new Date()) {
  if (mins <= 0) return 'Now';
  if (mins < 60) return `in ${mins} min`;
  const same = iso(startOf(new Date(startAt))) === iso(startOf(now));
  if (same) { const h = Math.round(mins / 6) / 10; return `in ${h % 1 ? h : h.toFixed(0)} hr`; }
  return iso(startOf(new Date(startAt))) === iso(addDays(now, 1)) ? 'Tomorrow' : new Date(startAt).toLocaleDateString(undefined, { weekday: 'long' });
}

/** One line of a note for a card: the first line with words, or how far a checklist is. */
export function notePreview(note) {
  const prog = progressOf(note.body);
  if (prog) return prog;
  return bodyLines(note.body).find((l) => !l.box && l.text.trim())?.text.trim().slice(0, 140) || '';
}

/** Notes for a widget: pinned first, newest first, not archived. */
export function widgetNotes(notes) {
  return sortNotes((notes || []).filter((n) => !n.archived));
}

/** "$0.42 of $1.50", the share of the day's target (capped at 100 for the bar), and whether it is over. */
export function spendBar(spend) {
  if (!spend) return null;
  const f = (n) => `$${n.toFixed(2)}`;
  return { label: `${f(spend.today)} of ${f(spend.target)}`, pct: Math.min(100, Math.round((spend.today / Math.max(0.01, spend.target)) * 100)), over: spend.today > spend.target, cap: f(spend.cap) };
}

const KIND_ORDER = { chore: 0, task: 1, google: 1, school: 2 };
const KIND_LABEL = { chore: 'Farm', task: 'Task', google: 'Google Task', school: 'School' };

/**
 * One list of what is due: Hive tasks, farm chores and LearnLeaf work.
 * Each row is { key, kind, title, sub, n, done, late, item }; `n` is days from
 * today (negative: late). Open rows first, late ones on top, then by day, then
 * chores, tasks, school; finished rows last.
 */
export function combinedList({ tasks = [], chores = [], school = [], schoolDone = [], google = [], googleDone = [], today }) {
  const rows = [];
  // Google Tasks that Hive Tasks doesn't already hold (same title and day): shown once.
  const same = (t) => `${String(t.title ?? '').trim().toLowerCase()}|${String(t.due || '').slice(0, 10)}`;
  const have = new Set(tasks.map(same));
  for (const t of google) {
    if (have.has(same(t)) || !t.due) continue;
    const n = Math.round((parseDate(t.due) - parseDate(today)) / 864e5);
    if (n > 7) continue;
    const done = googleDone.includes(`g:${t.list}:${t.id}`);
    rows.push({ key: `google:${t.list}:${t.id}`, kind: 'google', title: t.title, n, done, late: n < 0 && !done, item: t });
  }
  for (const t of focusTasks(tasks, today).list) {
    const n = Math.round((parseDate(t.due) - parseDate(today)) / 864e5);
    rows.push({ key: `task:${t.id}`, kind: 'task', title: t.title, n, done: false, late: n < 0, item: t });
  }
  for (const c of chores) rows.push({ key: `chore:${c.id}`, kind: 'chore', title: c.title, n: 0, done: !!c.done, late: false, item: c });
  for (const t of school) {
    if (t.n == null || t.n > 7) continue;
    const done = schoolDone.includes(t.key);
    rows.push({ key: `school:${t.key}`, kind: 'school', title: t.name, n: t.n, done, late: t.n < 0 && !done, item: t, time: t.time });
  }
  const label = (r) => [KIND_LABEL[r.kind], r.late ? (r.n === -1 ? 'yesterday' : `${-r.n} days late`) : r.n === 0 ? null : r.n === 1 ? 'tomorrow' : `in ${r.n} days`, r.time].filter(Boolean).join(', ');
  return rows.map((r) => ({ ...r, sub: label(r) }))
    .sort((a, b) => Number(a.done) - Number(b.done) || a.n - b.n || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.title.localeCompare(b.title));
}

const META_KEYS = new Set(['timestamp', 'unix_timestamp', 'bucket_start', 'bucket_end', 'count']);
const plausibleF = (f) => (typeof f === 'number' && Number.isFinite(f) && f >= -40 && f <= 176 ? Math.round(f) : null);
/** A sensor that hasn't reported for this long is shown as quiet, not as a temperature. */
export const QUIET_MIN = 30;

/**
 * House Sensors' latest snapshot (pool.state "live", °C) with each sensor's
 * settings (pool.sensors data) as rows { id, name, f, color } plus
 * { quiet, mins }: how long since the snapshot. A sensor switched off in the
 * app (alive false) and impossible readings are left out. Mirrors the
 * House Sensors app's own reading of the same rows.
 */
export function sensorRows(live, config = {}, now = Date.now()) {
  if (!live) return { rows: [], quiet: true, mins: null };
  const at = Number.isFinite(live.unix_timestamp) ? live.unix_timestamp * 1000 : Date.parse(live.timestamp || '');
  const mins = Number.isFinite(at) ? Math.max(0, Math.round((now - at) / 60000)) : null;
  const rows = Object.keys(live)
    .filter((k) => typeof live[k] === 'number' && !META_KEYS.has(k) && !k.startsWith('outside_') && config[k]?.alive !== false)
    .map((k) => ({ id: k, name: config[k]?.displayName || k.replace(/_/g, ' '), f: plausibleF(live[k] * 9 / 5 + 32), color: config[k]?.color || null }))
    .filter((r) => r.f != null)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { rows, quiet: mins == null || mins > QUIET_MIN, mins };
}
