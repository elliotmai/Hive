/**
 * The Hive map (HiveMap.jsx): which island goes in which region, how big it
 * is, and the one live line under its name. Plain functions, so they're
 * tested without a browser (mapModel.test.js).
 */

/** The three regions of Hive's own apps, in reading order. Everything else on the home screen goes in "Apps". */
export const REGIONS = [
  { key: 'household', name: 'Household', apps: ['board', 'calendar', 'hivetasks', 'notes'] },
  { key: 'personal', name: 'Personal', apps: ['folks', 'finances', 'jobs', 'land', 'flights', 'auctions'] },
  { key: 'claude', name: 'Claude', apps: ['brain', 'workshop', 'insights', 'settings'] },
];
const IN_REGION = new Set(REGIONS.flatMap((r) => r.apps));

/** Shorter names where the catalog's full name won't fit under an island (a name the person gave an app wins). */
const SHORT = { board: 'Board', jobs: 'Jobs', flights: 'Flights', auctions: 'Auctions', cattlegraph: 'Cattle', property: 'Property', stimultrack: 'Stimul', alcohol: 'Drinks', aerologger: 'AeroLogger', galaxyfarm: 'GalaxyFarm', journal: 'Journal', pool: 'Sensors', canvas: 'Canvas' };
export const islandName = (id, look, custom = {}) => (custom[id]?.name ? look.name : SHORT[id] || look.name);

/**
 * The regions to draw: Hive's own apps that are on this person's home screen
 * (`placed`, a Set; Settings always), then an "Apps" region with every other
 * placed app that `known` says exists, in catalog order.
 */
export function mapRegions(placed, known, order) {
  const has = (id) => known(id) && (id === 'settings' || placed.has(id));
  const out = REGIONS.map((r) => ({ key: r.key, name: r.name, apps: r.apps.filter(has) })).filter((r) => r.apps.length);
  const rest = order.filter((id) => !IN_REGION.has(id) && has(id));
  if (rest.length) out.push({ key: 'apps', name: 'Apps', apps: rest });
  return out;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The short live line under an island's name ("3 left", "Tacos"), from the
 * home screen's signals (widgets.jsx signals()) and badges. null when there's
 * nothing worth saying: a quiet island is better than a made-up number.
 */
export function islandLine(id, sig = {}, badges = {}) {
  const b = badges[id] || 0;
  switch (id) {
    case 'board': return sig.dinner || (sig.choresLeft ? `${plural(sig.choresLeft, 'chore')} left` : null);
    case 'calendar': return sig.nextEvent ? (sig.nextEvent.mins <= 0 ? 'Now' : sig.nextEvent.at) : null;
    case 'hivetasks': return sig.overdue ? `${sig.overdue} overdue` : sig.due ? `${sig.due} due` : null;
    case 'brain': return b ? `${b} need you` : null;
    case 'folks': return sig.folksSoon || null;
    case 'kitchenhub': return b ? `${b} to buy` : null;
    case 'galaxyfarm': return b ? `${plural(b, 'chore')}` : null;
    case 'learnleaf': return b ? `${b} due` : null;
    default: return b ? String(b) : null;
  }
}

/** Islands with something to say are drawn bigger (a size step: 0 small, 1 normal, 2 big). */
export function islandSize(id, line, badge) {
  if (id === 'settings') return 0;
  if (badge > 0 || (line && ['board', 'calendar', 'hivetasks', 'brain'].includes(id))) return 2;
  return 1;
}

/**
 * A small fixed nudge per island (px), so the islands sit like an archipelago
 * instead of a grid. Derived from the id, so an island never jumps between visits.
 */
export function nudge(id) {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const x = ((h >>> 0) % 13) - 6;
  const y = (((h >>> 8) >>> 0) % 17) - 8;
  const shape = (h >>> 16) % 4;
  return { x, y, shape };
}

/** Pinch: the scale for a spread of `d` px that started at `d0`, from a base scale, kept within [min, max]. */
export function pinchScale(base, d0, d, min = 1, max = 3) {
  if (!d0) return base;
  return Math.min(max, Math.max(min, base * (d / d0)));
}

/** Past this scale, letting go of a pinch flies into the island under the fingers. */
export const OPEN_AT = 1.9;
