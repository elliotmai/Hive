/*
 * Flight Watch's map, the parts with no canvas: the Equal Earth projection (equal
 * area, so land and ocean keep honest sizes), great-circle arcs cut where they cross
 * the antimeridian, the day and night line from the real clock, the view transform
 * (pan and zoom), and label declutter. Pure math, so it runs in node tests.
 * FlightMap.jsx paints it.
 */
import { GEO } from './flightsGeo.js';

const RAD = Math.PI / 180;

/** Equal Earth (Šavrič, Patterson and Jenny, 2018). Returns world units (not degrees). */
export function equalEarth(lat, lon) {
  const A1 = 1.340264; const A2 = -0.081106; const A3 = 0.000893; const A4 = 0.003796; const M = Math.sqrt(3) / 2;
  const phi = lat * RAD; const lam = lon * RAD;
  const th = Math.asin(M * Math.sin(phi)); const t2 = th * th; const t6 = t2 * t2 * t2;
  const x = (lam * Math.cos(th)) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)));
  const y = th * (A1 + A2 * t2 + t6 * (A3 + A4 * t2));
  return { x, y };
}

/** The whole world in world units: half-width and half-height. */
export const WORLD = { hx: equalEarth(0, 180).x, hy: equalEarth(90, 0).y };

/**
 * The shorter great circle from a to b ({lat, lon} in degrees), as [lat, lon] samples.
 * `n` samples including both ends.
 */
export function greatCircle(a, b, n = 96) {
  const v = (la, lo) => [Math.cos(la * RAD) * Math.cos(lo * RAD), Math.cos(la * RAD) * Math.sin(lo * RAD), Math.sin(la * RAD)];
  const p0 = v(a.lat, a.lon); const p1 = v(b.lat, b.lon);
  const dot = Math.min(1, Math.max(-1, p0[0] * p1[0] + p0[1] * p1[1] + p0[2] * p1[2]));
  const om = Math.acos(dot); const so = Math.sin(om);
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const k0 = so ? Math.sin((1 - t) * om) / so : 1 - t;
    const k1 = so ? Math.sin(t * om) / so : t;
    const x = k0 * p0[0] + k1 * p1[0]; const y = k0 * p0[1] + k1 * p1[1]; const z = k0 * p0[2] + k1 * p1[2];
    out.push([Math.asin(Math.min(1, Math.max(-1, z))) / RAD, Math.atan2(y, x) / RAD]);
  }
  return out;
}

/** Cut a [lat, lon] path wherever it jumps across the antimeridian, so no arc streaks across the world. */
export function splitAntimeridian(points) {
  const segs = [];
  let cur = [];
  let prev = null;
  for (const p of points) {
    if (prev !== null && Math.abs(p[1] - prev) > 180) { segs.push(cur); cur = []; }
    cur.push(p);
    prev = p[1];
  }
  if (cur.length) segs.push(cur);
  return segs;
}

/** An arc between two airports as world-unit segments, ready to draw. */
export function arcSegments(a, b, n = 96) {
  return splitAntimeridian(greatCircle(a, b, n)).map((seg) => seg.map(([la, lo]) => equalEarth(la, lo)));
}

/* ---------------------------------------------------- day and night -- */

/** The sun's declination (radians) and the longitude under it (degrees), for a moment. */
export function sunState(ms) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const day = Math.floor((Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(y, 0, 1)) / 864e5) + 1;
  const frac = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  const g = (2 * Math.PI / 365) * (day - 1 + (frac - 12) / 24);
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  return { decl, lon: (720 - frac * 60 - eqt) / 4 };
}

/** True when the sun is below the horizon at (lat, lon). */
export function isNight(lat, lon, sun) {
  const la = lat * RAD; const lo = lon * RAD; const ld = sun.decl; const ls = sun.lon * RAD;
  return Math.cos(la) * Math.cos(lo) * Math.cos(ld) * Math.cos(ls) + Math.cos(la) * Math.sin(lo) * Math.cos(ld) * Math.sin(ls) + Math.sin(la) * Math.sin(ld) < 0;
}

/**
 * The day and night line in world units. `line` is the terminator from west to
 * east; `night` closes it along the map edge on the night side, ready to fill.
 * `dx` shifts the longitudes a world (360 degrees), for the copies at each edge.
 */
export function terminator(sun, dx = 0) {
  const t = Math.tan(sun.decl) || 1e-9;
  const line = [];
  for (let L = -180; L <= 180; L += 2) {
    const lat = Math.atan(-Math.cos((L - sun.lon) * RAD) / t) / RAD;
    line.push(equalEarth(lat, L + dx));
  }
  const southNight = isNight(-90, 0, sun);
  const edge = southNight ? -90 : 90;
  const night = [...line, equalEarth(edge, 180 + dx), equalEarth(edge, -180 + dx)];
  return { line, night };
}

/* -------------------------------------------------------- land -- */

/** A ring of tenth-degree pairs, unwrapped so it never jumps across the antimeridian. */
function unwrap(flat) {
  const out = [];
  let prev = null; let off = 0;
  for (let i = 0; i < flat.length; i += 2) {
    let lon = flat[i] / 10; const lat = flat[i + 1] / 10;
    if (prev !== null) {
      if (lon + off - prev > 180) off -= 360;
      else if (lon + off - prev < -180) off += 360;
    }
    lon += off;
    prev = lon;
    out.push([lat, lon]);
  }
  return out;
}

/**
 * Land and borders as world-unit rings. Each ring is drawn three times (shifted a
 * world west, in place, and a world east) so the map reads across the edges.
 */
let RINGS = null;
export function geoRings() {
  if (RINGS) return RINGS;
  const make = (set) => set.flatMap((ring) => {
    const pts = unwrap(ring[0]);
    return [-360, 0, 360].map((dx) => pts.map(([la, lo]) => equalEarth(la, lo + dx)));
  });
  RINGS = { land: make(GEO.land), borders: make(GEO.borders) };
  return RINGS;
}

/* -------------------------------------------------------- view -- */

/** A view: scale k (screen px per world unit) and the world point at the center (cx, cy). */
export const worldToScreen = (v, p) => ({ x: v.w / 2 + (p.x - v.cx) * v.k, y: v.h / 2 - (p.y - v.cy) * v.k });
export const screenToWorld = (v, s) => ({ x: v.cx + (s.x - v.w / 2) / v.k, y: v.cy - (s.y - v.h / 2) / v.k });

/** The whole world, centered, as wide as the box allows. */
export function worldView(w, h, pad = 12) {
  const k = Math.min((w - pad * 2) / (WORLD.hx * 2), (h - pad * 2) / (WORLD.hy * 2));
  return { w, h, k, cx: 0, cy: 0 };
}

/** A view that holds every point (world units), with padding in px. */
export function fitView(points, w, h, pad = 40) {
  if (!points.length) return worldView(w, h);
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (const p of points) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const bw = Math.max(x1 - x0, 0.02); const bh = Math.max(y1 - y0, 0.02);
  const k = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
  return { w, h, k, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

/** Zoom by factor f around a screen point, keeping that point still under the cursor. */
export function zoomAt(v, s, f, { min, max }) {
  const k = Math.min(max, Math.max(min, v.k * f));
  const before = screenToWorld(v, s);
  const next = { ...v, k };
  const after = screenToWorld(next, s);
  return { ...next, cx: v.cx + (before.x - after.x), cy: v.cy + (before.y - after.y) };
}

/** Pan by screen pixels. */
export const panBy = (v, dx, dy) => ({ ...v, cx: v.cx - dx / v.k, cy: v.cy + dy / v.k });

/** Zoom limits for a view: from the whole world to a close-up. */
export const zoomLimits = (w, h) => {
  const base = worldView(w, h).k;
  return { min: base * 0.9, max: base * 12 };
};

/* -------------------------------------------------------- labels -- */

/**
 * Greedy label declutter. `boxes` are { x, y, w, h, prio }; the highest priority is
 * placed first, and a box is kept only if it overlaps nothing already kept.
 * Returns the indexes kept, in the order they were placed.
 */
export function declutter(boxes, gap = 3) {
  const order = boxes.map((b, i) => [i, b]).sort((a, c) => (c[1].prio ?? 0) - (a[1].prio ?? 0) || a[0] - c[0]);
  const kept = [];
  const placed = [];
  for (const [i, b] of order) {
    const hit = placed.some((q) => b.x < q.x + q.w + gap && q.x < b.x + b.w + gap && b.y < q.y + q.h + gap && q.y < b.y + b.h + gap);
    if (hit) continue;
    placed.push(b);
    kept.push(i);
  }
  return kept;
}

/** Distance in px from a screen point to the nearest of `items` ({ x, y } in screen px), or Infinity. */
export function nearest(items, s) {
  let best = Infinity; let pick = null;
  for (const it of items) {
    const d = Math.hypot(it.x - s.x, it.y - s.y);
    if (d < best) { best = d; pick = it; }
  }
  return { d: best, item: pick };
}
