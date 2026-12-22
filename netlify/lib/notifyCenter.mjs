/*
 * What reaches each person's phone, and when (netlify/lib/notify.mjs sends).
 *
 * Every app shares one ntfy topic per person. On top of that each person
 * decides, in Hive Account > Phone notifications:
 *   - which apps may notify them (`apps_off`),
 *   - quiet hours: anything that arrives then is held until they end,
 *   - their time zone, for both of those and for the morning batch.
 * Non-urgent reminders (`digest: true`) are held for one 9 AM batch, so the
 * morning brings one buzz, not five.
 *
 * Held notifications live in notify.queue; netlify/functions/notify-run.mjs
 * sends them when they are due, turns app events (notify.events, written by
 * database triggers) into notifications, and runs the morning checks.
 * Migration: supabase/migrations/20261202020000_notify_center.sql.
 */
import { admin } from './household.mjs';

/** The apps a person can switch on or off, in the order Hive lists them. */
export const APPS = [
  ['brain', 'Brain messages'],
  ['wren', 'Wren, the Workshop'],
  ['briefing', 'Morning briefing'],
  ['reminders', 'Event reminders'],
  ['tasks', 'Tasks'],
  ['drafts', 'Drafts from your email'],
  ['finances', 'Finances'],
  ['jobs', 'Job Search'],
  ['land', 'Land'],
  ['flights', 'Flight Watch'],
  ['auctions', 'Auction Watch'],
  ['folks', 'Folks'],
  ['wander', 'Wander'],
  ['den', 'Our Den'],
  ['kitchenhub', 'KitchenHub'],
  ['galaxyfarm', 'GalaxyFarm'],
  ['pool', 'House Sensors'],
  ['learnleaf', 'LearnLeaf'],
  ['sidequest', 'Side Quest'],
  ['ticketbooth', 'Ticket Booth'],
  ['cattlegraph', 'Cattle crawl'],
];
/**
 * What Wren may notify about, chosen in the Workshop. Each is its own switch, under the one Wren switch in Settings:
 * turning Wren off there silences all of them, whatever is chosen here.
 */
export const WREN_KINDS = [
  ['wren.asks', 'Things Wren would like from you'],
  ['wren.github', 'Wren pushing to GitHub'],
];
const APP_IDS = new Set([...APPS.map(([id]) => id), ...WREN_KINDS.map(([id]) => id)]);
export const isApp = (id) => typeof id === 'string' && APP_IDS.has(id);
/** 'wren.asks' belongs to 'wren'; a plain app has no parent. */
export const parentApp = (id) => (typeof id === 'string' && id.includes('.') ? id.split('.')[0] : null);

/** When nobody has said otherwise: everything on, quiet 10 PM to 7 AM, farm time. */
export const DEFAULT_PREFS = Object.freeze({ apps_off: [], quiet_start: 22, quiet_end: 7, time_zone: 'America/Chicago' });

/** The morning batch goes out at this time on each person's clock. */
export const DIGEST_HOUR = 9;
export const DIGEST_MINUTE = 10;

export function withDefaults(p) {
  if (!p || typeof p !== 'object') return { ...DEFAULT_PREFS };
  return {
    apps_off: Array.isArray(p.apps_off) ? p.apps_off.filter(isApp) : [],
    quiet_start: Number.isInteger(p.quiet_start) ? p.quiet_start : null,
    quiet_end: Number.isInteger(p.quiet_end) ? p.quiet_end : null,
    time_zone: validZone(p.time_zone) ? p.time_zone : DEFAULT_PREFS.time_zone,
  };
}

export function validZone(tz) {
  if (typeof tz !== 'string' || !/^[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz)) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

/* -------------------------------------------------------------- clocks -- */

/** { y, mo, d, h, mi } on the wall clock in `tz`. */
export function wall(date, tz) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(date);
  const g = (t) => Number(parts.find((p) => p.type === t)?.value);
  return { y: g('year'), mo: g('month'), d: g('day'), h: g('hour') % 24, mi: g('minute') };
}

/** `YYYY-MM-DD` in `tz`. */
export const dayIn = (date, tz) => { const w = wall(date, tz); return `${w.y}-${String(w.mo).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`; };

/** The instant that reads y-mo-d h:mi on a clock in `tz`. */
export function atWall(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess;
  // Two passes settle the offset, daylight saving changes included.
  for (let i = 0; i < 2; i++) {
    const w = wall(new Date(t), tz);
    const shown = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi);
    t += guess - shown;
  }
  return new Date(t);
}

/** The next DIGEST_HOUR:DIGEST_MINUTE in `tz` strictly after `now`. */
export function nextDigest(now, tz) {
  const w = wall(now, tz);
  let at = atWall(w.y, w.mo, w.d, DIGEST_HOUR, DIGEST_MINUTE, tz);
  if (at <= now) {
    const t = new Date(Date.UTC(w.y, w.mo - 1, w.d + 1));
    at = atWall(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), DIGEST_HOUR, DIGEST_MINUTE, tz);
  }
  return at;
}

/** Is `now` inside this person's quiet hours? */
export function inQuiet(now, p) {
  const { quiet_start: s, quiet_end: e } = p;
  if (!Number.isInteger(s) || !Number.isInteger(e) || s === e) return false;
  const h = wall(now, p.time_zone).h;
  return s < e ? h >= s && h < e : h >= s || h < e;
}

/** When this person's quiet hours end next (the top of quiet_end's hour). */
export function quietEnds(now, p) {
  const w = wall(now, p.time_zone);
  let at = atWall(w.y, w.mo, w.d, p.quiet_end, 0, p.time_zone);
  if (at <= now) {
    const t = new Date(Date.UTC(w.y, w.mo - 1, w.d + 1));
    at = atWall(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), p.quiet_end, 0, p.time_zone);
  }
  return at;
}

/** Priority 4 and up (urgent, like a sensor going offline) is never held for quiet hours. */
export const URGENT = 4;

/**
 * For one person and one notification: 'skip' (app switched off), or when
 * to send it: { now: true } or { hold: reason, due: Date }.
 *
 * A digest waits for the next 9:10 on the person's clock, except in the
 * morning after it (9:10 to noon), when it goes now: it's morning already, and
 * the farm-clock morning checks would otherwise land a day late for anyone
 * east of the farm.
 */
export function decide(p, { app, digest, priority }, now = new Date()) {
  if (app && (p.apps_off.includes(app) || p.apps_off.includes(parentApp(app)))) return { skip: true };
  const urgent = Number.isInteger(priority) && priority >= URGENT;
  if (digest && !urgent) {
    const w = wall(now, p.time_zone);
    const minutes = w.h * 60 + w.mi;
    const lateMorning = minutes >= DIGEST_HOUR * 60 + DIGEST_MINUTE && minutes < 12 * 60;
    if (!lateMorning) {
      const due = nextDigest(now, p.time_zone);
      return { hold: 'digest', due: inQuiet(due, p) ? quietEnds(due, p) : due };
    }
  }
  if (!urgent && inQuiet(now, p)) return { hold: 'quiet', due: quietEnds(now, p) };
  return { now: true };
}

/* ------------------------------------------------------------ batching -- */

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Several held notifications for one person as one: the only one as it is,
 * or a short list. `notes` are shaped notifications ({ title?, message, click?, tags? }).
 */
export function combine(notes, { hive = 'https://hive.flyingdoublemranch.com', morning = false } = {}) {
  if (notes.length === 1) return notes[0];
  const lines = notes.map((n) => {
    const first = String(n.message).split('\n')[0];
    return `• ${n.title ? `${n.title}: ` : ''}${first}`;
  });
  const shown = lines.slice(0, 8);
  if (lines.length > shown.length) shown.push(`…and ${lines.length - shown.length} more`);
  const clicks = new Set(notes.map((n) => n.click).filter(Boolean));
  const priority = Math.max(0, ...notes.map((n) => (Number.isInteger(n.priority) ? n.priority : 0)));
  return {
    ...(priority ? { priority } : {}),
    title: morning ? `Good morning: ${notes.length} things today` : `${notes.length} notifications while you were away`,
    message: clip(shown.join('\n'), 1000),
    click: clicks.size === 1 ? [...clicks][0] : hive,
    tags: [morning ? 'sunrise' : 'bell'],
  };
}

/* --------------------------------------------------------------- store -- */

export async function rpc(fn, args, a = admin()) {
  if (!a) throw Object.assign(new Error('Supabase is not set up for Hive'), { unconfigured: true });
  const res = await fetch(`${a.url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { ...a.headers, 'content-type': 'application/json', 'content-profile': 'core', 'accept-profile': 'core' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${fn} answered ${res.status}`);
  return res.json();
}

/** { uid: prefs } for these people, defaults filled in. Never throws: defaults when it can't read. */
export async function prefsFor(uids) {
  let rows = {};
  if (uids.length && admin()) {
    try { rows = (await rpc('notify_prefs_for', { uids })) || {}; } catch (e) { console.warn('[notify] prefs unread:', e.message); }
  }
  return Object.fromEntries(uids.map((u) => [u, withDefaults(rows[u])]));
}

export const holdNotes = (rows) => (rows.length ? rpc('notify_hold', { rows }) : 0);

/** Check and save what a person sent from Settings. Throws a readable reason. */
export function cleanPrefs(body) {
  const off = body?.apps_off;
  if (!Array.isArray(off) || !off.every(isApp)) throw Object.assign(new Error('apps_off must list apps Hive knows'), { status: 400 });
  const hour = (v) => (v === null ? null : Number.isInteger(v) && v >= 0 && v <= 23 ? v : NaN);
  const qs = hour(body.quiet_start ?? null), qe = hour(body.quiet_end ?? null);
  if (Number.isNaN(qs) || Number.isNaN(qe) || (qs === null) !== (qe === null)) {
    throw Object.assign(new Error('Quiet hours need a start and an end hour (0 to 23), or neither'), { status: 400 });
  }
  if (body.time_zone !== undefined && !validZone(body.time_zone)) throw Object.assign(new Error('Unknown time zone'), { status: 400 });
  return { apps_off: [...new Set(off)], quiet_start: qs, quiet_end: qe, time_zone: body.time_zone || DEFAULT_PREFS.time_zone };
}

export async function savePrefs(uid, p) {
  return withDefaults(await rpc('notify_prefs_set', {
    uid, apps_off_: p.apps_off, quiet_start_: p.quiet_start, quiet_end_: p.quiet_end, time_zone_: p.time_zone,
  }));
}
