/*
 * The Folks tool's plain functions (folksModel.test.js): when a date next
 * comes round, who is due a reach-out, search, and which reminders to send.
 * Dates are 'YYYY-MM-DD' strings and all the arithmetic is in UTC days, so a
 * phone's time zone can never move a birthday by a day. The server uses these
 * too (netlify/lib/hiveFolks.mjs, netlify/functions/folks-run.mjs).
 */
const DAY = 86400000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const parse = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fmt = (ms) => new Date(ms).toISOString().slice(0, 10);
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Whole days from `from` to `to` (both 'YYYY-MM-DD'). */
export const daysBetween = (from, to) => Math.round((parse(to) - parse(from)) / DAY);

/** Today in a time zone, as 'YYYY-MM-DD'. */
export function todayIn(tz = 'America/Chicago', now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The next time a month and day comes round on or after `today`: { date, days, year }. Feb 29 falls on Feb 28 in other years. */
export function nextOccurrence({ month, day }, today) {
  const y0 = Number(today.slice(0, 4));
  for (const y of [y0, y0 + 1]) {
    const d = month === 2 && day === 29 && !isLeap(y) ? 28 : day;
    const date = `${String(y).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const days = daysBetween(today, date);
    if (days >= 0) return { date, days, year: y };
  }
  return null;
}

/** "Mar 4" for a month and day. */
export const dayLabel = ({ month, day }) => `${MONTHS[month - 1]} ${day}`;

/** "tomorrow", "today", "in 5 days". */
export const whenLabel = (days) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);

/** What a date is called: "Birthday", "Anniversary", or its own label. */
export const dateName = (d) => d.label || (d.kind === 'birthday' ? 'Birthday' : d.kind === 'anniversary' ? 'Anniversary' : 'Date');

/** "turning 40" for a birthday with a birth year, "12 years" for an anniversary with a year; else ''. */
export function milestone(d, year) {
  if (!d.year) return '';
  const n = year - d.year;
  if (n <= 0) return '';
  return d.kind === 'birthday' ? `turning ${n}` : d.kind === 'anniversary' ? `${n} years` : '';
}

/** Dates coming up within `window` days, soonest first: [{ ...date, person, days, on, note }]. */
export function upcoming(people, dates, today, window = 45) {
  const by = new Map(people.filter((p) => !p.archived).map((p) => [p.id, p]));
  const out = [];
  for (const d of dates) {
    const person = by.get(d.person_id);
    if (!person) continue;
    const next = nextOccurrence(d, today);
    if (next && next.days <= window) out.push({ ...d, person, days: next.days, on: next.date, note: milestone(d, next.year) });
  }
  return out.sort((a, b) => a.days - b.days || a.person.name.localeCompare(b.person.name));
}

/** People overdue for a reach-out, most overdue first: [{ person, since, overdue }]. `since` is days since you last talked. */
export function reachOuts(people, today) {
  const out = [];
  for (const p of people) {
    if (p.archived || !p.reach_every_days) continue;
    const base = p.last_talked || String(p.created_at || today).slice(0, 10);
    const since = daysBetween(base, today);
    const overdue = since - p.reach_every_days;
    if (overdue >= 0) out.push({ person: p, since, overdue });
  }
  return out.sort((a, b) => b.overdue - a.overdue || a.person.name.localeCompare(b.person.name));
}

/** "3 weeks", "5 months", "a year": a gap in days, in words. */
export function gapLabel(days) {
  if (days < 14) return `${days} day${days === 1 ? '' : 's'}`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  if (days < 365) return `${Math.round(days / 30)} months`;
  const y = Math.round(days / 365);
  return y === 1 ? 'a year' : `${y} years`;
}

/** People matching a search, by name or relationship; archived ones only when asked. */
export function filterPeople(people, { query = '', archived = false } = {}) {
  const q = query.trim().toLowerCase();
  return people
    .filter((p) => Boolean(p.archived) === archived)
    .filter((p) => !q || `${p.name} ${p.relationship}`.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Up to two letters for a person's circle. */
export function initials(name) {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}

/** Monday of the week `today` falls in, 'YYYY-MM-DD'. */
export function weekOf(today) {
  const ms = parse(today);
  const dow = (new Date(ms).getUTCDay() + 6) % 7;
  return fmt(ms - dow * DAY);
}

/**
 * The reminders to send today: a heads-up 7 days and 1 day before each date,
 * and on Mondays one gentle "who to reach out to" note. Each carries a `key`
 * that stays the same for the same reminder, so a repeated run sends nothing
 * twice. Messages never say what a gift idea is: only how many are saved.
 */
export function pingsFor({ people, dates, gifts = [] }, today) {
  const out = [];
  const ideas = new Map();
  for (const g of gifts) if (g.status === 'idea') ideas.set(g.person_id, (ideas.get(g.person_id) || 0) + 1);
  for (const d of upcoming(people, dates, today, 7)) {
    if (d.days !== 7 && d.days !== 1) continue;
    const n = ideas.get(d.person_id) || 0;
    const what = d.kind === 'other' ? dateName(d) : dateName(d).toLowerCase();
    const extra = d.note ? ` (${d.note})` : '';
    out.push({
      key: `date:${d.id}:${d.on}:${d.days}`,
      title: d.days === 1 ? 'Tomorrow' : 'Coming up',
      message: `${d.person.name}${d.kind === 'other' ? ': ' : "'s "}${what} is ${whenLabel(d.days)}${extra}.${n ? ` You saved ${n} gift idea${n === 1 ? '' : 's'}.` : ''}`,
    });
  }
  if (new Date(parse(today)).getUTCDay() === 1) {
    const due = reachOuts(people, today).slice(0, 3);
    if (due.length) {
      out.push({
        key: `reach:${weekOf(today)}`,
        title: 'Reach out',
        message: `It has been a while: ${due.map((r) => `${r.person.name} (${gapLabel(r.since)})`).join(', ')}.`,
      });
    }
  }
  return out;
}

/**
 * Dates as read-only all-day events for the Calendar tool, for days in
 * [from, to) ('YYYY-MM-DD'). They carry the same fields a Google event does,
 * under their own pseudo account ("folks"), so Calendar's legend can switch
 * them off like any account. Folks stays the one place the dates live.
 */
export function folksEvents(people, dates, from, to) {
  const by = new Map(people.filter((p) => !p.archived).map((p) => [p.id, p]));
  const y0 = Number(from.slice(0, 4));
  const y1 = Number(to.slice(0, 4));
  const out = [];
  for (const d of dates) {
    const person = by.get(d.person_id);
    if (!person) continue;
    for (let y = y0; y <= y1; y += 1) {
      const day = d.month === 2 && d.day === 29 && !isLeap(y) ? 28 : d.day;
      const on = `${String(y).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (on < from || on >= to) continue;
      const what = d.kind === 'other' ? `${person.name}: ${d.label || 'Date'}` : `${person.name}'s ${dateName(d).toLowerCase()}`;
      const turning = milestone(d, y);
      out.push({
        key: `folks:${d.id}:${on}`, id: d.id, accountId: 'folks', account: 'Folks', color: 'coral', owner: 'You', mine: true, canWrite: false,
        title: turning ? `${what} (${turning})` : what, allDay: true, start: on, end: fmt(parse(on) + DAY), location: '', link: '', declined: false,
      });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

/** The sky's rings, from the center out: how long since you last talked. */
export const SKY_RINGS = [
  { max: 7, label: 'This week' },
  { max: 30, label: 'This month' },
  { max: 90, label: 'This season' },
  { max: Infinity, label: 'Longer' },
];
const BANDS = [[0.32, 0.4], [0.48, 0.56], [0.64, 0.72], [0.8, 0.86]];
/** Where the sky draws its orbit lines: between the bands. */
export const SKY_ORBITS = [0.44, 0.6, 0.76, 0.93];
/** Closest two stars may sit, as a fraction of the sky's radius: 46px on the smallest sky (a phone, about 330px across). */
const SKY_GAP = 46 / 165;
const hashOf = (s) => [...String(s)].reduce((h, c) => (Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0), 2166136261);

/**
 * Where each person sits in the Folks sky. Closer to the center means you
 * talked more recently; never talked sits on the outer ring. A person with a
 * date within `soonDays` gets `soon` (drawn with a ring). Stars never touch: the
 * sky holds as many as fit (at most `max`) and keeps the ones that matter now (a date soon, overdue for
 * a catch-up, talked recently) and `hidden` says how many are only in the list.
 * Positions are fractions of the sky's radius; x and y are -1..1 from the center.
 * An angle comes from the name, so a star doesn't jump between visits.
 */
export function skyLayout(people, dates, today, { max = 36, soonDays = 14 } = {}) {
  const live = people.filter((p) => !p.archived);
  const next = new Map();
  for (const d of upcoming(live, dates, today, 366)) if (!next.has(d.person_id)) next.set(d.person_id, d);
  const overdue = new Set(reachOuts(live, today).map((r) => r.person.id));
  const rows = live.map((p) => {
    const since = p.last_talked ? Math.max(0, daysBetween(p.last_talked, today)) : null;
    const n = next.get(p.id);
    const soon = !!n && n.days <= soonDays;
    const ring = since === null ? 3 : SKY_RINGS.findIndex((r) => since <= r.max);
    const score = (soon ? 1000 - n.days : 0) + (overdue.has(p.id) ? 500 : 0) + (since === null ? 0 : Math.max(0, 400 - since));
    return { person: p, since, ring, soon, next: n || null, overdue: overdue.has(p.id), score };
  });
  // Most important first. Each person has a home angle from their id (so a star doesn't jump
  // between visits) and a radius from how recently you talked, within their ring's band (closer
  // is more recent). If the home spot is taken, the nearest free spot on the ring; if the ring
  // is full, they wait in the list.
  const out = [];
  const shown = [];
  for (const r of rows.sort((a, b) => b.score - a.score || a.person.name.localeCompare(b.person.name))) {
    if (shown.length >= max) break;
    const [lo, hi] = BANDS[r.ring];
    const lower = r.ring === 0 ? 0 : SKY_RINGS[r.ring - 1].max;
    const upper = SKY_RINGS[r.ring].max;
    const t = r.since === null ? 1 : upper === Infinity ? Math.min(1, (r.since - lower) / 365) : (r.since - lower) / Math.max(1, upper - lower);
    const radius = lo + (hi - lo) * Math.min(1, Math.max(0, t));
    const home = ((hashOf(r.person.id) % 3600) / 3600) * Math.PI * 2;
    let spot = null;
    for (let k = 0; k <= 90 && !spot; k += 1) {
      for (const sign of k ? [1, -1] : [1]) {
        const angle = home + sign * k * (Math.PI / 90);
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        if (out.every((o) => Math.hypot(o.x - x, o.y - y) >= SKY_GAP)) { spot = { angle, x, y }; break; }
      }
    }
    if (!spot) continue;
    out.push({ ...r, radius, ...spot });
    shown.push(r);
  }
  return { stars: out, hidden: live.length - shown.length };
}

/** The person the sky opens on: a date soon, else most overdue, else the most recent catch-up. */
export function skyFocus(stars) {
  if (!stars.length) return null;
  const soon = stars.filter((s) => s.soon).sort((a, b) => a.next.days - b.next.days)[0];
  if (soon) return soon.person.id;
  const due = stars.filter((s) => s.overdue).sort((a, b) => (b.since ?? 1e9) - (a.since ?? 1e9))[0];
  if (due) return due.person.id;
  return [...stars].sort((a, b) => (a.since ?? 1e9) - (b.since ?? 1e9))[0].person.id;
}

/** "Birthday tomorrow, turning 78": a person's next date in words, or ''. */
export const nextLine = (n) => (n ? `${dateName(n)} ${whenLabel(n.days)}${n.note ? `, ${n.note}` : ''}` : '');

/** The Hive map island's line: how many dates fall in the next week ("2 soon"), or null. Only a count, never a name. */
export function islandSoon(cache, today) {
  if (!cache?.people || !cache?.dates) return null;
  const n = upcoming(cache.people, cache.dates, today, 7).length;
  return n ? `${n} soon` : null;
}
