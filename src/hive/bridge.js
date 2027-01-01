import { markFrameReady } from './frameReady';
import { CATALOG } from '@/config/catalog';
import { passFor, supabase } from './account';
import { isPreview } from '@/config/channel';
import { sessionValue, withoutRefresh, faceCookieValue } from './sessionShare';
import { currentTheme, onTheme } from './shell/theme';
import { themeForFrame } from './themes';

/*
 * The conversation between Hive and an app in one of its frames. Messages are
 * plain objects with `type` and `v: 1`.
 *
 *   app → Hive   { type: 'hive:hello' }           "I'm loaded; who's signed in?"
 *   Hive → app   { type: 'hive:pass', pass }      a pass made for that app only
 *   Hive → app   { type: 'hive:signed-out' }      nobody is signed in to Hive
 *   app → Hive   { type: 'hive:close' }           "I'm finished; take me away"
 *                                                  (GalaxyFarm's egg count, once logged)
 *   app → Hive   { type: 'hive:busy', busy }      "someone is using me; don't go back to the
 *                                                  board" (KitchenHub's cook mode; repeated
 *                                                  every minute, busy: false when it ends)
 *
 *   app → Hive   { type: 'hive:session?' }       "send me the sign-in": a dev deploy on the dev/sandbox Hive, or an app
 *                                                 the catalog marks `session` (Live Canvas), on any Hive
 *   Hive → app   { type: 'hive:session', value }  the session cookie value, no refresh token (sessionShare.js)
 *
 *   Hive → app   { type: 'hive:theme', theme }    the theme this Hive wears (shell/theme.js), to the same `session` apps:
 *                                                  with every ask or hello, and again whenever another is picked
 *
 *   Hive → app   { type: 'hive:face', id, session } who is looking at this household screen (a person's id, or
 *                                                  null) and that person's sign-in { access_token, refresh_token },
 *                                                  made by Hive's server for a face the screen recognized
 *                                                  (netlify/lib/faceSession.mjs). Only to apps the catalog marks
 *                                                  `face`, only from a household screen, only to that app's address.
 *
 * Hive answers only a frame it opened, only from that app's own address, and
 * sends the pass only to that address, so another page can't ask for one or
 * read it. The app's server checks the pass before it signs anyone in.
 */
const frameFor = (source) => [...document.querySelectorAll('iframe[data-app]')].find((f) => f.contentWindow === source);
const originOf = (id) => { try { return new URL(CATALOG[id].url).origin; } catch { return null; } };

async function answer(frame, signedIn) {
  const id = frame.dataset.app;
  const origin = originOf(id);
  if (!origin || !frame.contentWindow || CATALOG[id].made) return; // an app made in Live Canvas gets no pass
  let msg = { type: 'hive:signed-out', v: 1 };
  if (signedIn) {
    try {
      const pass = await passFor(id);
      if (pass) msg = { type: 'hive:pass', v: 1, pass };
    } catch (e) {
      console.warn(`[hive] no pass for ${id}:`, e.message);
      return;
    }
  }
  frame.contentWindow.postMessage(msg, origin);
}

const PREVIEW_APP = /^https:\/\/(dev|sandbox)--[a-z0-9-]+\.netlify\.app$/;

/** Give a framed app that can't see Hive's cookie this Hive's sign-in, without its refresh token (see sessionShare.js). */
function pushSession(frame) {
  const app = CATALOG[frame.dataset.app];
  // On a household screen with a face in view, an app a face may open gets that person's sign-in instead (sendFace).
  if (screenFaces && lastFace && app?.session && app.face) { sendFace(frame); return; }
  pushScreen(frame);
}

/** The Hive sign-in this page itself holds (on a household screen: the screen's). */
function pushScreen(frame) {
  const app = CATALOG[frame.dataset.app];
  const origin = originOf(frame.dataset.app);
  if (!origin || !frame.contentWindow || app.made || !(app.session || (isPreview && PREVIEW_APP.test(origin)))) return;
  const value = withoutRefresh(sessionValue(document.cookie));
  if (value) frame.contentWindow.postMessage({ type: 'hive:session', v: 1, value }, origin);
  else if (app.session) frame.contentWindow.postMessage({ type: 'hive:signed-out', v: 1 }, origin);
}
const pushAll = () => document.querySelectorAll('iframe[data-app]').forEach(pushSession);

/** Hand Hive's theme to an app that wears it: the ones built from hive-kit, which are the `session` ones. */
function pushTheme(frame) {
  const app = CATALOG[frame.dataset.app];
  const origin = originOf(frame.dataset.app);
  if (!origin || !frame.contentWindow || app.made || !app.session) return;
  frame.contentWindow.postMessage({ type: 'hive:theme', v: 1, theme: themeForFrame(currentTheme(), location.origin) }, origin);
}

/** An app asked: renew a sign-in that has run out before handing it over (Hive may have been asleep for hours). */
async function sendSession(frame) {
  try { await (await supabase()).auth.getSession(); } catch { /* offline: send what there is */ }
  pushSession(frame);
}

/**
 * Listen for apps saying hello. `isSignedIn()` is true, false, or null while
 * Hive is still loading its session. Returns a function that stops listening.
 */
export function startBridge(isSignedIn) {
  let off = () => {};
  let following = false;
  // Whenever this Hive's own session changes (sign-in, hourly refresh), hand it to the open apps that need it.
  const follow = () => {
    if (following) return;
    following = true;
    supabase().then((sb) => {
      const { data } = sb.auth.onAuthStateChange(() => setTimeout(pushAll, 100));
      off = () => data.subscription.unsubscribe();
    }).catch(() => { following = false; });
  };
  if (isPreview) follow();
  const offTheme = onTheme(() => document.querySelectorAll('iframe[data-app]').forEach(pushTheme));
  const onMessage = (e) => {
    if (e.data?.type === 'hive:session?') {
      const f = frameFor(e.source);
      if (f && e.origin === originOf(f.dataset.app)) { if (CATALOG[f.dataset.app].session) follow(); pushTheme(f); sendSession(f); }
      return;
    }
    if (e.data?.type === 'hive:edge') {
      // The app's color along its bottom edge, so the strip Hive keeps clear for the home bar matches it.
      const f = frameFor(e.source);
      if (f && e.origin === originOf(f.dataset.app) && /^rgb\(\d{1,3},\d{1,3},\d{1,3}\)$/.test(e.data.color)) f.closest('.frame-view')?.style.setProperty('--edge', e.data.color);
      return;
    }
    if (e.data?.type !== 'hive:hello') return;
    const frame = frameFor(e.source);
    if (frame?.dataset.app) markFrameReady(frame.dataset.app); // it's up: the open can reveal it
    if (!frame || e.origin !== originOf(frame.dataset.app)) return;
    pushTheme(frame);
    const signedIn = isSignedIn();
    if (signedIn === null) return; // still loading: announce() answers every frame once it knows
    answer(frame, signedIn);
  };
  window.addEventListener('message', onMessage);
  return () => { off(); offTheme(); window.removeEventListener('message', onMessage); };
}

/** Tell every open app the Hive sign-in changed. */
export function announce(signedIn) {
  document.querySelectorAll('iframe[data-app]').forEach((f) => answer(f, signedIn));
}

/**
 * Listen for an app asking to be closed. Only a frame Hive opened, only from
 * that app's own address: another page can't close what you're looking at.
 * `onClose(id)` gets the app's id. Returns a function that stops listening.
 */
export function listenForClose(onClose) {
  const onMessage = (e) => {
    if (e.data?.type !== 'hive:close') return;
    const frame = frameFor(e.source);
    if (!frame || e.origin !== originOf(frame.dataset.app)) return;
    onClose(frame.dataset.app);
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

/**
 * Listen for an app saying it is in use, or no longer. Only a frame Hive
 * opened, only from that app's own address. `onBusy(id, busy)`. Returns a
 * function that stops listening.
 */
export function listenForBusy(onBusy) {
  const onMessage = (e) => {
    if (e.data?.type !== 'hive:busy') return;
    const frame = frameFor(e.source);
    if (!frame || e.origin !== originOf(frame.dataset.app)) return;
    onBusy(frame.dataset.app, e.data.busy !== false);
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

/**
 * Listen for an app's usage batch (public/hive-track.js) and hand it on to
 * Hive's server as whoever is signed in here. Only a frame Hive opened, only
 * from that app's own address, and the app is named by Hive, not by the
 * frame, so one app can't file events as another. Returns a function that
 * stops listening.
 */
export function listenForUsage(onBatch) {
  const onMessage = (e) => {
    if (e.data?.type !== 'hive:usage' || !e.data.batch || typeof e.data.batch !== 'object') return;
    const frame = frameFor(e.source);
    if (!frame || e.origin !== originOf(frame.dataset.app)) return;
    onBatch({ ...e.data.batch, app: frame.dataset.app, in_hive: true });
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

/**
 * One header per app (public/hive-chrome.js): an app with a Hive button in
 * its own header asks Hive to step aside (`hive:chrome?`, or `has: false` on a
 * page without one, to bring Hive's bar back), then reports taps
 * on it (`hive:home`) and asks for Hive's menu beside it (`hive:menu`, with
 * the button's rect in the app's viewport). Only a frame Hive opened, only
 * from that app's own address. Hive answers the ask with `hive:chrome`.
 * Returns a function that stops listening.
 */
export function listenForChrome({ onAsk, onHome, onMenu }) {
  const onMessage = (e) => {
    const t = e.data?.type;
    if (t !== 'hive:chrome?' && t !== 'hive:home' && t !== 'hive:menu') return;
    const frame = frameFor(e.source);
    const id = frame?.dataset.app;
    const origin = id && originOf(id);
    if (!origin || e.origin !== origin) return;
    if (t === 'hive:chrome?') {
      const has = e.data.has !== false;
      onAsk(id, has);
      if (has) frame.contentWindow.postMessage({ type: 'hive:chrome', v: 1 }, origin);
    } else if (t === 'hive:home') {
      onHome(id);
    } else {
      const r = e.data.rect || {};
      const f = frame.getBoundingClientRect();
      const n = (v) => (Number.isFinite(v) ? v : 0);
      onMenu(id, { left: f.left + n(r.left), top: f.top + n(r.top), width: n(r.width), height: n(r.height), right: f.left + n(r.left) + n(r.width), bottom: f.top + n(r.top) + n(r.height) });
    }
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

let lastFace = null, screenFaces = false;
const recent = new Map(); // person + app -> { at, promise }: one session per person per app per minute (two apps never share one sign-in: a shared refresh token would be revoked)

/** A session for this person from Hive's server (netlify/lib/faceSession.mjs): only a household screen gets one. */
async function faceSessionFor(personId, app) {
  const k = `${personId}:${app}`;
  const hit = recent.get(k);
  if (hit && Date.now() - hit.at < 60000) return hit.promise;
  const promise = (async () => {
    const { data } = await (await supabase()).auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return null;
    const res = await fetch('/api/hive/screens/face', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ person: personId }) });
    if (!res.ok) throw new Error(`face sign-in answered ${res.status}`);
    const s = await res.json();
    return { access_token: s.access_token, refresh_token: s.refresh_token };
  })();
  recent.set(k, { at: Date.now(), promise });
  promise.catch(() => recent.delete(k));
  return promise;
}

async function sendFace(frame) {
  const id = frame.dataset.app;
  const origin = originOf(id);
  if (!origin || !frame.contentWindow || !CATALOG[id]?.face || CATALOG[id].made || !screenFaces) return;
  const who = lastFace;
  let session = null;
  try { session = who ? await faceSessionFor(who, id) : null; } catch (e) { console.warn(`[hive] no face sign-in for ${id}:`, e.message); }
  if (who !== lastFace) return; // they moved on while the session was made
  if (CATALOG[id].session) {
    // Apps that take Hive's own sign-in (Calendar, Tasks...): open as that person, or back to the screen's own when nobody is in view.
    const value = session ? faceCookieValue(session) : null;
    if (value) frame.contentWindow.postMessage({ type: 'hive:session', v: 1, value }, origin);
    else pushScreen(frame);
    return;
  }
  frame.contentWindow?.postMessage({ type: 'hive:face', v: 1, id: session ? who : null, session }, origin);
}

/** Tell the open apps that take it who is looking at the screen (a person's id, or null). Repeats are dropped. */
export function announceFace(personId, isScreen = false) {
  const id = personId || null;
  screenFaces = Boolean(isScreen);
  if (id === lastFace) return;
  lastFace = id;
  document.querySelectorAll('iframe[data-app]').forEach(sendFace);
}

/** An app that takes the hint says hello or asks: tell it who is looking now. Returns a stop function. */
export function startFaceHints() {
  const onMessage = (e) => {
    if (e.data?.type !== 'hive:hello' && e.data?.type !== 'hive:face?') return;
    const frame = frameFor(e.source);
    if (frame && e.origin === originOf(frame.dataset.app)) sendFace(frame);
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}
