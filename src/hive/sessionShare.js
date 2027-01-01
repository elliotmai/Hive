/*
 * Dev Hive only (docs/dev-hive.md): hand the signed-in session to a framed
 * dev app. The shared hive-auth cookie only exists on *.flyingdoublemranch.com,
 * so an app on dev--<site>.netlify.app can't see it. Instead the preview Hive
 * sends the session to that one frame (bridge.js, `hive:session`), and
 * public/hive-chrome.js in the app writes it as that app's own cookie.
 *
 * The copy has NO refresh token: two places refreshing one token would trip
 * Supabase's reuse detection and could revoke the real session. The app's
 * copy simply runs out with the access token (about an hour) and the next
 * push from Hive replaces it.
 */
const PREFIX = 'base64-';

const b64urlDecode = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
const b64urlEncode = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** The whole session cookie value ("base64-…") from `document.cookie`, chunks joined, or null. */
export function sessionValue(cookieString, name = 'hive-auth') {
  const jar = new Map();
  for (const part of String(cookieString || '').split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0) jar.set(part.slice(0, i), part.slice(i + 1));
  }
  const dec = (v) => { try { return decodeURIComponent(v); } catch { return ''; } };
  if (jar.has(name)) return dec(jar.get(name)) || null;
  let out = '';
  for (let n = 0; jar.has(`${name}.${n}`); n += 1) out += dec(jar.get(`${name}.${n}`));
  return out || null;
}

/** The same session without its refresh token, as a cookie value, or null if it isn't a usable session. */
export function withoutRefresh(value) {
  if (!value || !value.startsWith(PREFIX)) return null;
  try {
    const s = JSON.parse(b64urlDecode(value.slice(PREFIX.length)));
    if (!s?.access_token || !s.user) return null;
    return PREFIX + b64urlEncode(JSON.stringify({ ...s, refresh_token: '' }));
  } catch { return null; }
}

/**
 * A session cookie value ("base64-…", no refresh token) for a face sign-in { access_token }, built from the token's own
 * claims, so a `session` app (Calendar, Tasks...) can open as that person on a household screen. Null if the token is unreadable.
 */
export function faceCookieValue(session) {
  try {
    const token = session?.access_token;
    const claims = JSON.parse(b64urlDecode(String(token).split('.')[1]));
    if (!claims?.sub) return null;
    return PREFIX + b64urlEncode(JSON.stringify({
      access_token: token, refresh_token: '', token_type: 'bearer', expires_at: claims.exp,
      expires_in: Math.max(0, claims.exp - Math.floor(Date.now() / 1000)),
      user: { id: claims.sub, aud: 'authenticated', role: 'authenticated', email: claims.email || null, app_metadata: claims.app_metadata || {}, user_metadata: claims.user_metadata || {} },
    }));
  } catch { return null; }
}
