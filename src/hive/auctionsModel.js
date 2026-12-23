/*
 * Auction Watch's pure rules (src/hive/Auctions.jsx draws them; netlify/lib/hiveAuctionsFind.mjs
 * uses the same filters before it pings a phone). Nothing here bids or buys anything.
 */

/** The sites Hive knows. `ready` ones are read by the background look; the rest wait for their reader. */
export const SITES = {
  nellis: { name: 'Nellis', color: '#0e7c7b', ready: true, price: 'retail' },
  bigiron: { name: 'Big Iron', color: '#c7316b', ready: true, price: 'bid' },
  ritchie: { name: 'Ritchie Bros', color: '#3a3fb0', ready: false, blocked: true, price: 'bid' },
};
export const SITE_IDS = Object.keys(SITES);
export const CONDITIONS = ['New', 'Open box', 'Used', 'For parts'];
export const WITHIN = [[0, 'Any time'], [3, '3 hours'], [24, '24 hours'], [72, '3 days']];
/** How far ahead the belt looks, in hours. Past it, a lot waits at the far end. */
export const MAX_HOURS = 72;

const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const num = (v) => { const n = Number(String(v ?? '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };

/** Clean one site's filters from anything the page or a chat sent. Unknown keys are dropped. */
export function cleanSiteFilters(f) {
  const o = f && typeof f === 'object' ? f : {};
  const cond = (Array.isArray(o.cond) ? o.cond : []).filter((c) => CONDITIONS.includes(c));
  const out = {};
  if (cond.length) out.cond = [...new Set(cond)];
  const within = WITHIN.map((w) => w[0]).includes(Number(o.within)) ? Number(o.within) : 0;
  if (within) out.within = within;
  if (clip(o.loc, 60)) out.loc = clip(o.loc, 60);
  // Locations the site lists, picked one by one: a lot must be in one of them.
  const places = [...new Set((Array.isArray(o.places) ? o.places : []).map((p) => clip(p, 60)).filter(Boolean))].slice(0, 80);
  if (places.length) out.places = places;
  if (num(o.price)) out.price = Math.min(num(o.price), 1e9);
  if (num(o.hours)) out.hours = Math.min(num(o.hours), 1e6);
  return out;
}
/** Filters for every site: { nellis: {...}, bigiron: {...} }, empty ones left out. */
export function cleanFilters(all) {
  const out = {};
  for (const id of SITE_IDS) {
    const f = cleanSiteFilters(all?.[id]);
    if (Object.keys(f).length) out[id] = f;
  }
  return out;
}

/** Hours of use from a spec like "1,240 hours", or 0 when the lot has no meter. */
export function hoursOf(specs) {
  for (const s of specs || []) {
    const m = /^([\d,]+)\s*(?:hours|hrs)\b/i.exec(String(s));
    if (m) return parseInt(m[1].replace(/,/g, ''), 10);
  }
  return 0;
}

/** Hours until `lot` closes at `now` (ms). Null when the site gave no close time. */
export const hoursLeft = (lot, now = Date.now()) => (lot.closes_at ? (new Date(lot.closes_at).getTime() - now) / 3600000 : null);

/** Does the lot pass its own site's filters? `at` is when to measure "closes within" from. */
export function passes(lot, filtersBySite, now = Date.now()) {
  const f = filtersBySite?.[lot.site];
  if (!f) return true;
  if (f.cond?.length && !f.cond.includes(lot.cond)) return false;
  if (f.within) { const h = hoursLeft(lot, now); if (h === null || h > f.within) return false; }
  if (f.places?.length && !f.places.includes(lot.place)) return false;
  if (f.loc && !String(lot.place || '').toLowerCase().includes(f.loc.toLowerCase())) return false;
  if (f.price && lot.price !== null && lot.price !== undefined && Number(lot.price) > f.price) return false;
  if (f.hours) { const hrs = hoursOf(lot.specs); if (hrs && hrs > f.hours) return false; }
  return true;
}

export const money = (n) => (n === null || n === undefined ? '' : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`);

/** 42m, 5h 20m, 2d 4h. "Closed" at or past zero. */
export function left(h) {
  if (h === null || h === undefined) return 'Time not shown';
  if (h <= 0) return 'Closed';
  const m = Math.round(h * 60);
  if (m < 60) return `${m}m`;
  const hh = Math.floor(m / 60);
  if (hh < 24) return `${hh}h ${String(m % 60).padStart(2, '0')}m`;
  const d = Math.floor(hh / 24);
  return `${d}d ${hh - d * 24}h`;
}
/** 1:47:57 for the big clock. */
export function clock(h) {
  const s = Math.max(0, Math.round(h * 3600));
  const p = (n) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** Place on the belt, 0 (at the gavel) to 1 (far end): a log scale, so the next hours get the room. */
export const beltPos = (h) => Math.max(0, Math.min(1, Math.log(1 + Math.max(h, 0)) / Math.log(1 + MAX_HOURS)));

/**
 * Pack boxes into rows so none overlap: lots sorted by closing, each into the first row whose last
 * box has ended. Returns { rows, byId: { id: { x, row } } } with x in pixels from the belt's left.
 */
export function packBelt(lots, width, { box = 168, gap = 6, pad = 8, now = Date.now() } = {}) {
  const ends = [];
  const byId = {};
  const sorted = [...lots].sort((a, b) => (hoursLeft(a, now) ?? 1e9) - (hoursLeft(b, now) ?? 1e9));
  for (const l of sorted) {
    const h = hoursLeft(l, now);
    const x = pad + beltPos(h === null ? MAX_HOURS : h) * Math.max(0, width - box - pad * 2);
    let row = 0;
    while (ends[row] !== undefined && x < ends[row] + gap) row += 1;
    ends[row] = x + box;
    byId[l.id] = { x, row };
  }
  return { rows: Math.max(1, ends.length), byId };
}
