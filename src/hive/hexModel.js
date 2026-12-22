/**
 * Brain's honeycomb as pure functions (hexModel.test.js): where every cell
 * sits (a project's cell in the middle of its own cluster, its sessions round
 * it, clusters on one big hex lattice so they never touch), what state a
 * session cell is in, and what its session is doing right now, from the
 * newest stream step, so a cell reads at a glance.
 */
import { QUIET_MS } from './liveModel.js';

const SQRT3 = Math.sqrt(3);
/* The six neighbors of a cell in axial coordinates. */
const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

/** Pointy-top hex, axial (q, r) to the middle of the cell, in cell widths of radius 1. */
export const axialXY = (q, r) => ({ x: SQRT3 * (q + r / 2), y: 1.5 * r });

/** The first `n` cells of a spiral round (0, 0): the middle, then ring 1, ring 2, and so on. */
export function spiral(n) {
  const out = [[0, 0]];
  for (let ring = 1; out.length < n; ring++) {
    let q = -ring, r = ring; // the ring's southwest corner, then six sides
    for (const [dq, dr] of [DIRS[0], DIRS[1], DIRS[2], DIRS[3], DIRS[4], DIRS[5]]) {
      for (let i = 0; i < ring && out.length < n; i++) { out.push([q, r]); q += dq; r += dr; }
    }
  }
  return out.slice(0, n);
}

/** How many rings of cells round the middle `n` cells need. */
export const ringsFor = (n) => { let rings = 0; while (1 + 3 * rings * (rings + 1) < n) rings++; return rings; };

/**
 * Every cell of the comb. `world` is orbitWorld(): projects with `sessions`.
 * A cluster is a project cell (id `p:<id>`) with its sessions in a spiral
 * round it; clusters sit on a lattice D cells apart, so no two ever touch.
 * Coordinates are in cell radii; the screen multiplies by its cell size.
 */
export function combLayout(world) {
  const rmax = Math.max(0, ...world.map((p) => ringsFor(1 + p.sessions.length)));
  const gap = 2 * rmax + 2;
  const centers = spiral(world.length);
  const cells = [];
  world.forEach((p, i) => {
    const [cq, cr] = centers[i];
    const own = spiral(1 + p.sessions.length);
    own.forEach(([q, r], j) => {
      const { x, y } = axialXY(cq * gap + q, cr * gap + r);
      cells.push(j === 0
        ? { id: `p:${p.id}`, kind: 'project', projectId: p.id, x, y }
        : { id: p.sessions[j - 1].id, kind: 'session', projectId: p.id, x, y });
    });
  });
  return cells;
}

/** The box round cells, in cell radii: { x0, y0, x1, y1 }. */
export function boundsOf(cells) {
  if (!cells.length) return { x0: -2, y0: -2, x1: 2, y1: 2 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of cells) { x0 = Math.min(x0, c.x - SQRT3 / 2); x1 = Math.max(x1, c.x + SQRT3 / 2); y0 = Math.min(y0, c.y - 1); y1 = Math.max(y1, c.y + 1); }
  return { x0, y0, x1, y1 };
}

/**
 * A session cell's look: 'needs' (it waits on the person; coral), 'held'
 * (parked by the person), 'work' (running now) or 'done'. `needIds` and
 * `heldIds` are sets of node ids from needsYou() and heldAsks().
 */
export function cellState(session, needIds = new Set(), heldIds = new Set()) {
  const ids = [session.id, ...session.subs.map((s) => s.id)];
  if (session.state === 'waiting' || ids.some((id) => needIds.has(id))) return 'needs';
  if (ids.some((id) => heldIds.has(id))) return 'held';
  return session.state === 'working' ? 'work' : 'done';
}

const READ = new Set(['Read', 'Grep', 'Glob', 'NotebookRead', 'LS']);
const WRITE = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const WEB = new Set(['WebSearch', 'WebFetch']);
const AGENT = new Set(['Agent', 'Task']);

/** One word for what a stream row is: Running, Reading, Editing, Searching, Delegating, Thinking, Saying, Asked. */
export function actionOf(row) {
  if (!row) return 'Working';
  if (row.kind === 'prompt') return 'Asked';
  if (row.kind === 'thought') return 'Thinking';
  if (row.kind === 'text') return 'Saying';
  const t = String(row.tool ?? '');
  if (t === 'Bash') return 'Running';
  if (READ.has(t)) return 'Reading';
  if (WRITE.has(t)) return 'Editing';
  if (WEB.has(t)) return 'Searching';
  if (AGENT.has(t)) return 'Delegating';
  if (t.startsWith('mcp__')) return 'Using a tool';
  return 'Working';
}

/**
 * What a working cell shows: the newest step in plain words, its action word,
 * and how long ago. With no word for QUIET_MS it reads as quiet, not running.
 * `step` is the newest stream row of the session (or null before any arrive);
 * `fallback` is the newest brain event's words.
 */
export function glance(step, fallback, now) {
  const at = step ? Date.parse(step.at) : fallback?.when ? Date.parse(fallback.when) : NaN;
  const age = Number.isFinite(at) ? Math.max(0, Math.round((now - at) / 1000)) : null;
  const quiet = age !== null && age * 1000 >= QUIET_MS;
  const text = step?.body || fallback?.text || 'Starting up';
  return { text, action: quiet ? 'Quiet' : step ? actionOf(step) : 'Working', age, quiet, key: step?.id ?? (age === null ? 'none' : String(at)) };
}

/** "just now", "42s ago", "7m ago", "2h ago". */
export function ageWords(s) {
  if (s === null || s === undefined) return '';
  if (s < 8) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}
