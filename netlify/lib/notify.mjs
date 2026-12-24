/*
 * Hive notifications: one place every app sends a phone notification from.
 *
 * Hive pushes through ntfy (https://ntfy.sh, the public server). Each person
 * has their own topic, and their phone's ntfy app subscribes to it. A
 * household notification goes to every person in the household (never its
 * screens); a personal one only to that person.
 *
 * Topics are the secret. On the public server anyone who knows a topic can
 * read it, so a topic is never stored, logged, reported or put in a chat. It
 * is worked out on the server: an HMAC of the person's Hive id under
 * NTFY_TOPIC_SECRET (or, until that is set, HIVE_SIGNING_KEY with its own
 * label, so the two never match). Only the person themself sees theirs, in
 * Hive's Account sheet, to subscribe with. Change NTFY_TOPIC_SECRET and every
 * topic changes, so everyone subscribes again.
 *
 * Apps never call ntfy themselves: Hive's page and server call notify() here,
 * and other apps call POST /api/notify (netlify/functions/notify.mjs).
 *
 * Environment: NTFY_TOPIC_SECRET (optional, see above), NTFY_SERVER
 * (default https://ntfy.sh), NTFY_TOKEN (optional ntfy access token).
 */
import { createHmac } from 'node:crypto';
import { env } from './shared.mjs';
import { householdMembers } from './household.mjs';
import { DEFAULT_PREFS, decide, holdNotes, isApp, prefsFor, withDefaults } from './notifyCenter.mjs';

export const server = () => env('NTFY_SERVER', 'https://ntfy.sh').replace(/\/$/, '');

const LABEL = 'hive-ntfy-topic:v1:';

/** The secret topics are made from, or null when Hive has neither setting. */
export function topicSecret() {
  return env('NTFY_TOPIC_SECRET') || env('HIVE_SIGNING_KEY') || null;
}

/** This person's ntfy topic: `hive-` and 32 characters nobody can guess. Throws without a secret. */
export function topicFor(uid, secret = topicSecret()) {
  if (!uid || typeof uid !== 'string') throw new Error('no person');
  if (!secret) throw Object.assign(new Error('Notifications are not set up on Hive'), { unconfigured: true });
  return `hive-${createHmac('sha256', secret).update(LABEL + uid).digest('base64url').slice(0, 32)}`;
}

const GUEST_LABEL = 'hive-ntfy-guest:v1:';
const GUEST_ID = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * The topic for someone with no Hive account, such as a guest at a KitchenHub
 * event. `id` is a random id the app made for them (kept in the app, never
 * guessable); the topic is an HMAC of app + id, so it is never stored either.
 * Guests have no settings: no quiet hours, no app switch.
 */
export function guestTopicFor(app, id, secret = topicSecret()) {
  if (!app || typeof app !== 'string' || !GUEST_ID.test(String(id))) throw new NotifyError('A guest needs an id of 16 to 64 letters and digits');
  if (!secret) throw Object.assign(new Error('Notifications are not set up on Hive'), { unconfigured: true });
  return `hive-g-${createHmac('sha256', secret).update(`${GUEST_LABEL}${app}:${id}`).digest('base64url').slice(0, 32)}`;
}

const TAG = /^[a-z0-9_]{1,40}$/;
const clip = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);

/**
 * A notification as ntfy takes it, from what a caller sent: a message is
 * required; title, an https click link, up to five emoji tags and a priority
 * (1 to 5) are optional. Throws a readable reason when it can't be sent.
 */
export function shape(n) {
  if (!n || typeof n !== 'object') throw new NotifyError('Send a notification object');
  const message = clip(n.message, 1000);
  if (!message) throw new NotifyError('A notification needs a message');
  const out = { message };
  const title = clip(n.title, 120);
  if (title) out.title = title;
  if (n.click !== undefined) {
    let u;
    try { u = new URL(String(n.click)); } catch { throw new NotifyError('click must be a link'); }
    if (u.protocol !== 'https:') throw new NotifyError('click must be an https link');
    out.click = u.href;
  }
  if (n.tags !== undefined) {
    if (!Array.isArray(n.tags) || n.tags.length > 5 || !n.tags.every((t) => typeof t === 'string' && TAG.test(t))) {
      throw new NotifyError('tags must be up to five short words (a-z, 0-9, _)');
    }
    if (n.tags.length) out.tags = n.tags;
  }
  if (n.priority !== undefined) {
    if (!Number.isInteger(n.priority) || n.priority < 1 || n.priority > 5) throw new NotifyError('priority must be 1 to 5');
    out.priority = n.priority;
  }
  if (n.actions !== undefined) {
    // Phone buttons that call Hive (Job Search's Interested / Skip). Only Hive's own server sends these:
    // /api/notify strips them from an app's request.
    if (!Array.isArray(n.actions) || n.actions.length > 3) throw new NotifyError('actions must be up to three buttons');
    out.actions = n.actions.map((a) => {
      let u;
      try { u = new URL(String(a?.url)); } catch { throw new NotifyError('an action needs a link'); }
      const label = clip(a.label, 30);
      if (u.protocol !== 'https:' || !label || a.action !== 'http') throw new NotifyError('an action needs a label and an https link');
      return { action: 'http', label, url: u.href, method: 'POST', clear: a.clear === true };
    });
  }
  return out;
}

export class NotifyError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/** Publish one notification to one topic. Resolves true when ntfy took it. Never logs the topic. */
export async function publish(topic, note, { f = fetch } = {}) {
  const token = env('NTFY_TOKEN');
  try {
    const res = await f(`${server()}/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ topic, ...note }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.warn('[notify] ntfy answered', res.status);
    return res.ok;
  } catch (e) {
    console.warn('[notify] ntfy could not be reached:', e.message);
    return false;
  }
}

/**
 * Send a notification. Exactly one of:
 *   { user: <Hive uid> }        that person only
 *   { household: <household id> }  every person in it (never its screens)
 * and optionally `except: <uid>` to leave one person out (who did the thing).
 *
 *   await notify({ household: hid, except: me }, { title: 'Shopping', message: 'Eli added milk', app: 'kitchenhub' });
 *
 * Each person's own settings decide what happens (netlify/lib/notifyCenter.mjs):
 * `app` names the app it's from, so a person who switched that app off gets
 * nothing; `digest: true` holds it for their 9 AM batch; and anything that
 * arrives in their quiet hours waits until those end.
 *
 * Resolves { sent, failed, queued, skipped }: how many people's phones ntfy
 * took it for, how many it didn't, how many it's held for, and how many have
 * that app switched off. Throws NotifyError for a bad notification or target.
 */
export async function notify(to, note, {
  members = householdMembers, f = fetch, secret = topicSecret(), prefs = prefsFor, hold = holdNotes, now = new Date(),
} = {}) {
  const body = shape(note);
  if (!secret) throw new NotifyError('Notifications are not set up on Hive', 503);
  const app = note.app === undefined ? null : note.app;
  if (app !== null && !isApp(app)) throw new NotifyError('app must be one Hive knows');
  if (to?.guest) {
    // A guest has no Hive account and no settings: straight to their topic.
    const ok = await publish(guestTopicFor(to.guest.app, to.guest.id, secret), body, { f });
    return { sent: ok ? 1 : 0, failed: ok ? 0 : 1, queued: 0, skipped: 0 };
  }
  let ids;
  if (to?.user && !to.household) ids = [to.user];
  else if (to?.household && !to.user) ids = (await members(to.household)).map((m) => m.id);
  else throw new NotifyError('Say who it is for: one person, or a household');
  ids = [...new Set(ids)].filter((id) => id && id !== to.except);
  const settings = ids.length ? await prefs(ids) : {};
  const now_ = [], held = [];
  let skipped = 0;
  for (const id of ids) {
    const d = decide(withDefaults(settings[id] ?? DEFAULT_PREFS), { app, digest: note.digest === true, priority: body.priority }, now);
    if (d.skip) skipped += 1;
    else if (d.hold) held.push({ user_id: id, app, reason: d.hold, note: body, due_at: d.due.toISOString() });
    else now_.push(id);
  }
  let queued = 0;
  if (held.length) {
    try { await hold(held); queued = held.length; } catch (e) {
      // Holding failed: better on time than never.
      console.warn('[notify] could not hold, sending now:', e.message);
      now_.push(...held.map((h) => h.user_id));
    }
  }
  const results = await Promise.all(now_.map((id) => publish(topicFor(id, secret), body, { f })));
  const sent = results.filter(Boolean).length;
  return { sent, failed: results.length - sent, queued, skipped };
}

/**
 * How this person subscribes on their phone: their topic and the links the
 * ntfy app and web app open. Only ever for the person themself.
 */
export function subscription(uid, secret = topicSecret()) {
  return links(topicFor(uid, secret));
}

/** The same links for a guest of `app`. */
export function guestSubscription(app, id, secret = topicSecret()) {
  return links(guestTopicFor(app, id, secret));
}

function links(topic) {
  const base = server();
  const host = new URL(base).host;
  return { topic, server: base, web: `${base}/${topic}`, app: `ntfy://${host}/${topic}` };
}
