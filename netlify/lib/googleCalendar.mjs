/*
 * Google Calendar across every linked account (netlify/lib/googleAccounts.mjs),
 * for the Calendar tool (src/hive/Calendar.jsx) and, later, Hive Brain.
 *
 * Reads, for each account that has its calendar switched on, every calendar
 * Google shows in that account's list, and merges the events. Your own
 * accounts are always yours; another household member's accounts appear only
 * when they turned on "Household can see this account", and are read as them
 * (their own row security), so a switch that is off hides it for real.
 *
 * Outside calls take `f` (fetch) for the tests.
 */
import { tokenFor } from './googleAccounts.mjs';

const API = 'https://www.googleapis.com/calendar/v3';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_DAYS = 62;

export class CalendarError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function gget(f, token, url) {
  const res = await f(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new CalendarError(res.status === 401 ? 409 : 502, `Google answered ${res.status}`), { google: res.status, reason: body?.error?.message || '' });
  return body;
}

/** The calendars this account shows in Google's own list (the ones ticked there), minus ones it can't read. */
const LIST_FIELDS = 'items(id,summary,summaryOverride,selected,deleted,hidden,primary,accessRole,timeZone)';
const EVENT_FIELDS = 'nextPageToken,items(id,status,summary,location,htmlLink,start,end,attendees(self,responseStatus))';
export async function calendarsOf(token, { f = fetch } = {}) {
  const body = await gget(f, token, `${API}/users/me/calendarList?minAccessRole=reader&maxResults=100&fields=${encodeURIComponent(LIST_FIELDS)}`);
  return (body.items || [])
    .filter((c) => c.selected !== false && !c.deleted && !c.hidden)
    .map((c) => ({ id: c.id, name: c.summaryOverride || c.summary || c.id, primary: Boolean(c.primary), canWrite: ['owner', 'writer'].includes(c.accessRole), tz: c.timeZone || null }));
}

/** [from, to) as RFC 3339 instants, a day wide each side so a viewer in any zone sees their whole days. */
export function windowOf(from, to) {
  const start = new Date(`${from}T00:00:00Z`); start.setUTCDate(start.getUTCDate() - 1);
  const end = new Date(`${to}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 1);
  return { timeMin: start.toISOString(), timeMax: end.toISOString() };
}

/** Events of one calendar in the window, single occurrences, in start order. */
export async function eventsOf(token, calendarId, { from, to }, { f = fetch } = {}) {
  const { timeMin, timeMax } = windowOf(from, to);
  const out = [];
  let page = '';
  for (let i = 0; i < 5; i++) {
    const q = new URLSearchParams({ timeMin, timeMax, singleEvents: 'true', orderBy: 'startTime', maxResults: '250', fields: EVENT_FIELDS });
    if (page) q.set('pageToken', page);
    const body = await gget(f, token, `${API}/calendars/${encodeURIComponent(calendarId)}/events?${q}`);
    out.push(...(body.items || []));
    if (!body.nextPageToken) break;
    page = body.nextPageToken;
  }
  return out.filter((e) => e.status !== 'cancelled' && e.start).map((e) => ({
    id: e.id,
    title: e.summary || '(No title)',
    allDay: Boolean(e.start.date),
    start: e.start.date || e.start.dateTime,
    end: e.end?.date || e.end?.dateTime || e.start.date || e.start.dateTime,
    location: e.location || '',
    link: e.htmlLink || '',
    declined: (e.attendees || []).some((a) => a.self && a.responseStatus === 'declined'),
  }));
}

/** Check the day range the page asked for. */
export function range(from, to) {
  if (!DAY_RE.test(from || '') || !DAY_RE.test(to || '')) throw new CalendarError(400, 'Say which days: from and to, as YYYY-MM-DD.');
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5;
  if (!(days > 0) || days > MAX_DAYS) throw new CalendarError(400, `Ask for between one and ${MAX_DAYS} days at a time.`);
  return { from, to };
}

/** An account's calendar list rarely changes, so a warm function keeps it for ten minutes (real Google calls only; tests pass their own fetch). */
const LIST_TTL = 10 * 60 * 1000;
const listCache = new Map();
async function calendarsCached(accountId, token, f) {
  if (f !== fetch) return calendarsOf(token, { f });
  const hit = listCache.get(accountId);
  if (hit && Date.now() - hit.at < LIST_TTL) return hit.cals;
  const cals = await calendarsOf(token, { f });
  listCache.set(accountId, { at: Date.now(), cals });
  return cals;
}

/**
 * One owner's accounts, read: `ctx` acts as that person. `only` limits it to
 * accounts they share with the household. Returns { events, problems } where
 * each event carries its account, colour, calendar and owner.
 */
export async function readOwner(ctx, owner, days, { f = fetch, den, only = false } = {}) {
  const accounts = await ctx.as((tx) => (only
    ? tx`select id, email, color from google.accounts where status = 'ok' and calendar_on and share_household order by created_at`
    : tx`select id, email, color from google.accounts where status = 'ok' and calendar_on order by created_at`));
  const events = [], problems = [];
  await Promise.all(accounts.map(async (a) => {
    try {
      const token = await tokenFor(ctx, a.id, { f, den });
      const cals = await calendarsCached(a.id, token, f);
      const lists = await Promise.all(cals.map(async (c) => (await eventsOf(token, c.id, days, { f })).map((e) => ({ ...e, calendar: c.name, calendarId: c.id, canWrite: c.canWrite }))));
      for (const e of lists.flat()) events.push({ ...e, key: `${a.id}:${e.calendarId}:${e.id}:${e.start}`, accountId: a.id, account: a.email, color: a.color, owner: owner.name || '', mine: Boolean(owner.me) });
    } catch (e) {
      problems.push({ account: a.email, owner: owner.name || '', error: e.status === 409 ? 'Link this account again in Settings.' : 'Google didn’t answer.' });
    }
  }));
  events.sort((x, y) => x.start.localeCompare(y.start) || x.title.localeCompare(y.title));
  return { events, problems, accounts: accounts.length };
}

/**
 * Your accounts' events, plus the household's shared ones when `household` is
 * set. `members(uid)` lists the household (people only); `contextOf(person)`
 * acts as one of them.
 */
export async function load(ctx, { from, to, household = false }, { f = fetch, den, members, contextOf } = {}) {
  const days = range(from, to);
  const me = { name: ctx.person.name || '', me: true };
  const jobs = [readOwner(ctx, me, days, { f, den })];
  if (household && members && contextOf) {
    for (const m of await members(ctx.person.uid)) {
      if (m.id === ctx.person.uid) continue;
      const mctx = contextOf({ uid: m.id, email: m.email, email_verified: true, name: m.name });
      jobs.push(readOwner(mctx, { name: m.name, me: false }, days, { f, den, only: true }).catch(() => ({ events: [], problems: [] })));
    }
  }
  const parts = await Promise.all(jobs);
  const events = parts.flatMap((p) => p.events).sort((x, y) => x.start.localeCompare(y.start) || x.title.localeCompare(y.title));
  return { events, problems: parts.flatMap((p) => p.problems), accounts: parts[0].accounts };
}

/* ---------------------------------------------------------- writing -- */

const clipText = (v, n) => String(v ?? '').replace(/\s+$/, '').slice(0, n);
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
const isZone = (z) => { try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return typeof z === 'string' && z.length < 60; } catch { return false; } };

/** A Google event body from what the page sent; throws a 400 saying what's wrong. `partial` leaves out fields not given (an edit). */
export function eventBody(input, { partial = false } = {}) {
  const out = {};
  if (!partial || 'title' in input) {
    const title = clipText(input.title, 300).trim();
    if (!title) throw new CalendarError(400, 'Give the event a name.');
    out.summary = title;
  }
  if ('location' in input) out.location = clipText(input.location, 300);
  if ('description' in input) out.description = clipText(input.description, 4000);
  if (!partial || 'start' in input || 'end' in input || 'allDay' in input) {
    const { start, end, allDay } = input;
    if (allDay === true) {
      if (!DAY_RE.test(start || '')) throw new CalendarError(400, 'Pick the day.');
      const last = DAY_RE.test(end || '') ? end : start; // the last day, inclusive, as people think of it
      if (last < start) throw new CalendarError(400, 'The end day can’t be before the start.');
      const next = new Date(`${last}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1); // Google's all-day end is the day after
      out.start = { date: start };
      out.end = { date: next.toISOString().slice(0, 10) };
    } else {
      if (!DATE_TIME.test(start || '') || !DATE_TIME.test(end || '')) throw new CalendarError(400, 'Pick a start and end time.');
      if (!isZone(input.timeZone)) throw new CalendarError(400, 'Hive needs your time zone to save a timed event.');
      if (end <= start) throw new CalendarError(400, 'The event has to end after it starts.');
      out.start = { dateTime: start.length === 16 ? `${start}:00` : start, timeZone: input.timeZone };
      out.end = { dateTime: end.length === 16 ? `${end}:00` : end, timeZone: input.timeZone };
    }
  }
  return out;
}

async function gsend(f, token, method, url, body) {
  const res = await f(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(12000),
  });
  if (res.status === 204 || (method === 'DELETE' && res.ok)) return {};
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const status = res.status === 403 || res.status === 404 ? 403 : res.status === 401 ? 409 : 502;
    throw new CalendarError(status, status === 403 ? 'Google won’t let that calendar be changed.' : status === 409 ? 'Link this account again in Settings.' : 'Google didn’t take that. Try again.');
  }
  return data;
}

/** Every calendar you can add events to, by account (for the Add event sheet). Your own accounts only. */
export async function writableCalendars(ctx, { f = fetch, den } = {}) {
  const accounts = await ctx.as((tx) => tx`select id, email, color from google.accounts where status = 'ok' and calendar_on order by created_at`);
  const out = await Promise.all(accounts.map(async (a) => {
    try {
      const cals = await calendarsOf(await tokenFor(ctx, a.id, { f, den }), { f });
      return { id: a.id, email: a.email, color: a.color, calendars: cals.filter((c) => c.canWrite).map((c) => ({ id: c.id, name: c.name, primary: c.primary })) };
    } catch { return { id: a.id, email: a.email, color: a.color, calendars: [], problem: true }; }
  }));
  return out;
}

const GOOGLE_ID = /^[A-Za-z0-9_@.%+=-]{1,200}$/;
const target = (accountId, calendarId, eventId) => {
  if (!GOOGLE_ID.test(calendarId || '') || (eventId !== undefined && !/^[A-Za-z0-9_-]{1,1024}(_R\d{8}T\d{6}Z?)?$/.test(eventId || ''))) throw new CalendarError(400, 'That event can’t be found.');
  return `${API}/calendars/${encodeURIComponent(calendarId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ''}`;
};

/** One of the person's own accounts' tokens, or a 404; household-shared accounts are read-only for everyone else. */
async function ownToken(ctx, accountId, { f, den }) {
  try { return await tokenFor(ctx, accountId, { f, den }); } catch (e) {
    if (e.status === 404) throw new CalendarError(404, 'That account isn’t yours.');
    if (e.status === 409) throw new CalendarError(409, 'Link this account again in Settings.');
    throw e;
  }
}

export async function createEvent(ctx, input, { f = fetch, den } = {}) {
  const body = eventBody(input);
  const token = await ownToken(ctx, input.accountId, { f, den });
  const made = await gsend(f, token, 'POST', target(input.accountId, input.calendarId), body);
  return { id: made.id, link: made.htmlLink || '' };
}

export async function changeEvent(ctx, input, { f = fetch, den } = {}) {
  const body = eventBody(input, { partial: true });
  if (!Object.keys(body).length) throw new CalendarError(400, 'Nothing to change.');
  const token = await ownToken(ctx, input.accountId, { f, den });
  await gsend(f, token, 'PATCH', target(input.accountId, input.calendarId, input.eventId), body);
  return { ok: true };
}

export async function deleteEvent(ctx, input, { f = fetch, den } = {}) {
  const token = await ownToken(ctx, input.accountId, { f, den });
  await gsend(f, token, 'DELETE', target(input.accountId, input.calendarId, input.eventId));
  return { ok: true };
}
