import { callApi } from '@/data/api';
import { hiveSession } from './account';
import { isPreview } from '@/config/channel';

/*
 * Usage tracking in Hive (netlify/functions/usage.mjs, public/hive-track.js).
 * Hive tracks itself as app "hive" (which screens and apps people open), and
 * hands on the batches its apps send through their frames.
 */

/** Save an app's batch as the person signed in to Hive. Quietly drops it when nobody is. */
export async function forwardBatch(batch) {
  if (isPreview) return; // the dev Hive records no usage (docs/dev-hive.md)
  const session = await hiveSession().catch(() => null);
  if (!session) return;
  await callApi('/api/usage', { method: 'POST', body: batch });
}

/** Start tracking Hive itself, once hive-track.js has loaded. Returns a stop function. */
export function trackHive() {
  let stopped = false;
  if (isPreview) return () => {};
  const go = () => {
    if (stopped || !window.hiveTrack) return;
    // Hive names its own screens: its address and history moves (opening and closing an
    // app) aren't screens, and reading them as such logged false quick back-outs.
    window.hiveTrack.start({ app: 'hive', screen: () => current, token: async () => (await hiveSession().catch(() => null))?.token || null });
  };
  if (window.hiveTrack) go(); else window.addEventListener('load', go, { once: true });
  return () => { stopped = true; window.removeEventListener('load', go); window.hiveTrack?.stop(); };
}

/** Name the screen Hive is showing: an open app, a sheet, or home. */
let current = 'home';
export function hiveScreen(view, sheet) {
  current = view ? `app/${view}` : sheet ? `home/${sheet}` : 'home';
  window.hiveTrack?.screen(current);
}

/* Settings → Insights & usage */
export const usageOn = () => callApi('/api/usage/me');
export const setUsageOn = (on) => callApi('/api/usage/me', { method: 'POST', body: { on } });
export const forgetUsage = () => callApi('/api/usage/me', { method: 'DELETE' });
export const loadInsights = ({ app, days, person } = {}) => {
  const q = new URLSearchParams();
  if (app) q.set('app', app);
  if (days) q.set('days', String(days));
  if (person) q.set('person', person);
  return callApi(`/api/usage/insights?${q}`);
};
export const loadClickmap = ({ app, days, person, device, screen } = {}) => {
  const q = new URLSearchParams({ app });
  if (days) q.set('days', String(days));
  if (person) q.set('person', person);
  if (device) q.set('device', device);
  if (screen) q.set('screen', screen);
  return callApi(`/api/usage/clickmap?${q}`);
};
export const loadRead = ({ app, days, person, question } = {}) =>
  callApi('/api/usage/read', { method: 'POST', body: { app: app || null, days, person: person || null, question: question || '' } });

/**
 * Make one of Claude's reads a Ticket Booth ticket, as the person signed in.
 * It files like any ticket: a LearnLeaf task, a GitHub issue, and a session in Brain.
 * Returns { ok } or { error }.
 */
export async function fileTicket(read, { days, email, name }) {
  const { ticketApp, ticketFor } = await import('./insightsModel');
  const post = async (body) => {
    const res = await fetch('/api/tickets', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) throw new Error(data?.error || 'Ticket Booth didn’t answer');
    return data;
  };
  try {
    const { apps } = await post({ action: 'apps' });
    const picked = ticketApp(read.app, apps);
    if (!picked) return { error: 'Ticket Booth has no app list right now. Try again later.' };
    const t = ticketFor(read, { days });
    const out = await post({ action: 'submit', subjectId: picked.id, ticket: { ...t, app: picked.name, email, name: name || '' }, files: [] });
    return { ok: true, id: out.ticketId };
  } catch (e) {
    return { error: `The ticket wasn’t made: ${e.message}.` };
  }
}
