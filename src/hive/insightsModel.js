import { CATALOG } from '../config/catalog.js';

/*
 * Pure helpers for Insights' click map (src/hive/Insights.jsx), kept apart so
 * they can be tested without a browser.
 */

/**
 * The address that shows `screen` of `app`, for the click map's backdrop, or
 * null when there is nothing honest to show. Hive itself and its built-in
 * apps open in Hive (#notes; Hive's "app/kitchenhub" screen opens that app); other apps at their own address, on the
 * recorded path when it is a plain one (a route shape like /trips/:id isn't).
 */
export function ghostSrc(app, screen) {
  if (!app) return null;
  // `ghost` marks Hive shown inside Insights, so that copy never draws a backdrop of its own.
  if (app === 'hive') {
    const open = typeof screen === 'string' && /^app\/[a-z0-9-]{1,32}$/.test(screen) ? screen.slice(4) : null;
    return open && CATALOG[open] ? `/?ghost=1#${open}` : '/?ghost=1';
  }
  const a = CATALOG[app];
  if (!a) return null;
  if (a.native) return `/?ghost=1#${app}`;
  if (!a.url) return null;
  try {
    const base = new URL(a.url);
    if (typeof screen === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(screen) && !screen.includes('//')) return new URL(screen, base.origin).href;
    return base.href;
  } catch {
    return null;
  }
}

/** Whether this page is Hive drawn as a click map's backdrop (it then shows no backdrop itself). */
export const isGhost = (search) => new URLSearchParams(search || '').has('ghost');

/* Heat ramp: Insights blue where a few taps land, through warm red to deep red where most do. No gold. */
const RAMP = [
  [0, [42, 88, 144, 0]],
  [0.15, [42, 88, 144, 140]],
  [0.45, [74, 64, 190, 190]],
  [0.75, [224, 87, 42, 200]],
  [1, [179, 38, 30, 225]],
];

/** RGBA for a heat value 0..1. */
export function heatColor(v) {
  const t = Math.min(1, Math.max(0, v));
  for (let i = 1; i < RAMP.length; i++) {
    const [t1, c1] = RAMP[i];
    if (t <= t1) {
      const [t0, c0] = RAMP[i - 1];
      const f = (t - t0) / (t1 - t0 || 1);
      return c0.map((x, j) => Math.round(x + (c1[j] - x) * f));
    }
  }
  return RAMP[RAMP.length - 1][1];
}

/** A stable key for one of Claude's reads, for Ignore and for a ticket's state. */
export const ignoreKey = (r) => [r.app || '', r.kind || '', r.screen || '', r.target || '', r.title || ''].join('|').toLowerCase();

/**
 * Which of Ticket Booth's apps a read is about: an app built into Hive, or
 * Hive itself, files under Hive; others by name. `list` is Ticket Booth's
 * { id, name } list. Falls back to Hive, then the first.
 */
export function ticketApp(app, list) {
  if (!Array.isArray(list) || !list.length) return null;
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const a = CATALOG[app];
  const wanted = !app || app === 'hive' || a?.native ? ['hive', 'fridgeboard'] : [norm(a?.name), norm(app)];
  return list.find((x) => wanted.includes(norm(x.name)))
    || list.find((x) => wanted.some((w) => w && norm(x.name).includes(w)))
    || list.find((x) => ['hive', 'fridgeboard'].includes(norm(x.name)))
    || list[0];
}

/** The ticket for a read: a title and plain details. Counts and names only, never anything anyone typed. */
export function ticketFor(r, { days }) {
  const where = [r.app && (CATALOG[r.app]?.name || r.app), r.screen, r.target && `“${r.target}”`].filter(Boolean).join(', ');
  return {
    type: 'bug',
    title: r.title,
    details: [
      r.read,
      r.fix ? `Try: ${r.fix}` : '',
      where ? `Where: ${where}` : '',
      `From Hive Insights (Claude's read of the last ${days} days of usage counts).`,
    ].filter(Boolean).join('\n\n'),
  };
}

/* ---------------------------------------------------------- the loupe -- */

/** The heat to draw: the whole period, or one day of it (`sel` indexes `ruler`). */
export function heatFor(data, ruler, sel) {
  if (sel == null) return data?.heat || [];
  const day = ruler?.[sel]?.day;
  return (data?.byDay || []).find((d) => d.day === day)?.bins || [];
}

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** One entry per day of the period, oldest first, zero where nothing was tapped: { day, date, taps, dead, rage }. */
export function rulerOf(byDay, days, today = new Date()) {
  const by = new Map((byDay || []).map((d) => [d.day, d]));
  const n = Math.min(90, Math.max(1, days || 30));
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const day = ymd(date);
    const d = by.get(day);
    out.push({ day, date, taps: d?.taps || 0, dead: d?.dead || 0, rage: d?.rage || 0 });
  }
  return out;
}

/** Every spot worth reading, busiest first, for the loupe's previous and next buttons. */
export function spotsOf(targets, spots) {
  return [
    ...(targets || []).map((t) => ({ k: 'tap', name: t.target, x: t.x, y: t.y, n: t.n })),
    ...(spots || []).map((s) => ({ k: s.kind, name: s.target || '', x: s.x, y: s.y, n: s.n, people: s.people, spot: s })),
  ].filter((s) => Number.isFinite(s.x) && Number.isFinite(s.y)).sort((a, b) => b.n - a.n);
}

/**
 * What is under the loupe at `pt` (percent of the screen): a dead or rapid spot
 * within `reach`, else the nearest tapped target within `reach` x 1.6, else null.
 */
export function underLoupe(pt, list, reach = 7) {
  let best = null;
  for (const s of list || []) {
    const r = s.k === 'tap' ? reach * 1.6 : reach;
    const d = Math.hypot(pt.x - s.x, pt.y - s.y);
    if (d <= r && (!best || (s.k !== 'tap' && best.s.k === 'tap') || (s.k === best.s.k && d < best.d))) best = { s, d };
  }
  return best?.s || null;
}
