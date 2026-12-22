/*
 * Usage: how people use the apps, never what they type or what's on screen.
 * public/hive-track.js collects events in each app; this cleans every batch
 * before it is stored (supabase/migrations/20261202000000_usage.sql), so a
 * careless app can't leak a value by accident.
 *
 * What survives cleaning:
 *   kind     one of KINDS
 *   screen   a screen name or path, with ids, emails and long numbers taken out
 *   prev     the screen before it (same cleaning)
 *   target   what was tapped or edited: a data-track name or a short label
 *   detail   a word like up, cleared, submitted, abandoned
 *   x, y     where on the screen, as a percentage (for heatmaps)
 *   ms       how long (time on screen, load time, time in a field)
 *   depth    how far down the screen they scrolled, as a percentage
 *
 * In PERSONAL apps (catalog `personal: true`: journal, drinks, caffeine, Our Den, Notes...) only lowercase
 * data-track names survive as targets, and screens are reduced to their route
 * shape, so nothing written there can slip through as a label.
 */
import { admin } from './household.mjs';
import { PERSONAL_APPS, nativeOfScreen } from '../../src/config/tracking.js';

export const KINDS = new Set(['screen', 'tap', 'dead_tap', 'rage_tap', 'scroll', 'swipe', 'field', 'form', 'error', 'load', 'back']);
/** Personal apps come from the catalog (`personal: true`), so a new one is one flag there. */
export const PERSONAL = PERSONAL_APPS;
const DEVICES = new Set(['phone', 'tablet', 'desktop', 'screen']);
const APP = /^[a-z0-9-]{1,32}$/;
const SESSION = /^[A-Za-z0-9_-]{1,40}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const DETAIL = /^[a-z_]{1,20}$/;
export const MAX_EVENTS = 200;

/** Text with anything that could identify a record or a person taken out, at most 80 characters. Null when nothing is left. */
export function scrub(v) {
  if (typeof v !== 'string') return null;
  const s = v
    .replace(/\?.*$/s, '') // query strings carry search terms and ids
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\S+@\S+/g, ':email')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{16,}\b/g, ':id') // tokens and generated ids
    .replace(/\d{3,}/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return s || null;
}

/** A screen in a personal app: its route shape only (/entries/:id), lowercase. */
export function routeShape(v) {
  const s = scrub(v);
  if (!s) return null;
  const shape = s.toLowerCase().split('/').map((p) => (/^[a-z][a-z-]{0,30}$/.test(p) ? p : p ? ':id' : '')).join('/');
  return shape.slice(0, 80) || null;
}

const pct = (n) => (Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n)) * 10) / 10 : null);
const whole = (n, max) => (Number.isFinite(n) ? Math.round(Math.min(max, Math.max(0, n))) : null);

/** One event, cleaned, or null when it isn't one we keep. */
export function cleanEvent(e, { app, now = Date.now() }) {
  if (!e || typeof e !== 'object' || !KINDS.has(e.kind)) return null;
  const personal = PERSONAL.has(app);
  const t = typeof e.at === 'number' ? e.at : Date.parse(e.at);
  const at = Number.isFinite(t) && t > now - 86400000 && t < now + 300000 ? t : now;
  const place = personal ? routeShape : scrub;
  const target = typeof e.target === 'string' ? (personal ? (SLUG.test(e.target) ? e.target : null) : scrub(e.target)) : null;
  return {
    at: new Date(at).toISOString(),
    kind: e.kind,
    screen: place(e.screen),
    prev: place(e.prev),
    target,
    detail: typeof e.detail === 'string' && DETAIL.test(e.detail) ? e.detail : null,
    x: pct(e.x),
    y: pct(e.y),
    ms: whole(e.ms, 86400000),
    depth: pct(e.depth),
  };
}

export class UsageError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/**
 * A batch from the page, ready to store for `who` ({ user_id, household_id }).
 * Throws UsageError for a batch that isn't one.
 */
export function cleanBatch(body, who, now = Date.now()) {
  if (!body || typeof body !== 'object') throw new UsageError('Send JSON: { app, session, events }');
  const app = String(body.app || '');
  if (!APP.test(app)) throw new UsageError('app must be a short lowercase name');
  const session = String(body.session || '');
  if (!SESSION.test(session)) throw new UsageError('session must be a short id');
  if (!Array.isArray(body.events)) throw new UsageError('events must be a list');
  const device = DEVICES.has(body.device) ? body.device : null;
  const base = { ...who, app, session, device, in_hive: body.in_hive === true };
  return body.events.slice(0, MAX_EVENTS).map((e) => {
    // Hive reports the apps built into it as screens of itself ("app/notes"). File each under its
    // own name so Insights covers it like any other app, and so a personal one is cleaned as one.
    const own = app === 'hive' && e && typeof e === 'object' ? nativeOfScreen(e.screen) : null;
    const a = own || app;
    const c = cleanEvent(e, { app: a, now });
    return c && { ...base, app: a, ...c };
  }).filter(Boolean);
}

/* -------------------------------------------------------------- store -- */

async function rpc(fn, args, a = admin()) {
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

export const record = (rows, a) => (rows.length ? rpc('usage_record', { rows }, a) : 0);
export const isOn = (uid, a) => rpc('usage_is_on', { uid }, a);
export const setOn = (uid, on, a) => rpc('usage_set_on', { uid, on_: !!on }, a);
export const forget = (uid, a) => rpc('usage_forget', { uid }, a);
export const insights = ({ hid, uid = null, app = null, days = 30 }, a) =>
  rpc('usage_insights', { hid, uid, app_: app, days: Math.min(90, Math.max(1, Math.round(Number(days) || 30))) }, a);
const DEVICE = /^(phone|tablet|desktop|screen)$/;
/** Where on one app's screens people tap (core.usage_clickmap). `screen` and `device` narrow it. */
export const clickmap = async ({ hid, uid = null, app, screen = null, device = null, days = 30 }, a) => {
  const args = {
    hid, uid, app_: app, screen_: typeof screen === 'string' && screen ? screen.slice(0, 80) : null,
    device_: DEVICE.test(device || '') ? device : null,
    days: Math.min(90, Math.max(1, Math.round(Number(days) || 30))),
  };
  const [map, byDay] = await Promise.all([rpc('usage_clickmap', args, a), rpc('usage_clickdays', args, a).catch(() => [])]);
  // The day by day taps feed the Insights loupe's ruler; the map stands without them.
  return { ...map, byDay };
};
