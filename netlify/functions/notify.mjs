/*
 * Hive's notify service: every app sends phone notifications through here,
 * never to ntfy directly (netlify/lib/notify.mjs has how topics work).
 *
 *   POST /api/notify   { to, title?, message, click?, tags?, priority? } → { sent, failed }
 *   GET  /api/notify/me    → { topic, server, web, app }  your own, to subscribe with
 *   POST /api/notify/test  → { sent, failed }             a test to your own phone
 *   POST /api/notify/message { id } → { sent }            tell the person a Hive Brain
 *        message you just sent them is waiting (Brain's page calls this after sending)
 *   GET  /api/notify/prefs  → { prefs, apps, kinds }        your own settings (kinds: what Wren may notify about)
 *   POST /api/notify/prefs  { apps_off, quiet_start, quiet_end, time_zone } → { prefs }
 *   POST /api/notify/guest { id } → { topic, server, web, app }   an app's key only: where a guest with
 *        no Hive account (a KitchenHub event guest) subscribes; send to them with `to: { guest: id }`
 *   GET  /api/notify/app-key?app=ticketbooth → { app, key }  household owners only:
 *        the key Hive made for an app in MADE_KEYS, to paste into that app
 *
 * A notification may also say `app` (one of APPS in netlify/lib/notifyCenter.mjs),
 * so people who switched that app off don't get it, and `digest: true` to hold
 * it for their 9 AM batch. Either way quiet hours hold it until they end.
 * The answer then also says how many were `queued` (held) and `skipped`.
 *
 * Who may send, and to whom:
 *   - An app's server, with its key in `x-hive-notify-key` (HIVE_NOTIFY_KEYS).
 *     It names the person the notification is about by Hive id or confirmed
 *     email (what a Hive pass gave it): `to: { user | email, household?: true }`.
 *     With household: true it goes to everyone in that person's household
 *     except them; otherwise to that person only.
 *   - A signed-in Hive person (not a household screen), as themself:
 *     `to: 'me'`, `to: 'household'` (everyone else in their household), or
 *     `to: { user }` for someone in their household.
 *
 * Environment (Netlify → Project configuration → Environment variables):
 *   HIVE_NOTIFY_KEY_<APP> one more app's key on its own (allKeys below).
 *                     Apps in MADE_KEYS need none: Hive makes their key from
 *                     its topic secret, and the owner copies it from Settings.
 *   HIVE_NOTIFY_KEYS  `app=key` pairs, comma separated, one long random key
 *                     per app (e.g. `wander=…,kitchenhub=…`). Each app keeps
 *                     its own as HIVE_NOTIFY_KEY. Secret.
 *   NTFY_TOPIC_SECRET, NTFY_SERVER, NTFY_TOKEN: see netlify/lib/notify.mjs.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { NotifyError, guestSubscription, notify, subscription, topicSecret } from '../lib/notify.mjs';
import { APPS, WREN_KINDS, cleanPrefs, isApp, prefsFor, savePrefs } from '../lib/notifyCenter.mjs';
import { admin, adminRead, householdMembers, householdOf } from '../lib/household.mjs';
import { brainCaller, notifyMessage } from '../lib/brain.mjs';
import { hiveSession } from '../lib/hiveUser.mjs';
import { isScreen } from '../lib/screens.mjs';
import { env, isAppOrigin, json } from '../lib/shared.mjs';

export const config = { path: ['/api/notify', '/api/notify/me', '/api/notify/test', '/api/notify/message', '/api/notify/prefs', '/api/notify/app-key', '/api/notify/guest'] };

const digest = (s) => createHash('sha256').update(String(s)).digest();

/**
 * Apps whose key Hive makes itself, so the secret never has to be carried to
 * Netlify by hand: a household owner copies it from Hive Settings straight
 * into the app (Ticket Booth: its Apps Script properties).
 */
export const MADE_KEYS = ['ticketbooth', 'cattlegraph'];

/** The key Hive made for `app` from its topic secret, or null without one. */
export function madeKey(app, secret = topicSecret()) {
  return secret ? createHmac('sha256', secret).update(`hive-notify-app:${app}`).digest('base64url') : null;
}

/**
 * Every app key: HIVE_NOTIFY_KEYS (`app=key,…`) plus one variable per app,
 * HIVE_NOTIFY_KEY_<APP> (say HIVE_NOTIFY_KEY_TICKETBOOTH), so an app can be
 * added without rewriting the secret list it can't read back.
 */
export function allKeys(vars = process.env) {
  const extra = Object.entries(vars)
    .filter(([k, v]) => /^HIVE_NOTIFY_KEY_[A-Z0-9]+$/.test(k) && v)
    .map(([k, v]) => `${k.slice('HIVE_NOTIFY_KEY_'.length).toLowerCase()}=${v}`);
  const secret = vars === process.env ? topicSecret() : vars.NTFY_TOPIC_SECRET || vars.HIVE_SIGNING_KEY || null;
  const made = secret ? MADE_KEYS.map((app) => `${app}=${madeKey(app, secret)}`) : [];
  return [vars.HIVE_NOTIFY_KEYS || '', ...extra, ...made].filter(Boolean).join(',');
}

/** The app whose key this request carries, or null. */
export function appFor(req, keys = allKeys()) {
  const got = req.headers.get('x-hive-notify-key') || '';
  if (!got) return null;
  let hit = null;
  for (const pair of String(keys).split(',')) {
    const i = pair.indexOf('=');
    if (i < 1) continue;
    const app = pair.slice(0, i).trim(), key = pair.slice(i + 1).trim();
    // Digests, so length differences don't leak through timing; check every pair.
    if (key.length >= 24 && timingSafeEqual(digest(got), digest(key)) && !hit) hit = app;
  }
  return hit;
}

/** This person's role in their household ('owner', 'member', …), or null. */
async function roleOf(uid, read = adminRead) {
  const rows = await read(`household_members?select=role&user_id=eq.${encodeURIComponent(uid)}&order=joined_at&limit=1`, 'core');
  return rows[0]?.role || null;
}

/** A Hive id by confirmed email (profiles), or null. */
async function uidForEmail(email, read) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+$/.test(e)) return null;
  const rows = await read(`profiles?select=id&email=eq.${encodeURIComponent(e)}&limit=1`, 'core');
  return rows[0]?.id || null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where a notification goes, as notify() takes it, for this caller.
 * `caller` is { app } or { user, household }. Throws NotifyError.
 */
export async function target(to, caller, { read = adminRead, household = householdOf, members = householdMembers } = {}) {
  if (caller.app) {
    if (!to || typeof to !== 'object') throw new NotifyError('to must name a person: { user } or { email }');
    if (to.guest !== undefined) return { guest: { app: caller.app, id: String(to.guest) } };
    const uid = to.user !== undefined ? (UUID.test(String(to.user)) ? String(to.user) : null) : await uidForEmail(to.email, read);
    if (!uid) throw new NotifyError('No Hive person with that id or email', 404);
    if (to.household !== true) return { user: uid };
    const hid = await household(uid);
    if (!hid) throw new NotifyError('That person is not in a household', 404);
    return { household: hid, except: uid };
  }
  const me = caller.user.uid;
  if (to === 'me') return { user: me };
  if (!caller.household) throw new NotifyError('Join a household in Hive first', 403);
  if (to === 'household') return { household: caller.household, except: me };
  if (to && typeof to === 'object' && UUID.test(String(to.user))) {
    if (!(await members(caller.household)).some((m) => m.id === to.user)) throw new NotifyError('They are not in your household', 403);
    return { user: to.user };
  }
  throw new NotifyError("to must be 'me', 'household' or { user }");
}

export async function handle(req, {
  session = hiveSession, household = householdOf, send = notify, deps = {}, onMessage = sentMessage, readPrefs = prefsFor, writePrefs = savePrefs, role = roleOf,
} = {}) {
  const path = new URL(req.url).pathname;
  const app = path === '/api/notify' || path === '/api/notify/guest' ? appFor(req) : null;
  let user = null, hid = null;
  if (!app) {
    ({ user } = await session(req));
    if (!user) return json(401, { error: 'Sign in to Hive first' });
    if (isScreen(user)) return json(403, { error: 'A household screen has no phone to notify' });
  }
  try {
    if (path === '/api/notify/guest') {
      if (!app) return json(401, { error: 'An app key is needed' });
      if (req.method !== 'POST') return json(405, { error: 'POST this' });
      if (!topicSecret()) return json(503, { error: 'Notifications are not set up on Hive' });
      const b = await req.json().catch(() => null);
      return json(200, guestSubscription(app, b?.id));
    }
    if (path === '/api/notify/me') {
      if (req.method !== 'GET') return json(405, { error: 'GET this' });
      if (!topicSecret()) return json(503, { error: 'Notifications are not set up on Hive' });
      return json(200, subscription(user.uid));
    }
    if (path === '/api/notify/app-key') {
      if (req.method !== 'GET') return json(405, { error: 'GET this' });
      const which = new URL(req.url).searchParams.get('app');
      if (!MADE_KEYS.includes(which)) return json(404, { error: 'Hive doesn’t make a key for that app' });
      if (await role(user.uid) !== 'owner') return json(403, { error: 'Only the household owner can copy app keys' });
      const key = madeKey(which);
      if (!key) return json(503, { error: 'Notifications are not set up on Hive' });
      console.log('[notify] app key copied for', which);
      return json(200, { app: which, key });
    }
    if (path === '/api/notify/prefs') {
      const apps = APPS.map(([id, name]) => ({ id, name }));
      const kinds = WREN_KINDS.map(([id, name]) => ({ id, name }));
      if (req.method === 'GET') return json(200, { prefs: (await readPrefs([user.uid]))[user.uid], apps, kinds });
      if (req.method !== 'POST') return json(405, { error: 'GET or POST this' });
      let clean;
      try { clean = cleanPrefs(await req.json().catch(() => null)); } catch (e) { return json(e.status || 400, { error: e.message }); }
      try { return json(200, { prefs: await writePrefs(user.uid, clean), apps, kinds }); } catch (e) {
        console.error('[notify] saving settings failed:', e.message);
        return json(503, { error: 'Hive couldn’t save your notification settings just now. Try again in a moment.' });
      }
    }
    if (req.method !== 'POST') return json(405, { error: 'POST a notification' });
    if (path === '/api/notify/test') {
      // Straight through: a test that waited for quiet hours to end would look broken.
      return json(200, await send({ user: user.uid }, { title: 'Hive', message: 'Notifications from Hive will show up here.', tags: ['honeybee'] },
        { prefs: async (ids) => Object.fromEntries(ids.map((id) => [id, { apps_off: [], quiet_start: null, quiet_end: null }])) }));
    }
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json(400, { error: 'Body must be a JSON object' });
    if (path === '/api/notify/message') return json(200, { sent: await onMessage(body.id, user.uid) });
    if (!app) hid = await household(user.uid);
    const to = await target(body.to, app ? { app } : { user, household: hid }, deps);
    const { to: _drop, actions: _actions, ...note } = body; // phone buttons are Hive's own, never an app's
    // An app's key says which app it is: that's what a person's switch for it
    // turns off. A name Hive doesn't know falls back to the key's app.
    if (app) {
      if (!isApp(note.app)) delete note.app;
      if (note.app === undefined && isApp(app)) note.app = app;
    }
    const out = await send(to, note);
    console.log('[notify]', app ? `app ${app}` : 'a person', `sent ${out.sent}, failed ${out.failed}`);
    return json(200, out);
  } catch (e) {
    if (e instanceof NotifyError) return json(e.status, { error: e.message });
    if (e.unconfigured) return json(503, { error: e.message });
    console.error('[notify] failed:', e.message);
    return json(502, { error: 'Could not send the notification' });
  }
}

/** A Brain message this person sent: tell its recipient's phone. */
async function sentMessage(id, from) {
  const a = admin();
  return a ? notifyMessage(brainCaller(a), id, { from }) : false;
}

const cors = (req) => {
  const o = req.headers.get('origin') || '';
  return isAppOrigin(o) ? { 'access-control-allow-origin': o, vary: 'origin' } : {};
};

/** Apps' pages (Wander, KitchenHub) read the person's own subscription from their own address, signed in to Hive. */
export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors(req), 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type, authorization', 'access-control-max-age': '86400' } });
  }
  const res = await handle(req);
  for (const [k, v] of Object.entries(cors(req))) res.headers.set(k, v);
  return res;
};
