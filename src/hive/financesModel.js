/**
 * Finances' arithmetic (src/hive/Finances.jsx), kept apart from React so it
 * can be tested (financesModel.test.js): what a charge costs a month, the
 * next 30 days, and how the person's marks sort a scan's findings.
 */
export const CADENCE = {
  weekly: 'weekly', monthly: 'monthly', quarterly: 'every 3 months', twice_yearly: 'every 6 months', yearly: 'yearly', irregular: 'now and then',
};
const PER_MONTH = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, twice_yearly: 1 / 6, yearly: 1 / 12, irregular: 0 };
const STEP_DAYS = { weekly: 7 };
const STEP_MONTHS = { monthly: 1, quarterly: 3, twice_yearly: 6, yearly: 12 };

/** What a charge costs a month: 0 when its amount or cadence isn't known. */
export const monthly = (r) => (r?.amount == null ? 0 : r.amount * (PER_MONTH[r.cadence] ?? 0));

/** Biggest monthly cost first; unknown amounts last, by name. */
export const byMonthly = (a, b) => monthly(b) - monthly(a) || a.merchant.localeCompare(b.merchant);

/** $15.49, or $1,204 for bigger sums. */
export function money(n, currency = 'USD') {
  const v = Number(n) || 0;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: v >= 100 ? 0 : 2, maximumFractionDigits: v >= 100 ? 0 : 2 }).format(v);
  } catch {
    return `${v.toFixed(2)} ${currency}`;
  }
}

/**
 * A scan's findings, sorted by the person's marks:
 *   active      charging now (including one marked canceled that charged again since: stillCharging)
 *   stopped     canceled, ended, or marked canceled / not recurring
 *   ideas       ways to save, most money first; hiddenIdeas the ones they hid
 */
export function groupFindings(result, marks = []) {
  const byKey = new Map((marks || []).map((m) => [m.key, m]));
  const active = [], stopped = [];
  for (const r of result?.recurring || []) {
    const m = byKey.get(r.key);
    const markedOn = m ? String(m.marked_at || '').slice(0, 10) : '';
    if (m?.mark === 'canceled' && r.last_charged && r.last_charged > markedOn) active.push({ ...r, stillCharging: true });
    else if (m && (m.mark === 'canceled' || m.mark === 'not_recurring')) stopped.push({ ...r, markedAs: m.mark });
    else if (r.status === 'canceled' || r.status === 'ended') stopped.push(r);
    else active.push(r);
  }
  const ideas = [], hiddenIdeas = [];
  for (const i of result?.ideas || []) (byKey.get(i.key)?.mark === 'hidden' ? hiddenIdeas : ideas).push(i);
  ideas.sort((a, b) => (b.monthly_savings ?? -1) - (a.monthly_savings ?? -1));
  return { active, stopped, ideas, hiddenIdeas };
}

/** Adds the savings that have an estimate. */
export const sumIdeas = (ideas) => ideas.reduce((n, i) => n + (i.monthly_savings || 0), 0);

const dayOnly = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const parse = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function step(d, cadence) {
  if (STEP_DAYS[cadence]) return new Date(d.getFullYear(), d.getMonth(), d.getDate() + STEP_DAYS[cadence]);
  if (STEP_MONTHS[cadence]) return new Date(d.getFullYear(), d.getMonth() + STEP_MONTHS[cadence], d.getDate());
  return null;
}

/**
 * The next 30 days: each charge that lands in them (from its next charge, or
 * worked forward from its last one by its cadence), with its day from today,
 * plus a label for the start of each week. { charges, weeks, total }.
 */
export function runway(active, now = new Date(), days = 30) {
  const today = dayOnly(now);
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
  const charges = [];
  for (const r of active) {
    const from = r.next_charge || r.last_charged;
    if (!from) continue;
    let d = parse(from);
    let guard = 0;
    while (d < today && guard++ < 600) { const n = step(d, r.cadence); if (!n) break; d = n; }
    while (d >= today && d < end && guard++ < 700) {
      charges.push({ key: r.key, merchant: r.merchant, amount: r.amount, currency: r.currency, date: iso(d), day: Math.round((d - today) / 86400000), trial: r.status === 'trial' });
      const n = step(d, r.cadence);
      if (!n) break;
      d = n;
    }
  }
  charges.sort((a, b) => a.day - b.day);
  const weeks = [0, 7, 14, 21, 28].map((day) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + day);
    return { day, label: day === 0 ? 'Today' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) };
  });
  return { charges, weeks, total: charges.reduce((n, c) => n + (c.amount || 0), 0) };
}

/**
 * Packs circles into a tight pile for the bubbles view: biggest in the
 * middle, each next one set against the pile as close to the middle as it
 * can go without touching another. `aspect` is the field's width / height,
 * so a wide field gets a wide pile. Returns circles in the same units as
 * the radii given, with the pile's bounding box ({ circles, minX, minY,
 * width, height }); the view scales that box to fit.
 */
export function packBubbles(items, aspect = 1, gap = 0.04) {
  const sorted = [...items].sort((a, b) => b.r - a.r);
  const placed = [];
  const g = (sorted[0]?.r || 1) * gap;
  const ax = Math.sqrt(Math.max(aspect, 0.2)); // stretch the "middle" so wide fields fill sideways
  const cost = (x, y) => (x / ax) ** 2 + (y * ax) ** 2;
  const fits = (x, y, r) => placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + g - 1e-9);
  for (const it of sorted) {
    const r = it.r;
    if (!placed.length) { placed.push({ ...it, x: 0, y: 0 }); continue; }
    let best = null;
    const consider = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const c = cost(x, y);
      if (best && c >= best.c) return;
      if (fits(x, y, r)) best = { x, y, c };
    };
    // Touching two placed circles at once.
    for (let i = 0; i < placed.length; i++) {
      const a = placed[i];
      for (let j = i + 1; j < placed.length; j++) {
        const b = placed[j];
        const ra = a.r + r + g, rb = b.r + r + g;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d > ra + rb || d < Math.abs(ra - rb) || d === 0) continue;
        const l = (ra * ra - rb * rb + d * d) / (2 * d);
        const h = Math.sqrt(Math.max(ra * ra - l * l, 0));
        const mx = a.x + (dx * l) / d, my = a.y + (dy * l) / d;
        consider(mx + (h * dy) / d, my - (h * dx) / d);
        consider(mx - (h * dy) / d, my + (h * dx) / d);
      }
      // Touching just this one, all the way round (for the second circle, and gaps).
      for (let k = 0; k < 24; k++) {
        const t = (k / 24) * Math.PI * 2;
        consider(a.x + (a.r + r + g) * Math.cos(t), a.y + (a.r + r + g) * Math.sin(t));
      }
    }
    placed.push({ ...it, x: best.x, y: best.y });
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of placed) {
    minX = Math.min(minX, p.x - p.r); maxX = Math.max(maxX, p.x + p.r);
    minY = Math.min(minY, p.y - p.r); maxY = Math.max(maxY, p.y + p.r);
  }
  if (!placed.length) return { circles: [], minX: 0, minY: 0, width: 0, height: 0 };
  return { circles: placed, minX, minY, width: maxX - minX, height: maxY - minY };
}

/**
 * The bubbles for the active charges: radius from what each costs a month
 * (area is cost), with a floor so the smallest is still easy to tap, and the
 * ones past `max` folded into one "more" bubble that opens the list.
 */
export function bubbleItems(active, max = 16, floor = 0.34) {
  const sorted = [...active].sort(byMonthly);
  const shown = sorted.length > max ? sorted.slice(0, max - 1) : sorted;
  const rest = sorted.slice(shown.length);
  const top = Math.sqrt(Math.max(...shown.map(monthly), 0)) || 1;
  const items = shown.map((r, i) => ({ key: r.key, r: Math.max(Math.sqrt(monthly(r)) / top, floor), rank: i, charge: r }));
  if (rest.length) items.push({ key: 'more', r: floor * 1.15, rank: items.length, more: rest.length, perMonth: rest.reduce((n, r) => n + monthly(r), 0) });
  return items;
}
