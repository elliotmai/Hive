import { DAY, iso, parseDate, startOf } from '../lib/dates.js';
import { eventDays } from '../lib/agenda.js';

/*
 * The Calendar tool's plain functions (calendarModel.test.js): which days a
 * week covers, which events fall on which day, and how an event's time reads.
 */

/** One colour per linked account, set in Settings. None is gold or brass. */
export const ACCOUNT_COLORS = { sky: '#4a8fc7', leaf: '#5a9a57', plum: '#8a5fa8', coral: '#d2664d', teal: '#389793', rose: '#c0577b', slate: '#68788a', clay: '#a56f50' };
export const colorOf = (name) => ACCOUNT_COLORS[name] || ACCOUNT_COLORS.sky;

/** The Sunday on or before a date, at local midnight. */
export function weekStart(d) {
  const x = startOf(d);
  x.setDate(x.getDate() - x.getDay());
  return x;
}

export const addDays = (d, n) => { const x = startOf(d); x.setDate(x.getDate() + n); return x; };

/** The seven days of the week starting `start`, and the `from`/`to` (exclusive) the server is asked for. */
export function weekRange(start) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return { days, from: iso(days[0]), to: iso(addDays(start, 7)) };
}

/** Events by day for the given days: all-day first, then by start. A multi-day event shows on each day it covers. */
export function groupByDay(events, days) {
  const byKey = new Map(days.map((d) => [iso(d), []]));
  for (const e of events) {
    const { first, last } = eventDays(e);
    for (let t = first.getTime(); t <= last.getTime(); t += DAY) {
      const k = iso(new Date(t));
      byKey.get(k)?.push(e);
    }
  }
  const order = (a, b) => (b.allDay - a.allDay) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title);
  return days.map((d) => ({ date: d, key: iso(d), events: byKey.get(iso(d)).sort(order) }));
}

const clock = (d) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).replace(':00', '').replace(/\s/g, ' ');

/** "All day", or "9 AM" (start only), for the list. */
export function timeLabel(e) {
  if (e.allDay) return 'All day';
  return clock(new Date(e.start));
}

/** "9 AM to 10:30 AM", or "All day", for a detail line. */
export function spanLabel(e) {
  if (e.allDay) return 'All day';
  return `${clock(new Date(e.start))} to ${clock(new Date(e.end))}`;
}

/** "Dec 6 to Dec 12" or "Dec 6 to Jan 2" for a week. */
export function weekTitle(days) {
  const f = (d, o) => d.toLocaleDateString(undefined, o);
  const a = days[0], b = days[6];
  const same = a.getMonth() === b.getMonth();
  return `${f(a, { month: 'short', day: 'numeric' })} to ${f(b, same ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`;
}

/** The accounts that appear in these events, once each, with their colour: for the legend and the filter. */
export function accountsIn(events) {
  const seen = new Map();
  for (const e of events) if (!seen.has(e.accountId)) seen.set(e.accountId, { id: e.accountId, email: e.account, color: e.color, owner: e.owner, mine: e.mine });
  return [...seen.values()].sort((a, b) => (b.mine - a.mine) || a.email.localeCompare(b.email));
}

export { parseDate };

const pad = (n) => String(n).padStart(2, '0');
/** A Date as the value of a datetime-local input. */
export const toInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/**
 * The Add/Edit event form's starting values: from an event, or for a new one
 * on `day` (an hour from now if that's today, else 9 AM).
 */
export function formFor(event, day, now = new Date()) {
  if (event) {
    if (event.allDay) {
      const last = eventDays(event).last;
      return { title: event.title === '(No title)' ? '' : event.title, allDay: true, startDay: event.start, endDay: iso(last), start: `${event.start}T09:00`, end: `${event.start}T10:00`, location: event.location || '' };
    }
    const s = new Date(event.start), e = new Date(event.end);
    return { title: event.title, allDay: false, startDay: iso(startOf(s)), endDay: iso(startOf(s)), start: toInput(s), end: toInput(e), location: event.location || '' };
  }
  const d = startOf(day || now);
  const sameDay = iso(d) === iso(startOf(now));
  const s = new Date(d); s.setHours(sameDay ? Math.min(now.getHours() + 1, 22) : 9, 0, 0, 0);
  const e = new Date(s); e.setHours(s.getHours() + 1);
  return { title: '', allDay: false, startDay: iso(d), endDay: iso(d), start: toInput(s), end: toInput(e), location: '' };
}

/** What the server is sent for a form (netlify/lib/googleCalendar.mjs eventBody). */
export function payloadOf(form, timeZone) {
  const base = { title: form.title.trim(), location: form.location.trim() };
  return form.allDay
    ? { ...base, allDay: true, start: form.startDay, end: form.endDay || form.startDay }
    : { ...base, allDay: false, start: form.start, end: form.end, timeZone };
}

/* ---------- Views: day, week, month, agenda ---------- */

export const VIEWS = ['day', 'week', 'month', 'agenda'];

/** The first day of the month containing d. */
export const monthStart = (d) => { const x = startOf(d); x.setDate(1); return x; };

/** The days a view shows around `anchor`, and the from/to (exclusive) to ask the server for. */
export function rangeFor(view, anchor) {
  const a = startOf(anchor);
  let first;
  let count;
  if (view === 'day') { first = a; count = 1; }
  else if (view === 'week') { first = weekStart(a); count = 7; }
  else if (view === 'month') { first = weekStart(monthStart(a)); const last = addDays(monthStart(new Date(a.getFullYear(), a.getMonth() + 1, 1)), -1); count = Math.round((weekStart(last) - first) / DAY) + 7; }
  else { first = a; count = 28; }
  const days = Array.from({ length: count }, (_, i) => addDays(first, i));
  return { days, from: iso(days[0]), to: iso(addDays(first, count)) };
}

/** The anchor after stepping a view forward (dir 1) or back (-1). */
export function stepAnchor(view, anchor, dir) {
  const a = startOf(anchor);
  if (view === 'day') return addDays(a, dir);
  if (view === 'week') return addDays(a, 7 * dir);
  if (view === 'month') return new Date(a.getFullYear(), a.getMonth() + dir, 1);
  return addDays(a, 28 * dir);
}

/** The heading for a view. */
export function viewTitle(view, anchor, days, short = false) {
  if (view === 'day') return anchor.toLocaleDateString(undefined, { weekday: short ? 'short' : 'long', month: short ? 'short' : 'long', day: 'numeric' });
  if (view === 'month') return anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const span = Array(7).fill(days[0]);
  span[6] = days[view === 'week' ? 6 : days.length - 1];
  return weekTitle(span);
}

/* ---------- The time grid ---------- */

export const HOUR_START = 6;
export const HOUR_END = 23;

/** Minutes after midnight of a Date. */
export const minuteOf = (d) => d.getHours() * 60 + d.getMinutes();

/**
 * Timed events on `day` laid out in a time grid: top and height in minutes
 * from midnight (clipped to the day), and a column so overlapping events sit
 * side by side instead of on top of each other.
 */
export function layoutDay(events, day) {
  const d0 = startOf(day).getTime();
  const d1 = d0 + DAY;
  const items = events
    .filter((e) => !e.allDay)
    .map((e) => ({ e, s: new Date(e.start).getTime(), f: new Date(e.end).getTime() }))
    .filter((x) => x.s < d1 && x.f > d0)
    .map((x) => ({ e: x.e, top: Math.max(0, Math.round((x.s - d0) / 6e4)), end: Math.min(1440, Math.round((x.f - d0) / 6e4)) }))
    .map((x) => ({ ...x, end: Math.max(x.end, x.top + 15) }))
    .sort((a, b) => a.top - b.top || b.end - a.end);
  const out = [];
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const cols = [];
    for (const it of cluster) {
      let c = cols.findIndex((last) => last <= it.top);
      if (c < 0) { c = cols.length; cols.push(0); }
      cols[c] = it.end;
      it.col = c;
    }
    for (const it of cluster) { it.cols = cols.length; out.push(it); }
    cluster = [];
  };
  for (const it of items) {
    if (cluster.length && it.top >= clusterEnd) { flush(); clusterEnd = -1; }
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  if (cluster.length) flush();
  return out.map((x) => ({ event: x.e, top: x.top, height: x.end - x.top, col: x.col, cols: x.cols }));
}

/** Ids of timed events that overlap another one of the same person (a double booking). */
export function conflictsIn(events) {
  const timed = events.filter((e) => !e.allDay).map((e) => ({ k: e.key, o: e.owner || '', s: new Date(e.start).getTime(), f: new Date(e.end).getTime() }));
  const hit = new Set();
  for (let i = 0; i < timed.length; i++) for (let j = i + 1; j < timed.length; j++) {
    const a = timed[i], b = timed[j];
    if (a.o === b.o && a.s < b.f && b.s < a.f) { hit.add(a.k); hit.add(b.k); }
  }
  return hit;
}

/** Snap minutes to a step (15 by default). */
export const snap = (min, step = 15) => Math.round(min / step) * step;

/**
 * Move a timed event by `dMin` minutes (and `dDays` days), or resize its end
 * by `dMin` when `resize` is set. Returns the form values (see formFor) so
 * payloadOf can send them.
 */
export function shifted(event, { dMin = 0, dDays = 0, resize = false }) {
  const s = new Date(event.start), f = new Date(event.end);
  const ns = new Date(s), nf = new Date(f);
  if (resize) nf.setMinutes(nf.getMinutes() + dMin);
  else { ns.setMinutes(ns.getMinutes() + dMin); nf.setMinutes(nf.getMinutes() + dMin); }
  ns.setDate(ns.getDate() + dDays); nf.setDate(nf.getDate() + dDays);
  if (nf <= ns) nf.setTime(ns.getTime() + 15 * 60000);
  return { ...formFor(event, null), start: toInput(ns), end: toInput(nf) };
}

/** Move an all-day event by whole days. */
export function shiftedAllDay(event, dDays) {
  const f = formFor(event, null);
  return { ...f, startDay: iso(addDays(parseDate(f.startDay), dDays)), endDay: iso(addDays(parseDate(f.endDay), dDays)) };
}

/* ---------- Quick add: "lunch Fri 12 with Mom" ---------- */

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function clockFrom(h, m, ap, hint) {
  let hour = Number(h);
  const min = m ? Number(m) : 0;
  if (min > 59 || hour > 24) return null;
  if (ap) { const pm = ap[0].toLowerCase() === 'p'; if (hour > 12) return null; hour = (hour % 12) + (pm ? 12 : 0); }
  else if (hint === undefined && hour >= 1 && hour <= 6) hour += 12;
  else if (hint !== undefined && hint >= 12 && hour < 12 && hour >= 1) hour += 12;
  return hour * 60 + min;
}

/**
 * Turn a typed line into an event: a title, a day, a time range, all day.
 * Understands today, tomorrow, weekday names, "next Fri", "Dec 25", "12/25",
 * "3pm", "3-4:30pm", "at 12", "for 2h", "all day". Anything left is the title.
 * Bare hours 1 to 6 mean the afternoon, 7 to 11 the morning, 12 noon.
 * Returns { title, day (Date), allDay, startMin, endMin, found } where found
 * lists what was recognized, for the preview.
 */
export function parseQuick(text, now = new Date()) {
  let s = ` ${String(text || '').trim()} `;
  const found = [];
  const cut = (re, fn) => { const m = re.exec(s); if (!m) return false; s = s.replace(m[0], ' '); fn(m); return true; };
  let day = null;
  let allDay = false;
  let startMin = null;
  let endMin = null;
  let dur = null;
  const today = startOf(now);

  if (cut(/\s(all[- ]day)\s/i, () => { allDay = true; found.push('All day'); })) { /* flag */ }
  cut(/\s(today|tonight)\s/i, (m) => { day = today; if (/tonight/i.test(m[1]) && startMin === null) startMin = 19 * 60; });
  if (!day) cut(/\s(tomorrow|tmrw)\s/i, () => { day = addDays(today, 1); });
  if (!day) cut(/\s(?:(next)\s+)?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*\.?(?=\s)/i, (m) => {
    const want = WEEKDAYS.indexOf(m[2].slice(0, 3).toLowerCase());
    let n = (want - today.getDay() + 7) % 7;
    if (m[1] && n === 0) n = 7;
    day = addDays(today, n);
  });
  if (!day) cut(/\s(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?=\s)/i, (m) => {
    const d = new Date(today.getFullYear(), MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), Number(m[2]));
    if (d < today) d.setFullYear(d.getFullYear() + 1);
    day = d;
  });
  if (!day) cut(/\s(\d{1,2})\/(\d{1,2})(?=\s)/, (m) => {
    const d = new Date(today.getFullYear(), Number(m[1]) - 1, Number(m[2]));
    if (d < today) d.setFullYear(d.getFullYear() + 1);
    day = d;
  });

  cut(/\sfor\s+(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minutes)(?=\s)/i, (m) => { dur = Math.round(Number(m[1]) * (/^h/i.test(m[2]) ? 60 : 1)); });
  const range = /\s(?:at\s+|from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?\s*(?:-|–|to|until)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?(?=\s)/i;
  if (!cut(range, (m) => {
    const endAp = m[6] || m[3];
    const e = clockFrom(m[4], m[5], endAp);
    const sA = m[3] || (endAp && Number(m[1]) <= Number(m[4]) ? endAp : m[3]);
    const st = clockFrom(m[1], m[2], sA, e ?? undefined);
    if (st !== null && e !== null) { startMin = st; endMin = e; }
  })) {
    cut(/\s(?:at\s+|@\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)(?=\s)/i, (m) => { const v = clockFrom(m[1], m[2], m[3]); if (v !== null) startMin = v; });
    if (startMin === null) cut(/\s(?:at|@)\s*(\d{1,2})(?::(\d{2}))?(?=\s)/i, (m) => { const v = clockFrom(m[1], m[2], null); if (v !== null) startMin = v; });
    if (startMin === null) cut(/\s(\d{1,2}):(\d{2})(?=\s)/, (m) => { const v = clockFrom(m[1], m[2], null); if (v !== null) startMin = v; });
    // "lunch Fri 12": a bare number right after a day word is the hour.
    if (startMin === null && day) cut(/\s(\d{1,2})(?=\s*$|\s)/, (m) => { const v = Number(m[1]); if (v >= 1 && v <= 12) startMin = clockFrom(v, 0, null); else s += ` ${m[1]} `; });
  }
  if (/\bnoon\b/i.test(s)) { s = s.replace(/\bnoon\b/i, ' '); startMin = 12 * 60; }

  const title = s.replace(/\s+/g, ' ').replace(/^\s*(?:on|at|from)\s+/i, '').replace(/\s+(?:on|at|from|for)\s*$/i, '').trim();
  const d = day || today;
  if (day) found.push(day.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }));
  if (!allDay && startMin !== null) {
    if (endMin === null) endMin = startMin + (dur || 60);
    found.push(`${minLabel(startMin)} to ${minLabel(endMin)}`);
  } else if (!allDay && day === null && startMin === null) {
    /* nothing recognized: a plain title, defaulting to an all-day event today is surprising, so use the next hour */
  }
  const timed = !allDay && startMin !== null;
  return { title, day: d, allDay: allDay || (!timed && Boolean(day)), startMin: timed ? startMin : null, endMin: timed ? Math.min(endMin, 1440) : null, found, dayGiven: Boolean(day) };
}

/** "3 PM", "3:30 PM" for minutes after midnight. */
export function minLabel(min) {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: m ? '2-digit' : undefined });
}

/** A parsed quick-add as the Add event form values. */
export function formFromQuick(q, now = new Date()) {
  const base = formFor(null, q.day, now);
  const title = q.title;
  if (q.allDay) return { ...base, title, allDay: true, startDay: iso(q.day), endDay: iso(q.day) };
  if (q.startMin === null) return { ...base, title };
  const s = new Date(q.day); s.setHours(0, q.startMin, 0, 0);
  const e = new Date(q.day); e.setHours(0, q.endMin, 0, 0);
  return { ...base, title, start: toInput(s), end: toInput(e) };
}

/* ---------- Free together ---------- */

/**
 * Times on `day` when everyone listed is free for at least `minutes`,
 * between `from` and `to` hours. `events` are timed events from all people;
 * `people` are the owner names whose calendars count. All-day events are
 * ignored (a birthday doesn't make someone busy). Returns [{start, end}] in
 * minutes after midnight.
 */
export function freeTogether(events, day, people, { minutes = 60, from = 8, to = 21 } = {}) {
  const busy = layoutDay(events.filter((e) => people.includes(e.owner || '')), day)
    .map((x) => [x.top, x.top + x.height]).sort((a, b) => a[0] - b[0]);
  const free = [];
  let cursor = from * 60;
  for (const [s, f] of busy) {
    if (s - cursor >= minutes) free.push({ start: cursor, end: Math.min(s, to * 60) });
    cursor = Math.max(cursor, f);
  }
  if (to * 60 - cursor >= minutes) free.push({ start: cursor, end: to * 60 });
  return free.filter((g) => g.end - g.start >= minutes);
}

/** Owners in these events ("" is the person themselves). */
export const peopleIn = (events) => [...new Set(events.map((e) => e.owner || ''))];

/**
 * What to ask the server for. The day view fetches its whole week, so the
 * dial's week strip can show which days are busy and stepping a day is instant.
 */
export function fetchRange(view, anchor) {
  return rangeFor(view === 'day' ? 'week' : view, anchor);
}

/** The view whose steps the prefetch follows (a day view prefetches weeks). */
export const fetchView = (view) => (view === 'day' ? 'week' : view);
