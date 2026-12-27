/*
 * POST /api/hive/screens/face  { person }  Authorization: Bearer <the screen's token>
 * → { access_token, refresh_token, expires_in } for that household member.
 * Rules and risks: netlify/lib/faceSession.mjs.
 */
import { hiveSession } from '../lib/hiveUser.mjs';
import { faceSession } from '../lib/faceSession.mjs';
import { householdMembers } from '../lib/household.mjs';
import { env, json } from '../lib/shared.mjs';

export const config = { path: '/api/hive/screens/face' };

function rawCall(url, key) {
  const headers = { apikey: key, 'content-type': 'application/json', ...(key.startsWith('sb_') ? {} : { authorization: `Bearer ${key}` }) };
  return async (path, init = {}) => {
    const r = await fetch(`${url.replace(/\/$/, '')}${path}`, { ...init, headers: { ...headers, ...init.headers }, signal: AbortSignal.timeout(8000) });
    const text = await r.text();
    const data = text ? JSON.parse(text) : null;
    if (!r.ok) throw Object.assign(new Error(data?.msg || data?.message || `Supabase answered ${r.status}`), { status: r.status });
    return data;
  };
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const url = env('SUPABASE_URL'), key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return json(503, { error: 'Face sign-in is not set up here yet.' });
  const { user } = await hiveSession(req);
  if (!user) return json(401, { error: 'Sign in to Hive first' });
  const body = await req.json().catch(() => ({}));
  try {
    return json(200, await faceSession(user, body?.person, { call: rawCall(url, key), members: (hid) => householdMembers(hid) }), { 'cache-control': 'no-store' });
  } catch (e) {
    if (e.status && e.status < 500) return json(e.status, { error: e.message });
    console.error('face-session failed:', e.message);
    return json(502, { error: 'Couldn’t sign in by face' });
  }
};
