/**
 * Brain's orbit as pure functions (orbitModel.test.js): every project as a
 * planet on one of three rings (working now or needs you, heard from today,
 * quiet), its sessions as moons with their state at the moment shown, and the
 * day's activity for the replay scrubber. `at` is the moment shown: `now` is
 * live, anything earlier replays the brain as it was then.
 */
import { system, label } from './brainModel.js';
import { planetStyle } from './tvModel.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
export const DAY_MS = 24 * HOUR;
/* In a replay, a session that reported within this long before the moment was working then. */
export const BUSY_MS = 20 * MIN;
/* Moons drawn round one planet at most (working ones first). */
export const MAX_MOONS = 8;
export const RINGS = ['Working now', 'Today', 'Quiet'];
const SESSION_KINDS = new Set(['session', 'chat', 'thread']);

/** First and last event time of every node, in ms. */
export function spans(events) {
  const out = new Map();
  for (const e of events) {
    const t = Date.parse(e.at);
    if (!Number.isFinite(t)) continue;
    const s = out.get(e.node_id);
    if (!s) out.set(e.node_id, { first: t, last: t });
    else { if (t < s.first) s.first = t; if (t > s.last) s.last = t; }
  }
  return out;
}

/**
 * A session's state at `at`: 'none' (not started yet, or out of the window),
 * 'working', 'waiting' (its next step is the person's), or 'done'. Live, the
 * node's own status decides; in a replay, whether it was reporting then.
 */
export function stateAt(node, span, at, now, lastAt = null) {
  const first = span?.first ?? Date.parse(node.created_at || node.last_seen_at || 0);
  if (!(first <= at)) return 'none';
  if (at >= now) {
    const last = Math.max(span?.last ?? 0, Date.parse(node.last_seen_at || 0) || 0);
    if (!(now - last < DAY_MS)) return 'none';
    if (node.status === 'working') return 'working';
    if (node.status === 'waiting') return 'waiting';
    return 'done';
  }
  // A replay: what it reported up to that moment decides.
  const before = lastAt ?? (span && span.last <= at ? span.last : null);
  if (before == null || at - before > DAY_MS) return 'none';
  return at - before <= BUSY_MS ? 'working' : 'done';
}

/**
 * The orbit at moment `at`. `needs` is needsYou() (live asks, each with its
 * planet); they only count live, since a replay shows who was working, not
 * what was asked then. Projects come back in ring order, busiest first.
 */
export function orbitWorld(nodes, events, { now = Date.now(), at = now, needs = [], edges = [] } = {}) {
  const live = at >= now;
  const span = spans(events);
  const needBy = new Map();
  if (live) for (const n of needs) { const id = n.planet?.id ?? 'other'; needBy.set(id, [...(needBy.get(id) ?? []), n]); }
  const lastEvent = new Map();
  for (const e of events) {
    const t = Date.parse(e.at);
    if (!(t <= at)) continue;
    const had = lastEvent.get(e.node_id);
    if (!had || t > Date.parse(had.at)) lastEvent.set(e.node_id, e);
  }
  const lastAt = (id) => { const e = lastEvent.get(id); return e ? Date.parse(e.at) : null; };
  const projects = system(nodes, edges)
    .filter((p) => p.node.id !== 'other' || p.moons.length)
    .map((p) => {
      const sessions = p.moons
        .filter((m) => SESSION_KINDS.has(m.node.kind))
        .map((m) => {
          const state = stateAt(m.node, span.get(m.node.id), at, now, lastAt(m.node.id));
          const subs = (m.subs ?? []).filter((s) => stateAt(s, span.get(s.id), at, now, lastAt(s.id)) !== 'none');
          const lastOf = [m.node, ...(m.subs ?? [])].map((n) => lastEvent.get(n.id)).filter(Boolean)
            .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] ?? null;
          return { id: m.node.id, node: m.node, title: m.node.title || label(m.node), kind: m.node.kind, state, subs, last: lastOf, url: m.node.attrs?.url ?? null };
        })
        .filter((s) => s.state !== 'none')
        .sort((a, b) => rank(a.state) - rank(b.state) || String(b.last?.at ?? b.node.last_seen_at).localeCompare(String(a.last?.at ?? a.node.last_seen_at)));
      const asks = needBy.get(p.node.id) ?? [];
      const working = sessions.filter((s) => s.state === 'working').length;
      const ring = asks.length || working ? 0 : sessions.length ? 1 : 2;
      const style = planetStyle(p.node.key);
      return {
        id: p.node.id, node: p.node, name: p.node.id === 'other' ? 'Other work' : label(p.node), color: style.color,
        ring, needs: asks, working, sessions: sessions.slice(0, MAX_MOONS), more: Math.max(0, sessions.length - MAX_MOONS),
        size: 13 + Math.min(13, sessions.length * 2 + working * 2),
      };
    });
  return projects.sort((a, b) => a.ring - b.ring || b.needs.length - a.needs.length || b.working - a.working || b.sessions.length - a.sessions.length || a.name.localeCompare(b.name));
}
const rank = (s) => ({ waiting: 0, working: 1, done: 2 }[s] ?? 3);

/**
 * Where each planet sits: an angle on its ring, spread evenly, stable as
 * planets come and go (seeded by id, then nudged apart).
 */
export function placements(projects) {
  const out = new Map();
  for (let r = 0; r < RINGS.length; r++) {
    const on = projects.filter((p) => p.ring === r).sort((a, b) => seed(a.id) - seed(b.id));
    const off = seed(`ring${r}`) * Math.PI * 2;
    on.forEach((p, i) => out.set(p.id, off + (i / Math.max(1, on.length)) * Math.PI * 2));
  }
  return out;
}
function seed(s) {
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

/** Events per half hour over the last day, oldest first: the replay scrubber's backdrop. */
export function dayBuckets(events, now = Date.now(), slots = 48) {
  const size = DAY_MS / slots;
  const out = new Array(slots).fill(0);
  for (const e of events) {
    const age = now - Date.parse(e.at);
    if (!(age >= 0 && age < DAY_MS)) continue;
    out[slots - 1 - Math.floor(age / size)]++;
  }
  return out;
}

/** Tokens per day for one project's sessions, the last `days` days, oldest first. */
export function projectTokens(project, events, now = Date.now(), days = 7) {
  const ids = new Set(project.sessions.flatMap((s) => [s.id, ...s.subs.map((x) => x.id)]));
  const out = Array.from({ length: days }, (_, i) => ({ day: new Date(now - (days - 1 - i) * DAY_MS), tokens: 0 }));
  for (const e of events) {
    if (!ids.has(e.node_id)) continue;
    const age = Math.floor((startOfDay(now) - startOfDay(Date.parse(e.at))) / DAY_MS);
    if (age >= 0 && age < days) out[days - 1 - age].tokens += Number(e.tokens) || 0;
  }
  return out;
}
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** Decisions recorded by a project's sessions, newest first. */
export function projectDecisions(project, events, n = 12) {
  const ids = new Set(project.sessions.flatMap((s) => [s.id, ...s.subs.map((x) => x.id)]));
  return events.filter((e) => e.type === 'decision' && ids.has(e.node_id) && e.summary)
    .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, n);
}

/** Facts whose subject starts with the project's name (hive.brain.x for Hive). */
export function projectFacts(project, rows) {
  const key = String(project.name).toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!key) return [];
  return rows.filter((k) => k.status !== 'superseded' && String(k.subject || '').toLowerCase().replace(/[^a-z0-9.]+/g, '').split('.')[0] === key);
}
