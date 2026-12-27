/*
 * The work behind netlify/functions/notify-run.mjs, every two minutes:
 *
 *   1. App events → notifications. Database triggers note what happened in
 *      an app (notify.events; supabase/migrations/20261202020000_notify_center.sql):
 *        wander     a trip or one of its events changed, a new poll, someone
 *                   added you to a trip                      → the trip's travelers
 *        den        your partner answered today's question  → the other partner
 *        sidequest  a friend invited you to a game          → that friend
 *        kitchenhub someone added to the shopping list      → the rest of the household
 *        pool       a sensor went offline                   → the sensors' household
 *      Several of the same kind for one person in one run become one
 *      notification ("Eli added milk, eggs and 2 more to the shopping list").
 *   2. Held notifications that are due (the 9 AM batch, quiet hours ending),
 *      one per person.
 *   3. Once a morning, just before the batch: LearnLeaf work due tomorrow,
 *      today or overdue, a freeze warning for the house, and "still on
 *      hold?" for Brain asks parked a week or more, and the morning briefing
 *      (today's calendar, dinner and farm chores). All join the batch.
 *
 * Notification text says what happened and who did it, never what someone
 * wrote: a Den answer's text never leaves Our Den.
 */
import { notify } from './notify.mjs';
import { combine, dayIn, nextDigest, rpc, wall } from './notifyCenter.mjs';
import { admin, adminRead, householdMembers } from './household.mjs';
import { asUser, passHeader } from './hiveUser.mjs';
import { env, getJson, urls } from './shared.mjs';
import { runBriefing } from './briefing.mjs';
import { runReminders } from './reminders.mjs';
import { runTaskReminders } from './taskReminders.mjs';

export const SITES = {
  hive: () => env('URL', 'https://hive.flyingdoublemranch.com').replace(/\/$/, ''),
  wander: () => env('WANDER_URL', 'https://wander.flyingdoublemranch.com'),
  den: () => urls.ourden(),
  sidequest: () => env('SIDEQUEST_URL', 'https://sidequest.flyingdoublemranch.com'),
  kitchen: () => env('KITCHEN_APP_URL', 'https://kitchen.flyingdoublemranch.com'),
  pool: () => env('POOL_URL', 'https://sensors.flyingdoublemranch.com'),
  learnleaf: () => urls.learnleaf(),
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const lowerFirst = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);
const list = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/* ------------------------------------------------------- 1. app events -- */

/**
 * The people an event is for, and what each should read. Returns items
 * { to, app, group, title, line, click, tags, priority?, merge? } where `group`
 * keys what may be merged for one person in one run.
 */
export async function itemsFor(ev, look) {
  const r = ev.ref || {};
  const not = (uid) => uid && uid !== ev.actor;
  if (ev.app === 'wander' && r.trip_id) {
    const trip = await look.trip(r.trip_id);
    const name = trip?.name || 'Your trip';
    const click = `${SITES.wander()}/trips/${encodeURIComponent(r.trip_id)}`;
    if (ev.kind === 'added') {
      if (!UUID.test(String(r.user_id))) return [];
      const who = ev.actor ? await look.name(ev.actor) : 'Someone';
      return [{ to: r.user_id, app: 'wander', group: `added:${r.trip_id}`, title: name, line: `${who} added you to ${name}`, click, tags: ['airplane'] }];
    }
    // 'activity_private' is about an event only some of them can see (wander.event_viewers).
    if (ev.kind === 'activity' || (ev.kind === 'activity_private' && Array.isArray(r.viewers))) {
      const allowed = (uid) => ev.kind === 'activity' || r.viewers.includes(uid);
      const who = r.actor_name || (ev.actor ? await look.name(ev.actor) : 'Someone');
      const line = r.entity === 'poll' ? `${who} started a poll: ${lowerFirst(r.summary || 'vote in Wander')}` : `${who} ${lowerFirst(r.summary || 'changed the trip')}`;
      return (trip?.members || []).filter(not).filter(allowed).map((to) => ({ to, app: 'wander', group: `trip:${r.trip_id}`, title: name, line, click, tags: ['airplane'] }));
    }
  }
  if (ev.app === 'den' && ev.kind === 'answered' && r.couple_id) {
    const who = await look.name(ev.actor);
    return (await look.partners(r.couple_id)).filter(not).map((to) => ({
      to, app: 'den', group: `answered:${r.day}`, title: 'Our Den', line: `${who} answered today’s question. Answer yours to see it.`,
      click: `${SITES.den()}/`, tags: ['speech_balloon'],
    }));
  }
  if (ev.app === 'sidequest' && ev.kind === 'invite' && UUID.test(String(r.to))) {
    const who = r.from_name || 'A friend';
    return [{
      to: r.to, app: 'sidequest', group: `invite:${r.code}`, title: 'Side Quest', line: `${who} invited you to a game${r.pack ? ` (${r.pack})` : ''}`,
      click: `${SITES.sidequest()}/join/${encodeURIComponent(r.code || '')}`, tags: ['game_die'],
    }];
  }
  if (ev.app === 'kitchenhub' && ev.kind === 'shopping' && r.household_id) {
    const who = await look.name(ev.actor);
    return (await look.household(r.household_id)).filter(not).map((to) => ({
      to, app: 'kitchenhub', group: `shopping:${ev.actor}`, title: 'Shopping list', line: r.name || 'something',
      merge: (names) => `${who} added ${names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : list(names)} to the shopping list`,
      click: `${SITES.kitchen()}/shopping-list`, tags: ['shopping_cart'],
    }));
  }
  if (ev.app === 'pool' && ev.kind === 'offline' && r.household_id) {
    return (await look.household(r.household_id)).map((to) => ({
      to, app: 'pool', group: 'offline', title: 'House Sensors', line: r.name || 'A sensor', priority: 4,
      merge: (names) => `${list(names)} ${names.length > 1 ? 'have' : 'has'} gone quiet for 20 minutes. Check the sensors and the Pi.`,
      click: `${SITES.pool()}/`, tags: ['warning'],
    }));
  }
  return [];
}

/** Items for one person and group → one notification. */
export function mergeItems(items) {
  const first = items[0];
  const lines = [...new Set(items.map((i) => i.line))];
  let message;
  if (first.merge) message = first.merge(lines);
  else if (lines.length === 1) message = lines[0];
  else message = `${lines.slice(0, 5).map((l) => `• ${l}`).join('\n')}${lines.length > 5 ? `\n…and ${lines.length - 5} more` : ''}`;
  return { title: first.title, message, click: first.click, tags: first.tags, app: first.app, ...(first.priority ? { priority: first.priority } : {}) };
}

function lookups() {
  const names = new Map(), homes = new Map(), trips = new Map(), dens = new Map();
  const memo = (m, k, fn) => (m.has(k) ? m.get(k) : (m.set(k, fn().catch(() => null)), m.get(k)));
  return {
    name: (uid) => memo(names, uid, async () => {
      if (!UUID.test(String(uid))) return 'Someone';
      const [p] = await adminRead(`profiles?select=display_name,email&id=eq.${uid}`, 'core');
      return p?.display_name?.trim() || p?.email?.split('@')[0] || 'Someone';
    }).then((x) => x || 'Someone'),
    household: (hid) => memo(homes, hid, async () => (await householdMembers(hid)).map((m) => m.id)).then((x) => x || []),
    trip: (id) => memo(trips, id, () => rpc('notify_trip', { trip: id })),
    partners: (id) => memo(dens, id, () => rpc('notify_den_partners', { couple: id })).then((x) => x || []),
  };
}

export async function runEvents({ take = (n) => rpc('notify_take_events', { max_: n }), look = lookups(), send = notify } = {}) {
  const events = (await take(200)) || [];
  if (!events.length) return { events: 0, sent: 0 };
  const groups = new Map();
  for (const ev of events) {
    let items = [];
    try { items = await itemsFor(ev, look); } catch (e) { console.warn('[notify-run] an event was skipped:', e.message); }
    for (const it of items) {
      const k = `${it.to}|${it.app}|${it.group}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    }
  }
  let sent = 0;
  for (const items of groups.values()) {
    try {
      const out = await send({ user: items[0].to }, mergeItems(items));
      sent += out.sent + out.queued;
    } catch (e) { console.warn('[notify-run] could not notify:', e.message); }
  }
  return { events: events.length, sent };
}

/* ------------------------------------------------- 2. held, now due -- */

export const MAX_TRIES = 6;

export async function runDue({
  take = (n) => rpc('notify_take_due', { max_: n }), publishTo = sendNow, rehold = (rows) => rpc('notify_hold', { rows }), now = () => new Date(),
} = {}) {
  const due = (await take(500)) || [];
  const byPerson = new Map();
  for (const row of due) {
    if (!byPerson.has(row.user_id)) byPerson.set(row.user_id, []);
    byPerson.get(row.user_id).push(row);
  }
  let sent = 0, retried = 0;
  for (const [uid, rows] of byPerson) {
    const note = combine(rows.map((r) => r.note), { hive: SITES.hive(), morning: rows.some((r) => r.reason === 'digest') });
    let ok = false;
    try { ok = (await publishTo(uid, note)).sent > 0; } catch (e) { console.warn('[notify-run] a held notification failed:', e.message); }
    if (ok) { sent += 1; continue; }
    // ntfy didn't take it: hold it again for ten minutes, a few times, rather than lose it.
    const again = rows.map((r) => ({ ...r, note: { ...r.note, tries: (r.note.tries || 0) + 1 } })).filter((r) => r.note.tries < MAX_TRIES);
    if (again.length) {
      const due_at = new Date(now().getTime() + 10 * 60000).toISOString();
      try { await rehold(again.map((r) => ({ user_id: r.user_id, app: r.app ?? null, reason: r.reason, note: r.note, due_at }))); retried += again.length; }
      catch (e) { console.error('[notify-run] could not hold again:', e.message); }
    }
  }
  return { due: due.length, people: byPerson.size, sent, retried };
}

/** Straight to the phone: it already waited for its time, and its app was checked when it was held. */
const sendNow = (uid, note) => notify({ user: uid }, note, { prefs: async (ids) => Object.fromEntries(ids.map((id) => [id, { apps_off: [], quiet_start: null, quiet_end: null }])) });

/* --------------------------------------------- 3. the morning checks -- */

export const HOLD_ASK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Brain asks put on hold whose week is up (since they were held, or last
 * asked about), as one notification per person: [{ to, note, nodes }].
 * Each piece of work once, however many nodes it reports as.
 */
export function holdsDue(rows, now = new Date(), hive = SITES.hive()) {
  const per = new Map();
  for (const n of rows) {
    const a = n.attrs || {};
    const since = Math.max(Date.parse(a.held_at || '') || 0, Date.parse(a.held_asked_at || '') || 0);
    if (!since || !n.owner_id || now.getTime() - since < HOLD_ASK_MS) continue;
    if (Date.parse(a.cleared_at || '') >= Date.parse(a.held_at || '')) continue; // Done since: not held
    if (!per.has(n.owner_id)) per.set(n.owner_id, { works: new Map(), nodes: [] });
    const p = per.get(n.owner_id);
    p.nodes.push(n);
    const k = a.url || n.id;
    if (!p.works.has(k)) p.works.set(k, String(n.title || 'Something you parked').trim());
  }
  return [...per].map(([to, p]) => {
    const titles = [...p.works.values()];
    const shown = titles.slice(0, 6).map((t) => `• ${t}`);
    if (titles.length > shown.length) shown.push(`…and ${titles.length - shown.length} more`);
    return {
      to, nodes: p.nodes,
      note: {
        title: titles.length === 1 ? 'Still on hold?' : `Still on hold? ${titles.length} things`,
        message: `${shown.join('\n')}\nOpen Brain in Hive to bring ${titles.length === 1 ? 'it' : 'one'} back or mark it Done. Nothing to do if it stays parked.`,
        click: `${hive}/`, tags: ['pause_button'], app: 'brain', digest: true,
      },
    };
  });
}

/** Once a morning: ask about Brain asks that have sat on hold for a week, then wait another week. */
export async function runHolds({ now = new Date(), read = () => adminRead('nodes?select=id,owner_id,title,attrs&attrs->>held_at=not.is.null&limit=1000', 'brain'), mark = markAsked, send = notify } = {}) {
  const due = holdsDue((await read()) || [], now);
  let sent = 0;
  for (const d of due) {
    try {
      const out = await send({ user: d.to }, d.note);
      sent += out.sent + out.queued;
      await Promise.all(d.nodes.map((n) => mark(n, now.toISOString())));
    } catch (e) { console.warn('[notify-run] hold check for a person failed:', e.message); }
  }
  return sent;
}

async function markAsked(node, at, a = admin()) {
  const res = await fetch(`${a.url}/rest/v1/nodes?id=eq.${encodeURIComponent(node.id)}`, {
    method: 'PATCH',
    headers: { ...a.headers, 'content-type': 'application/json', 'content-profile': 'brain', prefer: 'return=minimal' },
    body: JSON.stringify({ attrs: { ...(node.attrs || {}), held_asked_at: at } }),
  });
  if (!res.ok) throw new Error(`could not mark a held ask (${res.status})`);
}

const HOME_TZ = () => env('HOME_TZ', 'America/Chicago');

/** True in the few minutes before the 9:10 batch on the farm's clock, once a day per job. */
export async function morningSlot(job, now, { once = (j, d) => rpc('notify_once', { job_: j, day_: d }) } = {}) {
  // Returns the day it claimed (truthy), so a failed job can give it back.
  const tz = HOME_TZ();
  const w = wall(now, tz);
  const minutes = w.h * 60 + w.mi;
  if (minutes < 8 * 60 + 45 || minutes > 9 * 60 + 6) return false;
  const day = dayIn(now, tz);
  return (await once(job, day)) ? day : false;
}

/** LearnLeaf: what is due tomorrow, today, or overdue, for everyone with a LearnLeaf account. */
export function learnleafNote(s) {
  const today = s?.today;
  if (!today) return null;
  const tomorrow = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10) + 1)).toISOString().slice(0, 10);
  const names = (ts) => ts.map((t) => t.taskName || 'A task');
  const overdue = s.overdue || [], dueToday = s.dueToday || [], dueTomorrow = (s.upcoming || []).filter((t) => t.taskDueDate === tomorrow);
  const parts = [];
  if (overdue.length) parts.push(`Overdue: ${overdue.length > 3 ? `${overdue.length} tasks` : list(names(overdue))}`);
  if (dueToday.length) parts.push(`Due today: ${dueToday.length > 3 ? `${dueToday.length} tasks` : list(names(dueToday))}`);
  if (dueTomorrow.length) parts.push(`Due tomorrow: ${dueTomorrow.length > 3 ? `${dueTomorrow.length} tasks` : list(names(dueTomorrow))}`);
  if (!parts.length) return null;
  return { title: 'LearnLeaf', message: parts.join('\n'), click: `${SITES.learnleaf()}/`, tags: ['books'], app: 'learnleaf', digest: true };
}

export async function runLearnleaf({ people = () => rpc('notify_people', {}), fetchSummary, send = notify } = {}) {
  const everyone = [...new Map(((await people()) || []).filter((p) => p.email).map((p) => [p.user_id, p])).values()];
  const summary = fetchSummary || ((p) => getJson(`${urls.learnleaf()}/api/summary`, {
    headers: passHeader({ uid: p.user_id, email: p.email, email_verified: true, name: p.name }, 'learnleaf'),
  }, 12000));
  let sent = 0;
  for (const p of everyone) {
    let s;
    try { s = await summary(p); } catch { continue; } // no LearnLeaf account, or it's down: nothing to say
    const note = learnleafNote(s);
    if (!note) continue;
    try { const out = await send({ user: p.user_id }, note); sent += out.queued + out.sent; } catch (e) { console.warn('[notify-run] learnleaf:', e.message); }
  }
  return { people: everyone.length, sent };
}

/** Freeze tonight, from the farm's forecast. */
export async function homePlace() {
  try {
    const r = await asUser(null, 'galaxyfarm', 'GALAXYFARM_TOKEN', (headers) => getJson(`${urls.galaxyfarm()}/api/board/v1`, { headers }));
    const p = r?.property;
    if (Number.isFinite(p?.lat) && Number.isFinite(p?.lon)) return { lat: p.lat, lon: p.lon, tz: p.timezone || HOME_TZ() };
  } catch { /* fall back to the env */ }
  const lat = parseFloat(env('HOME_LAT')), lon = parseFloat(env('HOME_LON'));
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, tz: HOME_TZ() } : null;
}

export const FREEZE_F = 32;

/** The lowest temperature in the next 24 hours (°F), or null. */
export async function lowNext24(place, { get = getJson } = {}) {
  const q = new URLSearchParams({ latitude: place.lat, longitude: place.lon, hourly: 'temperature_2m', temperature_unit: 'fahrenheit', timezone: 'UTC', forecast_hours: '24' });
  const w = await get(`https://api.open-meteo.com/v1/forecast?${q}`);
  const temps = (w?.hourly?.temperature_2m || []).filter(Number.isFinite);
  return temps.length ? Math.round(Math.min(...temps)) : null;
}

export async function runFreeze({ place = homePlace, low = lowNext24, pools = () => adminRead('sites?select=household_id', 'pool'), send = notify } = {}) {
  const where = await place();
  if (!where) return { skipped: 'no farm location' };
  const lo = await low(where);
  if (lo === null || lo > FREEZE_F) return { low: lo, sent: 0 };
  let sent = 0;
  for (const { household_id: hid } of (await pools()) || []) {
    try {
      const out = await send({ household: hid }, {
        title: 'Freeze tonight', message: `Low near ${lo}°F in the next day. Protect pipes, hoses and anything else that can freeze.`,
        click: `${SITES.pool()}/`, tags: ['snowflake'], app: 'pool', digest: true,
      });
      sent += out.queued + out.sent;
    } catch (e) { console.warn('[notify-run] freeze warning for a household failed:', e.message); }
  }
  return { low: lo, sent };
}

/* ---------------------------------------------------------------- run -- */

export async function runAll(now = new Date(), deps = {}) {
  const out = {};
  const step = async (name, fn) => { try { out[name] = await fn(); return true; } catch (e) { out[name] = { error: e.message }; console.error(`[notify-run] ${name}:`, e.message); return false; } };
  const forget = deps.forget || ((job, day) => rpc('notify_forget_run', { job_: job, day_: day }));
  const morning = async (job, name, fn) => {
    const day = await morningSlot(job, now, deps).catch(() => false);
    if (day && !(await step(name, fn))) await forget(job, day).catch(() => {}); // failed: the next run tries again
  };
  await step('events', () => (deps.runEvents || runEvents)());
  await morning('learnleaf', 'learnleaf', () => (deps.runLearnleaf || runLearnleaf)());
  await morning('pool-freeze', 'freeze', () => (deps.runFreeze || runFreeze)());
  await morning('brain-holds', 'holds', () => (deps.runHolds || runHolds)({ now }));
  await morning('briefing', 'briefing', () => (deps.runBriefing || runBriefing)({ now }));
  await step('reminders', () => (deps.runReminders || runReminders)({ now }));
  await step('taskReminders', () => (deps.runTaskReminders || runTaskReminders)());
  await step('due', () => (deps.runDue || runDue)());
  return out;
}

export { nextDigest };
