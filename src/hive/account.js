import { useEffect, useState } from 'react';
import { followEmailLink } from './emailLink';
import { hasPending } from './googleReturn';
import { SESSION_COOKIE, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, sessionCookieOptions } from '@/config/supabase';

/**
 * The Hive account: one sign-in (email and password, or Google) on Hive's
 * Supabase project, the same account every app uses once it has moved there
 * (docs/supabase-migration-plan.md). Apps not yet moved get a pass instead
 * (bridge.js), matched by email, so only a confirmed email counts.
 *
 * Accounts from before the move (Hive's old Firebase project, and the apps'
 * own) keep their passwords: if Supabase doesn't know the password yet,
 * /api/auth/carry-over checks it against the old project and moves it.
 *
 * Supabase loads only when it's first needed.
 */
export const accountsOn = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

/*
 * The session lives in a cookie for the whole shared domain
 * (src/config/supabase.js), so signing in here signs you in to every app
 * under it, and signing out signs you out of them all.
 */
let loading = null;
export function supabase() {
  loading ??= import('@supabase/ssr').then(async ({ createBrowserClient }) => {
    const sb = createBrowserClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      cookieOptions: sessionCookieOptions(),
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    });
    await adoptOldSession(sb);
    await followEmailLink(sb);
    // Back from Connect Google (googleConnect.js): hand Google's tokens to the server.
    if (hasPending(sessionStorage)) import('./googleConnect').then((m) => m.finishGoogleConnect(sb)).catch(() => {});
    return sb;
  });
  return loading;
}

/** A sign-in saved the old way (this address's own storage) moves into the shared cookie, once. */
async function adoptOldSession(sb) {
  let old;
  try { old = JSON.parse(localStorage.getItem(SESSION_COOKIE) || 'null'); } catch { old = null; }
  if (!old?.refresh_token) return;
  try {
    const { data } = await sb.auth.getSession();
    if (!data.session) await sb.auth.setSession({ access_token: old.access_token, refresh_token: old.refresh_token });
  } catch { /* expired: they sign in again */ }
  try { localStorage.removeItem(SESSION_COOKIE); } catch { /* ignore */ }
}

const confirmed = (u) => Boolean(u?.email_confirmed_at || u?.confirmed_at);
const shape = (u) => (u ? {
  uid: u.id, email: u.email,
  name: u.user_metadata?.display_name || u.user_metadata?.full_name || u.user_metadata?.name || null,
  verified: confirmed(u),
  // A household screen (the fridge tablet signed in as the household): its
  // household id, set only by Hive's server (netlify/lib/screens.mjs).
  screen: u.app_metadata?.hive_screen || null,
  // What this person shows on the household screen's Both view: { google, learnleaf, wander }.
  share: u.user_metadata?.hive_screen_share || {},
} : null);

/**
 * { user, ready, recovering }. `user` is { uid, email, name, verified } or null.
 * `recovering` is true after following a reset-password link, until a new
 * password is set.
 */
export function useHiveUser() {
  const [state, setState] = useState({ user: null, ready: !accountsOn, recovering: false });
  useEffect(() => {
    if (!accountsOn) return;
    let off = () => {};
    let live = true;
    supabase().then((sb) => {
      if (!live) return;
      const { data } = sb.auth.onAuthStateChange((event, session) => {
        setState((s) => ({
          ready: true,
          user: shape(session?.user),
          recovering: event === 'PASSWORD_RECOVERY' ? true : event === 'SIGNED_OUT' ? false : s.recovering,
        }));
      });
      off = () => data.subscription.unsubscribe();
    }).catch(() => live && setState({ user: null, ready: true, recovering: false }));
    return () => { live = false; off(); };
  }, []);
  return state;
}

/** Throws Supabase's error, so authMessage can explain it. */
const must = ({ data, error }) => { if (error) throw error; return data; };

export async function signInWithEmail(email, password) {
  const sb = await supabase();
  email = email.trim();
  const first = await sb.auth.signInWithPassword({ email, password });
  if (!first.error) return;
  if (first.error.code !== 'invalid_credentials') throw first.error;
  // Maybe an account from before the move: let the server bring its password over.
  const r = await fetch('/api/auth/carry-over', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
  }).catch(() => null);
  if (!r?.ok) throw first.error;
  const d = await r.json().catch(() => ({}));
  if (d.how === 'token') return void must(await sb.auth.verifyOtp({ token_hash: d.token, type: 'magiclink' }));
  if (d.how === 'email') throw Object.assign(new Error('emailed'), { code: 'carry_over_emailed' });
  must(await sb.auth.signInWithPassword({ email, password }));
}

/** New account: Supabase sends the confirmation email. */
export async function createAccount(name, email, password) {
  const sb = await supabase();
  const data = must(await sb.auth.signUp({
    email: email.trim(), password,
    options: { data: { display_name: name.trim() || undefined }, emailRedirectTo: `${location.origin}/` },
  }));
  // With confirmation on, Supabase returns no session and, for an email that
  // already has an account, a user with no identities.
  if (data.user && !data.user.identities?.length) {
    // Everyone who used an older app already has an account (combined by
    // email). If this password is theirs, or an old app's, just sign them in.
    try {
      await signInWithEmail(email, password);
      return { needsConfirm: false };
    } catch {
      throw Object.assign(new Error('exists'), { code: 'user_already_exists' });
    }
  }
  return { needsConfirm: !data.session };
}

export async function resendConfirmation(email) {
  const sb = await supabase();
  must(await sb.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: `${location.origin}/` } }));
}

/** After clicking the link in the email: true if this browser now has a confirmed sign-in. */
export async function checkConfirmed() {
  const sb = await supabase();
  const { data } = await sb.auth.refreshSession();
  return confirmed(data?.user);
}

export async function resetPassword(email) {
  const sb = await supabase();
  must(await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/` }));
}

/** From the reset link: the new password. */
export async function setNewPassword(password) {
  const sb = await supabase();
  must(await sb.auth.updateUser({ password }));
}

/** Plain-English message for a Supabase Auth error. */
export function authMessage(e) {
  const code = e?.code || '';
  const text = String(e?.message || '');
  if (code === 'empty_name') return 'Type a name first.';
  if (code === 'invalid_credentials') return 'That email and password don’t match.';
  if (code === 'carry_over_emailed') return 'Almost there: we emailed you a link to finish signing in. Open it on this device.';
  if (code === 'email_not_confirmed') return 'Confirm your email first: open the link we sent you.';
  if (code === 'user_already_exists' || code === 'email_exists') return 'There’s already an account with that email. Sign in with a password you’ve used in any of the apps, or reset it.';
  if (code === 'weak_password') return 'Use a longer password: at least 6 characters.';
  if (code === 'email_address_invalid' || code === 'validation_failed') return 'That doesn’t look like an email address.';
  if (/rate_limit|over_.*limit/.test(code)) return 'Too many tries. Wait a minute, then try again.';
  if (code === 'same_password') return 'That’s your current password. Choose a new one.';
  if (code === 'signup_disabled' || code === 'provider_disabled') return 'That way of signing in isn’t turned on for Hive yet.';
  if (/fetch|network/i.test(text)) return 'Can’t reach the internet right now.';
  return 'Something went wrong. Try again.';
}

/** Google: leaves the page and comes back signed in. */
export async function signInWithGoogle() {
  const sb = await supabase();
  must(await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${location.origin}${location.pathname}`, queryParams: { prompt: 'select_account' } },
  }));
}

export async function signOut() {
  const sb = await supabase();
  // This device only: a household screen account can be signed in on several devices
  // (a regenerated code signs in as the same screen), so a global sign-out would
  // kick every other screen out too.
  await sb.auth.signOut({ scope: 'local' });
}

/**
 * The signed-in Hive user's access token, for the board's own API to act as
 * them (src/data/api.js). Null when nobody is signed in or their email isn't
 * confirmed. Waits for a saved sign-in to load first.
 */
export async function idToken(opts) {
  return (await hiveSession(opts))?.token || null;
}

/**
 * { token, uid } for the signed-in, confirmed Hive user, or null. A token that
 * is about to run out (or `fresh`: the server said it had) is refreshed first:
 * a tablet left alone can hold one past its hour, and the board would then be
 * read as nobody.
 */
export async function hiveSession({ fresh = false } = {}) {
  if (!accountsOn) return null;
  try {
    const sb = await supabase();
    let { data: { session } } = await sb.auth.getSession();
    if (session && (fresh || (session.expires_at || 0) * 1000 < Date.now() + 60000)) {
      const r = await sb.auth.refreshSession();
      session = r.data?.session || (fresh ? null : session);
    }
    return session && confirmed(session.user) ? { token: session.access_token, uid: session.user.id } : null;
  } catch {
    return null;
  }
}

/** Fired on window when the Hive user signs in, out, or confirms their email. */
export const USER_CHANGED = 'hive:user-changed';

/**
 * A two-minute pass for one app, from /api/hive/pass. Null when signed out.
 * Throws with a readable message when the server says no.
 */
export async function passFor(app) {
  const token = await idToken();
  if (!token) return null;
  const res = await fetch('/api/hive/pass', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ app }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Hive answered ${res.status}`);
  return body.pass;
}

/* ------------------------------------------------------------ households -- */

/** My household and its people: { id, name, role, members: [{ id, name, email, role }] } or null. */
export async function myHousehold() {
  const sb = await supabase();
  const core = sb.schema('core');
  const { data: hid } = await core.rpc('my_household');
  if (!hid) return null;
  const [h, m] = await Promise.all([
    core.from('households').select('id, name').eq('id', hid).single(),
    core.from('household_members').select('user_id, role').eq('household_id', hid),
  ]);
  if (h.error) throw h.error;
  const ids = (m.data || []).map((x) => x.user_id);
  const { data: people } = ids.length ? await core.from('profiles').select('id, email, display_name').in('id', ids) : { data: [] };
  const me = (await sb.auth.getUser()).data.user?.id;
  const all = (m.data || []).map((x) => {
    const p = people?.find((y) => y.id === x.user_id) || {};
    return { id: x.user_id, role: x.role, email: p.email || '', name: p.display_name || p.email || 'Someone', me: x.user_id === me };
  });
  const members = all.filter((x) => x.role !== 'screen');
  const screens = all.filter((x) => x.role === 'screen').map((x) => ({ id: x.id, name: x.name, me: x.me }));
  return { id: h.data.id, name: h.data.name, role: all.find((x) => x.me)?.role || 'member', members, screens };
}

/* ----------------------------------------------------- household screens -- */

/**
 * Owner: a one-time code (8 characters, 10 minutes) that makes a device this
 * household's screen: signed in as the household, not as a person
 * (netlify/lib/screens.mjs). { code, expiresAt }.
 */
export async function screenCode(householdId, name, screenId = null) {
  const sb = await supabase();
  const rows = must(await sb.schema('core').rpc('create_screen_code', { hid: householdId, screen_name: String(name || '').trim(), for_screen: screenId }));
  const r = Array.isArray(rows) ? rows[0] : rows;
  return { code: r.code, expiresAt: new Date(r.expires_at) };
}

/** The code shown in two halves, as people read it out: ABCD-EF23. */
export const showCode = (c) => (c && c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c || '');

/**
 * On the device that will be the screen: trade the owner's code for the
 * household's sign-in. Whoever was signed in here is signed out first (here
 * only, not on their other devices).
 */
export async function pairAsScreen(code) {
  const res = await fetch('/api/hive/screens/claim', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
  }).catch(() => null);
  if (!res) throw new Error('network error');
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || 'That code doesn’t work.'), { code: 'screen_code', shown: body.error });
  const sb = await supabase();
  await sb.auth.signOut({ scope: 'local' }).catch(() => {});
  must(await sb.auth.verifyOtp({ token_hash: body.token, type: 'magiclink' }));
  return body.name;
}

/**
 * Hive Brain keys: one per computer, cloud environment or agent that reports
 * what it is doing (muster hooks install --key …). The key is shown once;
 * only its SHA-256 is kept, in core.api_tokens under app 'brain'.
 */
export async function brainKeys() {
  const sb = await supabase();
  return must(await sb.schema('core').from('api_tokens')
    .select('hash,label,created_at,last_used_at').eq('app', 'brain').is('revoked_at', null)
    .order('created_at', { ascending: false }));
}

/** Make a brain key. Returns the key itself, the only time anyone sees it. */
export async function makeBrainKey(label) {
  const sb = await supabase();
  return must(await sb.schema('brain').rpc('create_key', { label: String(label || '').trim() }));
}

/** Revoke a brain key: that one reporter stops, nothing else changes. */
export async function revokeBrainKey(hash) {
  const sb = await supabase();
  must(await sb.schema('core').from('api_tokens').update({ revoked_at: new Date().toISOString() }).eq('hash', hash).eq('app', 'brain'));
}

/**
 * Alexa voice: type the code the Echo read out ("Alexa, ask ranch hive to link
 * my voice") and that voice acts as you. Codes last ten minutes, work once,
 * and five wrong tries lock it for ten minutes (brain.alexa_link).
 */
export async function linkAlexaVoice(code) {
  const sb = await supabase();
  const r = must(await sb.schema('brain').rpc('alexa_link', { code: String(code || '').replace(/\D/g, '') }));
  if (r !== 'linked') throw new Error('That code did not work. Ask the Echo for a new one.');
  return r;
}

/** How many Alexa voices are linked to me. */
export async function alexaVoices() {
  const sb = await supabase();
  return must(await sb.schema('brain').rpc('alexa_my_voices'));
}

/** Unlink all of my Alexa voices. */
export async function unlinkAlexaVoices() {
  const sb = await supabase();
  return must(await sb.schema('brain').rpc('alexa_unlink_mine'));
}

/** Owner: remove one of the household's screens. Its sign-in ends everywhere. */
export async function removeScreen(id) {
  const token = await idToken();
  const res = await fetch(`/api/hive/screens/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || 'Couldn’t remove it'), { code: 'screen_code', shown: body.error });
}

/** Owner: the theme picked for a screen ({ theme } or null), and picking one. The screen follows within a minute. */
export async function screenTheme(id, theme) {
  const token = await idToken();
  const res = await fetch(`/api/hive/screens/${encodeURIComponent(id)}`, {
    method: theme ? 'PATCH' : 'GET', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(theme ? { body: JSON.stringify({ theme }) } : {}),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || 'Couldn’t change it'), { code: 'screen_code', shown: body.error });
  return body.theme;
}

/** On a household screen: the theme its owner picked for it from their own phone, or null (its account, read fresh). */
export async function pickedForMe() {
  const { data } = await (await supabase()).auth.getUser();
  return data?.user?.app_metadata?.hive_theme || null;
}

/**
 * Show (or stop showing) my calendar and Google Tasks, LearnLeaf tasks or
 * trips on my household's screen. Mine to set, so it lives on my own sign-in
 * (user_metadata); the board's server reads it before reading anything of mine.
 */
export async function setScreenShare(key, on) {
  const sb = await supabase();
  const u = (await sb.auth.getUser()).data.user;
  if (!u) throw Object.assign(new Error('signed out'), { code: 'signed_out' });
  const next = { ...(u.user_metadata?.hive_screen_share || {}), [key]: Boolean(on) };
  must(await sb.auth.updateUser({ data: { hive_screen_share: next } }));
  return next;
}

/**
 * My name as housemates see it, everywhere in Hive and the apps: the profile
 * (what household lists read) and the sign-in's own metadata (what `user.name`
 * reads). Only the name: the database lets nobody change anything else.
 */
export async function setMyName(name) {
  const clean = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (!clean) throw Object.assign(new Error('empty'), { code: 'empty_name' });
  const sb = await supabase();
  const me = (await sb.auth.getUser()).data.user?.id;
  if (!me) throw Object.assign(new Error('signed out'), { code: 'signed_out' });
  must(await sb.schema('core').from('profiles').update({ display_name: clean }).eq('id', me));
  must(await sb.auth.updateUser({ data: { display_name: clean } }));
  return clean;
}

export async function createHousehold(name) {
  const sb = await supabase();
  return must(await sb.schema('core').rpc('create_household', { name: name.trim() }));
}

export async function inviteCode(householdId) {
  const sb = await supabase();
  return must(await sb.schema('core').rpc('create_invite', { hid: householdId }));
}

/** Replace the household's lasting code; the old one stops working. */
export async function newInviteCode(householdId) {
  const sb = await supabase();
  return must(await sb.schema('core').rpc('reset_invite', { hid: householdId }));
}

/** Owner: take someone out of the household (or yourself, to leave). */
export async function removeMember(householdId, userId) {
  const sb = await supabase();
  must(await sb.schema('core').rpc('remove_member', { hid: householdId, who: userId }));
}

/** Owner: move a member to event partner (KitchenHub events only, every event). */
export async function makeEventPartner(householdId, userId, canEdit = true) {
  const sb = await supabase();
  must(await sb.schema('kitchen').rpc('make_event_partner', { hid: householdId, who: userId, edit: canEdit }));
}

/** The household's event partners: [{ user_id, name, email, can_edit }]. */
export async function eventPartners(householdId) {
  const sb = await supabase();
  return must(await sb.schema('kitchen').rpc('household_partners', { hid: householdId })) || [];
}

/** Owner: stop someone being an event partner. */
export async function removeEventPartner(householdId, userId) {
  const sb = await supabase();
  must(await sb.schema('kitchen').rpc('remove_event_partner', { hid: householdId, who: userId }));
}

export async function joinHousehold(code) {
  const sb = await supabase();
  const r = await sb.schema('core').rpc('join_household', { invite: code.trim() });
  if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code === 'P0002' ? 'bad_invite' : r.error.code });
  return r.data;
}

/** Plain-English message for a household error. */
export function householdMessage(e) {
  if (e?.code === 'screen_code' && e.shown) return e.shown;
  if (e?.code === 'bad_invite') return 'That code doesn’t work. It may be used up or more than a week old.';
  if (e?.code === 'P0001' && e.message) return e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.';
  if (e?.code === '42501') return 'Only the household’s owner can do that.';
  return authMessage(e);
}
