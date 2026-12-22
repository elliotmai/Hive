/*
 * Flight Watch, the parts with no network: dates, the times Hive suggests for a
 * trip, whether everyone's calendar is clear for it, and the Google Flights
 * link. Used by the server (netlify/lib/hiveFlights*.mjs) and the screen
 * (Flights.jsx). Nothing here books or buys anything.
 */

export const AIRLINES = [
  ['AA', 'American'], ['WN', 'Southwest'], ['DL', 'Delta'], ['UA', 'United'], ['NK', 'Spirit'],
  ['F9', 'Frontier'], ['B6', 'JetBlue'], ['AS', 'Alaska'], ['G4', 'Allegiant'], ['SY', 'Sun Country'],
];
const BY_NAME = new Map(AIRLINES.map(([code, name]) => [name.toLowerCase(), code]));
const CODES = new Set(AIRLINES.map(([c]) => c));

/** "American, southwest, DL" → ['AA', 'WN', 'DL']; anything unknown is dropped. */
export function airlineCodes(input) {
  const list = Array.isArray(input) ? input : String(input ?? '').split(/[,;\n]/);
  const out = [];
  for (const raw of list) {
    const s = String(raw).trim();
    if (!s) continue;
    const code = CODES.has(s.toUpperCase()) ? s.toUpperCase() : BY_NAME.get(s.toLowerCase());
    if (code && !out.includes(code)) out.push(code);
  }
  return out;
}

export const airlineName = (code) => AIRLINES.find(([c]) => c === code)?.[1] || code;

/** "dfw, DAL" → ['DFW', 'DAL']; only three-letter airport codes. */
export function airportCodes(input) {
  const list = Array.isArray(input) ? input : String(input ?? '').split(/[,;\s]+/);
  const out = [];
  for (const raw of list) {
    const s = String(raw).trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(s) && !out.includes(s)) out.push(s);
  }
  return out;
}

/** First names, deduplicated, trimmed. */
export function names(input) {
  const list = Array.isArray(input) ? input : String(input ?? '').split(/[,;\n]/);
  const out = [];
  for (const raw of list) {
    const s = String(raw).trim().replace(/\s+/g, ' ').slice(0, 40);
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (d) => DAY.test(String(d || '')) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
export const addDays = (d, n) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
/** 0 = Sunday … 6 = Saturday. */
export const weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

/**
 * What Hive suggests for an event on [start, end] (days): fly the evening
 * before, fly back the morning after. "A Saturday and Sunday airshow" gives
 * Friday 7:00 PM out and Monday 8:00 AM back.
 */
export function proposeTimes(start, end, { outTime = '19:00', backTime = '08:00' } = {}) {
  if (!isDay(start)) return null;
  const last = isDay(end) && end >= start ? end : start;
  return { depart_at: `${addDays(start, -1)}T${outTime}`, return_at: `${addDays(last, 1)}T${backTime}` };
}

/**
 * The next `count` Friday-to-Sunday-ish windows from `from` (a day, today),
 * each as { out, back } days, with the trip length inside [minNights, maxNights].
 * `daysAhead` is how far to look.
 */
export function weekendWindows(from, { count = 4, daysAhead = 60, minNights = 1, maxNights = 4 } = {}) {
  if (!isDay(from)) return [];
  let d = from;
  while (weekday(d) !== 5) d = addDays(d, 1);
  const out = [];
  const nights = Math.min(Math.max(2, minNights), Math.max(minNights, maxNights));
  for (; out.length < count && daysBetween(from, d) <= daysAhead; d = addDays(d, 7)) {
    if (daysBetween(from, d) < 1) continue;
    out.push({ out: d, back: addDays(d, nights) });
  }
  return out;
}

/* -------------------------------------------------------- calendar fit -- */

const firstName = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase();

/** A wall-clock "YYYY-MM-DDTHH:mm" read in `tz`, as milliseconds. */
export function zoned(local, tz = 'America/Chicago') {
  const guess = Date.parse(`${local}:00Z`);
  const shown = (ms) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(ms).map((x) => [x.type, x.value]));
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  };
  const first = guess - (shown(guess) - guess);
  return first - (shown(first) - guess);
}

/**
 * Is everyone free for the whole trip? `events` are Hive Calendar events
 * ({ title, start, end, allDay, owner, mine, declined }); `who` are the first
 * names flying ("me" or an empty list means the person asking; `meName` is
 * theirs). A person with no events at all in view is "unknown": their
 * calendar may not be shared, so Hive says so rather than calling them free.
 * Returns { status: 'free' | 'busy' | 'unknown', conflicts, unknown, checked }.
 */
export function fitTrip({ depart_at: out, return_at: back }, who, events, { meName = '', tz = 'America/Chicago' } = {}) {
  const people = who?.length ? who : ['me'];
  const from = zoned(out, tz);
  const to = zoned(back, tz);
  const conflicts = [];
  const unknown = [];
  const checked = [];
  for (const p of people) {
    const isMe = p.toLowerCase() === 'me' || (meName && firstName(p) === firstName(meName));
    const mine = (events || []).filter((e) => (isMe ? e.mine : !e.mine && firstName(e.owner) === firstName(p)));
    const label = isMe ? (meName ? firstName(meName).replace(/^./, (c) => c.toUpperCase()) : 'You') : p;
    if (!mine.length) { unknown.push(label); continue; }
    checked.push(label);
    for (const e of mine) {
      if (e.declined) continue;
      let s; let f;
      if (e.allDay) { s = zoned(`${e.start}T00:00`, tz); f = zoned(`${e.end}T00:00`, tz); } else { s = Date.parse(e.start); f = Date.parse(e.end); }
      if (!(f > s) || !Number.isFinite(s)) continue;
      if (s < to && f > from) conflicts.push({ who: label, title: e.title || '(No title)', start: e.start, allDay: Boolean(e.allDay) });
    }
  }
  const status = conflicts.length ? 'busy' : unknown.length === people.length ? 'unknown' : 'free';
  return { status, conflicts: conflicts.slice(0, 6), unknown, checked };
}

/* ------------------------------------------------------------- display -- */

export const money = (n) => (n === null || n === undefined || n === '' ? '' : `$${Math.round(Number(n)).toLocaleString('en-US')}`);

/** "Fri Dec 19, 7:00 PM" from "2026-12-19T19:00". */
export function whenLabel(local) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(local || ''));
  if (!m) return '';
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`);
  const day = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(d);
  const h = Number(m[4]);
  return `${day}, ${h % 12 || 12}:${m[5]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "Fri 7:00 PM" from "2026-12-19T19:00". */
export function dayTime(local) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(String(local || ''));
  if (!m) return '';
  const day = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(new Date(`${m[1]}T12:00:00Z`));
  const h = Number(m[2]);
  return `${day} ${h % 12 || 12}:${m[3]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "Nate could fly Fri 7:00 PM and be back Mon 8:00 AM." */
export function planLine({ who, depart_at: out, return_at: back }) {
  const sub = who?.length ? who.join(' and ') : 'You';
  return `${sub} could fly ${dayTime(out)} and be back ${dayTime(back)}.`;
}

/** A Google Flights search for the dates, to look at real flights and book yourself. */
export function flightsLink({ origin, dest, depart_at: out, return_at: back }) {
  const q = `Flights from ${origin || 'DFW'} to ${dest} on ${String(out).slice(0, 10)} through ${String(back).slice(0, 10)}`;
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}`;
}

export const FIT_LABEL = { free: 'Everyone is free', busy: 'Calendar conflict', unknown: 'Calendar not checked' };
export const STATUSES = [['new', 'New'], ['saved', 'Saved'], ['approved', 'Trip made'], ['dismissed', 'Passed']];

/* ------------------------------------------------- prices and offers -- */

const quantile = (sorted, q) => {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos); const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};

/**
 * Is this price good? Only from stored checks: `history` is [{ at, low }], one
 * point per search run (the lowest fare that run found). Under three points there
 * is no usual to compare with, so it returns null and the screen says so.
 * verdict: 'lowest' (at or below every check), 'good' (in the cheapest quarter),
 * 'high' (in the priciest quarter) or 'usual'.
 */
export function priceStats(history, current) {
  const pts = (history || []).map((h) => Number(h.low)).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (pts.length < 3) return null;
  const p25 = Math.round(quantile(pts, 0.25));
  const p75 = Math.round(quantile(pts, 0.75));
  const cur = Number(current);
  const verdict = !Number.isFinite(cur) ? 'usual' : cur <= pts[0] ? 'lowest' : cur <= p25 ? 'good' : cur >= p75 ? 'high' : 'usual';
  return { count: pts.length, low: pts[0], high: pts[pts.length - 1], usual: [p25, p75], median: Math.round(quantile(pts, 0.5)), verdict };
}

/**
 * Group stored offers (flights.offers rows) by chance. Each chance gets the offers
 * from its latest search run (cheapest first) and its history, one point per run.
 * `rows` need { dedupe, batch, seen_at, price, ... }. Returns Map dedupe → { offers, history }.
 */
export function offersByChance(rows) {
  const byKey = new Map();
  for (const r of rows || []) {
    if (!byKey.has(r.dedupe)) byKey.set(r.dedupe, new Map());
    const runs = byKey.get(r.dedupe);
    if (!runs.has(r.batch)) runs.set(r.batch, { at: String(r.seen_at), offers: [] });
    runs.get(r.batch).offers.push(r);
  }
  const out = new Map();
  for (const [key, runs] of byKey) {
    const list = [...runs.values()].sort((a, b) => a.at.localeCompare(b.at));
    const latest = list[list.length - 1];
    const offers = latest.offers
      .map((o) => ({ price: Number(o.price), airline: o.airline || '', number: o.number || '', from: o.origin || '', to: o.dest || '', depart_at: o.depart_at || '', arrive_at: o.arrive_at || '', stops: Number(o.stops) || 0 }))
      .sort((a, b) => a.price - b.price || a.stops - b.stops);
    const history = list.slice(-12).map((run) => ({ at: run.at, low: Math.min(...run.offers.map((o) => Number(o.price))) }));
    out.set(key, { offers, history, latestAt: latest.at });
  }
  return out;
}

/**
 * Can this watch be searched now, and if not, why? The reason is shown on the
 * disabled button. `source` is { live, used, cap } from the load; `running` is a look in progress.
 */
export function searchStatus(source, { running = false } = {}) {
  if (running) return { ok: false, reason: 'A look is running. Try again when it finishes.' };
  if (!source?.live) return { ok: false, reason: 'Add a SerpApi key to check fares.' };
  if ((source.used ?? 0) >= (source.cap ?? 240)) return { ok: false, reason: `All ${source.cap ?? 240} searches for this month are used. Hive can search again next month.` };
  return { ok: true, reason: '' };
}

/** A watch with a home airport and at least one destination can have its fares searched. */
export function watchSearchable(w) {
  if (!w?.from_airports?.length) return { ok: false, reason: 'Add the airport you fly from.' };
  if (!w?.to_airports?.length) return { ok: false, reason: 'Searching fares needs a destination airport. Event watches are checked each morning.' };
  return { ok: true, reason: '' };
}
