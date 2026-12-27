/*
 * Face sign-in on a household screen. The tablet matches a face on its own
 * (src/lib/faceSwitch.js) and asks here for that person's Hive session.
 *
 * The server can't check a face, so the risk is kept small by design:
 *   - only a signed-in household screen may ask (never a person, never no one);
 *   - only for a person in that screen's own household;
 *   - at most MAX_PER_HOUR sign-ins an hour per screen;
 *   - every session is recorded (core.face_sessions) so the database can refuse
 *     it: the Journal turns face sessions away (supabase/migrations/20261227170000).
 */
import { isScreen } from './screens.mjs';

export const MAX_PER_HOUR = 30;
const UUID = /^[0-9a-f-]{36}$/i;

/** The session_id claim inside a Supabase access token, or null. */
export function sessionIdOf(accessToken) {
  try { return JSON.parse(Buffer.from(String(accessToken).split('.')[1], 'base64url').toString()).session_id || null; } catch { return null; }
}

/**
 * Make a session for `personId`, asked for by `screen`. `call(path, init)` is
 * Supabase as the service role. Returns { access_token, refresh_token,
 * expires_in } or throws an error with `.status` (403, 429) and a readable message.
 */
export async function faceSession(screen, personId, { call, members, now = Date.now() }) {
  const refuse = (status, message) => Object.assign(new Error(message), { status });
  if (!isScreen(screen)) throw refuse(403, 'Only a household screen can sign people in by face');
  if (!UUID.test(String(personId || ''))) throw refuse(400, 'Who?');
  const person = (await members(screen.screen)).find((m) => m.id === personId);
  if (!person || !person.email) throw refuse(403, 'That person isn’t in this household');

  const since = new Date(now - 3600e3).toISOString();
  const recent = await call(`/rest/v1/face_sessions?select=session_id&screen_id=eq.${screen.uid}&created_at=gte.${encodeURIComponent(since)}&limit=${MAX_PER_HOUR}`, { headers: { 'accept-profile': 'core' } });
  if (recent.length >= MAX_PER_HOUR) throw refuse(429, 'Too many face sign-ins on this screen. Try again later.');

  const link = await call('/auth/v1/admin/generate_link', { method: 'POST', body: JSON.stringify({ type: 'magiclink', email: person.email }) });
  const token = link?.hashed_token || link?.properties?.hashed_token;
  if (!token) throw refuse(502, 'Supabase gave no sign-in token');
  const s = await call('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ type: 'magiclink', token_hash: token }) });
  const sid = sessionIdOf(s?.access_token);
  if (!sid || !s.refresh_token) throw refuse(502, 'Supabase made no session');
  // Recorded before it leaves: a session that can't be recorded is never handed out.
  try {
    await call('/rest/v1/face_sessions', {
      method: 'POST', headers: { 'content-profile': 'core', prefer: 'return=minimal' },
      body: JSON.stringify({ session_id: sid, user_id: personId, screen_id: screen.uid }),
    });
  } catch (e) {
    await call('/auth/v1/logout?scope=global', { method: 'POST', headers: { authorization: `Bearer ${s.access_token}` } }).catch(() => {});
    throw refuse(502, 'Couldn’t record the face sign-in');
  }
  return { access_token: s.access_token, refresh_token: s.refresh_token, expires_in: s.expires_in };
}

const checked = new Map(); // session id -> { at, face }
/**
 * Did a face make this signed-in user's session? Asks core.face_sessions (service role).
 * Fails closed: when it can't tell, the answer is yes. Remembered for a minute.
 * Screens and sessions without an id are never faces.
 */
export async function isFaceSession(user, { url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY, now = Date.now(), fetcher = fetch } = {}) {
  if (!user?.session_id || user.screen) return false;
  const hit = checked.get(user.session_id);
  if (hit && now - hit.at < 60000) return hit.face;
  if (!url || !key) return false; // nothing here can make a face session without them
  try {
    const res = await fetcher(`${url.replace(/\/$/, '')}/rest/v1/face_sessions?select=session_id&session_id=eq.${encodeURIComponent(user.session_id)}`, {
      headers: { apikey: key, 'accept-profile': 'core', ...(key.startsWith('sb_') ? {} : { authorization: `Bearer ${key}` }) }, signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`answered ${res.status}`);
    const face = (await res.json()).length > 0;
    checked.set(user.session_id, { at: now, face });
    return face;
  } catch (e) { console.warn('[face] could not check a session:', e.message); return true; }
}
