/**
 * Brain's Live view, as pure functions (liveModel.test.js): which sessions to
 * list, and the stream rows of each. The stream itself is brain.stream, owner
 * only (supabase/migrations/20261216180000_brain_stream.sql), so only the
 * signed-in person's own sessions can have one.
 */
import { label, readableTitles, workKey } from './brainModel.js';
import { projectOf } from './tvModel.js';

const HOUR = 3_600_000;
/* A session heard from this recently still shows. */
export const LIVE_WINDOW_MS = 24 * HOUR;
/* "Working" with no word for this long reads as quiet, not running. */
export const QUIET_MS = 5 * 60_000;

/**
 * The person's own sessions worth watching, running ones first, newest first.
 * A thread's session and its connector chat are one piece of work: one entry
 * that carries every node id it covers (`ids`), so its stream reads whole.
 */
export function liveSessions(nodes, events, me, now = Date.now()) {
  if (!me) return [];
  const named = readableTitles(nodes, events);
  const planetOf = projectOf(named);
  const groups = new Map();
  for (const n of named) {
    if (n.kind !== 'session' || n.owner_id !== me) continue;
    const seen = Date.parse(n.last_seen_at || 0);
    if (!(now - seen < LIVE_WINDOW_MS)) continue;
    const k = workKey(n);
    const g = groups.get(k) ?? { ids: [], top: n };
    g.ids.push(n.id);
    if (String(n.last_seen_at) > String(g.top.last_seen_at)) g.top = n;
    groups.set(k, g);
  }
  const out = [...groups.values()].map(({ ids, top }) => {
    const planet = planetOf.get(top.id);
    const running = top.status === 'working';
    return {
      id: top.id, ids, title: top.title, planet: planet ? label(planet) : null, status: top.status, running,
      quiet: running && now - Date.parse(top.last_seen_at || 0) > QUIET_MS, at: top.last_seen_at, url: top.attrs?.url ?? null,
    };
  });
  return out.sort((a, b) => Number(b.running) - Number(a.running) || String(b.at).localeCompare(String(a.at)));
}

/** A session's stream rows, oldest first. `rows` may hold every session's. */
export function streamOf(rows, ids) {
  const set = new Set(ids);
  return rows.filter((r) => set.has(r.node_id)).sort((a, b) => a.id - b.id);
}

/** The newest step of each session, by node id. */
export function latestSteps(rows) {
  const out = new Map();
  for (const r of rows) {
    const had = out.get(r.node_id);
    if (!had || r.id > had.id) out.set(r.node_id, r);
  }
  return out;
}

/** A session's newest step across all its nodes, or null. */
export function lastStep(rows, ids) {
  const heads = latestSteps(rows);
  let best = null;
  for (const id of ids) { const r = heads.get(id); if (r && (!best || r.id > best.id)) best = r; }
  return best;
}

/** Rows merged by id, oldest first. */
export function mergeStream(list, add) {
  if (!add?.length) return list;
  const byId = new Map(list.map((r) => [r.id, r]));
  for (const r of add) byId.set(r.id, r);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/**
 * Display lines: a run of tool calls with no words between them stays as it
 * is; consecutive reasoning and text rows each keep their own line. Each row
 * gets `gap`, the seconds since the row before it in the same session, shown
 * when it's long (a slow test run), so a pause reads as a pause.
 */
export function withGaps(rows) {
  let prev = null;
  return rows.map((r) => {
    const t = Date.parse(r.at);
    const gap = prev ? Math.round((t - prev) / 1000) : 0;
    prev = t;
    return { ...r, gap: gap >= 20 ? gap : 0 };
  });
}

/** "45s", "3m", "1h 5m": how long a pause was. */
export function span(seconds) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`;
}
