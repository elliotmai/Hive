/*
 * Land (src/hive/Land.jsx): the rules that say how well a property fits what
 * you want. Pure functions, so they are tested (landModel.test.js) and the
 * server can reuse the same checks (netlify/lib/hiveLand.mjs).
 *
 * What someone wants is DATA: a list of criteria like
 *   { field: 'acres', op: 'min', value: 40, weight: 'must' }
 * Nothing about acres, barns or cattle is special in the code. The presets are
 * only starting lists a person edits.
 */

/** Every fact a criterion can look at. `kind` says how it is shown and compared. */
export const FIELDS = {
  acres:       { label: 'Land', unit: 'acres', kind: 'number', ops: ['min', 'max'] },
  field_acres: { label: 'Open field', unit: 'acres', kind: 'number', ops: ['min', 'max'], hint: 'Cleared, tillable or hay ground' },
  price:       { label: 'Price', unit: '$', kind: 'money', ops: ['max', 'min'] },
  per_acre:    { label: 'Price per acre', unit: '$/acre', kind: 'money', ops: ['max', 'min'], derived: true },
  beds:        { label: 'Bedrooms', unit: 'beds', kind: 'number', ops: ['min', 'max'] },
  baths:       { label: 'Bathrooms', unit: 'baths', kind: 'number', ops: ['min', 'max'] },
  sqft:        { label: 'House size', unit: 'sq ft', kind: 'number', ops: ['min', 'max'] },
  year_built:  { label: 'Year built', unit: '', kind: 'year', ops: ['min', 'max'] },
  barns:       { label: 'Barns', unit: 'barns', kind: 'number', ops: ['min', 'max'] },
  condition:   { label: 'House condition', unit: '', kind: 'condition', ops: ['min', 'max'] },
  neighbors:   { label: 'Homes within a mile', unit: 'homes', kind: 'number', ops: ['max', 'min'] },
  has_water:   { label: 'Water for stock (pond, creek, well)', kind: 'bool', ops: ['yes', 'no'] },
  fenced:      { label: 'Fenced', kind: 'bool', ops: ['yes', 'no'] },
  hoa:         { label: 'HOA', kind: 'bool', ops: ['no', 'yes'] },
  flood:       { label: 'In a flood zone', kind: 'bool', ops: ['no', 'yes'] },
  restricted:  { label: 'Deed or zoning limits on farming', kind: 'bool', ops: ['no', 'yes'] },
  location:    { label: 'Location', kind: 'places', ops: ['in'], hint: 'One or more states, counties or towns' },
};

export const CONDITIONS = [
  [1, 'Falling apart'], [2, 'Needs a lot'], [3, 'Fixer upper'], [4, 'Sound'], [5, 'Move-in ready'],
];
export const WEIGHTS = [['must', 'Must have'], ['important', 'Important'], ['nice', 'Nice to have']];
export const STATUSES = [['new', 'New'], ['saved', 'Saved'], ['toured', 'Toured'], ['offer', 'Offer'], ['passed', 'Passed']];
export const OPS = { min: 'at least', max: 'at most', yes: 'yes', no: 'no' };

export const driveField = (anchorId) => `drive:${anchorId}`;
export const isDriveField = (f) => typeof f === 'string' && f.startsWith('drive:');
export const anchorOf = (f) => f.slice(6);

/**
 * Starting points a person can pick and then change. Plain data, never read by
 * any rule: the first one is only what Eli described (2026-12-16).
 */
export const PRESETS = [
  {
    id: 'cattle-hay',
    name: 'Cattle, horses and hay',
    blurb: '40+ acres, a barn, room for a hay field, away from neighborhoods. A fixer is fine.',
    criteria: [
      { field: 'acres', op: 'min', value: 40, weight: 'must' },
      { field: 'barns', op: 'min', value: 1, weight: 'must' },
      { field: 'condition', op: 'min', value: 3, weight: 'must' },
      { field: 'field_acres', op: 'min', value: 15, weight: 'important' },
      { field: 'neighbors', op: 'max', value: 8, weight: 'important' },
      { field: 'hoa', op: 'no', weight: 'must' },
      { field: 'restricted', op: 'no', weight: 'important' },
      { field: 'has_water', op: 'yes', weight: 'nice' },
      { field: 'fenced', op: 'yes', weight: 'nice' },
      { field: 'flood', op: 'no', weight: 'nice' },
    ],
  },
  {
    id: 'hobby',
    name: 'Hobby acreage',
    blurb: '5 to 20 acres, a sound house, some elbow room.',
    criteria: [
      { field: 'acres', op: 'min', value: 5, weight: 'must' },
      { field: 'condition', op: 'min', value: 4, weight: 'important' },
      { field: 'neighbors', op: 'max', value: 25, weight: 'nice' },
      { field: 'hoa', op: 'no', weight: 'must' },
    ],
  },
  {
    id: 'blank',
    name: 'Start from nothing',
    blurb: 'Add only the rules you care about.',
    criteria: [],
  },
];

const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', DC: 'District of Columbia',
};
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const ABBR_OF_NAME = Object.fromEntries(Object.entries(STATE_NAMES).map(([a, n]) => [norm(n), a]));

const isState = (part) => { const n = norm(part); return (/^[a-z]{2}$/.test(n) && !!STATE_NAMES[n.toUpperCase()]) || !!ABBR_OF_NAME[n]; };

/** One typed place as the places it means: "TX, OK" or "Texas or Oklahoma" is two states; "Dothan, AL" stays one. */
export function splitPlaces(entry) {
  const out = [];
  for (const piece of String(entry ?? '').split(/;|\/|\s+(?:or|and)\s+|&|\n/i)) {
    const parts = piece.split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1 && parts.every(isState)) out.push(...parts);
    else if (parts.length) out.push(parts.join(', '));
  }
  return out;
}
const flatPlaces = (list) => (Array.isArray(list) ? list : []).flatMap(splitPlaces);

/** The two-letter state of a listing: from its state field, else read from the end of its address. */
export function stateOf(l) {
  const s = String(l?.state ?? '').trim();
  if (/^[A-Za-z]{2}$/.test(s) && STATE_NAMES[s.toUpperCase()]) return s.toUpperCase();
  if (ABBR_OF_NAME[norm(s)]) return ABBR_OF_NAME[norm(s)];
  const a = String(l?.address ?? '');
  const tail = a.match(/(?:^|[\s,])([A-Z]{2})(?:[\s,]+\d{5}(?:-\d{4})?)?\s*$/);
  if (tail && STATE_NAMES[tail[1]]) return tail[1];
  const n = ` ${norm(a)} `;
  for (const [name, abbr] of Object.entries(ABBR_OF_NAME)) if (n.includes(` ${name} `)) return abbr;
  return null;
}

/** One typed place against one listing: true, false, or null when the listing doesn't say enough. */
function placeMatch(l, entry) {
  const parts = String(entry).split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const st = stateOf(l);
  const county = norm(l.county).replace(/ (county|parish)$/, '');
  const text = ` ${norm([l.address, l.county, l.title].filter(Boolean).join(' '))} `;
  let unsure = false;
  for (const part of parts) {
    const n = norm(part);
    const abbr = /^[a-z]{2}$/.test(n) && STATE_NAMES[n.toUpperCase()] ? n.toUpperCase() : ABBR_OF_NAME[n];
    let r;
    if (abbr) r = st ? st === abbr : null;
    else if (/ (county|parish)$/.test(n)) {
      const name = n.replace(/ (county|parish)$/, '');
      r = county ? county === name : (text.includes(` ${name} county `) || text.includes(` ${name} parish `)) ? true : null;
    } else r = text.trim() ? text.includes(` ${n} `) : null;
    if (r === false) return false;
    if (r === null) unsure = true;
  }
  return unsure ? null : true;
}

/** Does a listing fall in any of the places? 'met', 'miss' or 'unknown'. */
export function checkPlaces(l, places) {
  const rs = flatPlaces(places).map((p) => placeMatch(l, p));
  const where = [l.address, l.county, stateOf(l)].filter(Boolean).join(' · ') || null;
  if (rs.includes(true)) return { state: 'met', actual: where };
  if (!where && !String(l.title || '').trim()) return { state: 'unknown', actual: null };
  if (rs.includes(null) || !rs.length) return { state: 'unknown', actual: where };
  return { state: 'miss', actual: where };
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** A listing's value for a field, or null when nobody knows. */
export function valueOf(listing, field) {
  if (isDriveField(field)) {
    const d = listing.drive?.[anchorOf(field)];
    return d && num(d.minutes) !== null ? Number(d.minutes) : null;
  }
  if (field === 'per_acre') {
    const p = num(listing.price), a = num(listing.acres);
    return p !== null && a ? Math.round(p / a) : null;
  }
  const v = listing[field];
  if (FIELDS[field]?.kind === 'bool') return v === true || v === false ? v : null;
  return num(v);
}

/** One criterion against one listing: 'met', 'miss', or 'unknown' (nobody has said). */
export function check(listing, c) {
  if (c.field === 'location') return checkPlaces(listing, c.value);
  const v = valueOf(listing, c.field);
  if (v === null) return { state: 'unknown', actual: null };
  if (typeof v === 'boolean') return { state: (c.op === 'yes') === v ? 'met' : 'miss', actual: v };
  const goal = num(c.value);
  if (goal === null) return { state: 'unknown', actual: v };
  return { state: (c.op === 'min' ? v >= goal : v <= goal) ? 'met' : 'miss', actual: v };
}

const POINTS = { must: 0, important: 3, nice: 1 };

/**
 * How well a property fits: `fit` is false only when a MUST criterion is
 * missed (it never hides: you see why). Unknown facts are not a miss; they are
 * listed as questions to ask, and count for half in `score` (0 to 100), the
 * share of the important and nice points that are met.
 */
export function evaluate(listing, criteria) {
  const rows = (criteria || []).map((c) => ({ ...c, ...check(listing, c) }));
  const misses = rows.filter((r) => r.state === 'miss');
  const mustMiss = misses.filter((r) => r.weight === 'must');
  const unknown = rows.filter((r) => r.state === 'unknown');
  let got = 0, out = 0;
  for (const r of rows) {
    const pts = POINTS[r.weight] ?? 1;
    if (!pts) continue;
    out += pts;
    // A fact nobody has given counts for half: it neither sinks a place nor lets it claim a perfect match.
    if (r.state === 'met') got += pts; else if (r.state === 'unknown') got += pts / 2;
  }
  const knownMust = rows.filter((r) => r.weight === 'must' && r.state !== 'unknown').length;
  const score = out ? Math.round((got / out) * 100) : mustMiss.length ? 0 : 100;
  return {
    rows, fit: mustMiss.length === 0, mustMiss, misses, unknown, score,
    // Fits every must we could check, and some musts are still unknown.
    maybe: mustMiss.length === 0 && unknown.some((r) => r.weight === 'must'),
    knownMust,
  };
}

/** Listings ordered best first: fits before misses, then score, then the closest to the anchors. */
export function rank(listings, criteria, { status = 'active' } = {}) {
  const live = listings.filter((l) => (status === 'active' ? l.status !== 'passed' : status === 'all' ? true : l.status === status));
  return live
    .map((l) => ({ listing: l, ...evaluate(l, criteria) }))
    .sort((a, b) => (b.fit - a.fit) || (b.score - a.score) || (a.mustMiss.length - b.mustMiss.length)
      || String(b.listing.created_at).localeCompare(String(a.listing.created_at)));
}

/** A criterion in words: "at least 40 acres". */
export function sayCriterion(c, anchors = []) {
  if (isDriveField(c.field)) {
    const a = anchors.find((x) => x.id === anchorOf(c.field));
    return `${num(c.value) ?? '?'} minutes or less from ${a ? a.label : 'a place that is gone'}`;
  }
  const f = FIELDS[c.field];
  if (!f) return c.field;
  if (f.kind === 'places') { const p = flatPlaces(c.value); return `In ${p.length > 1 ? `${p.slice(0, -1).join(', ')} or ${p[p.length - 1]}` : p[0] || '…'}`; }
  if (f.kind === 'bool') {
    const yes = c.op === 'yes';
    return { has_water: yes ? 'Has water for stock' : 'No water', fenced: yes ? 'Fenced' : 'Not fenced', hoa: yes ? 'Has an HOA' : 'No HOA', flood: yes ? 'In a flood zone' : 'Not in a flood zone', restricted: yes ? 'Has farming limits' : 'No limits on farming' }[c.field];
  }
  if (f.kind === 'condition') {
    const label = CONDITIONS.find(([n]) => n === Number(c.value))?.[1] || c.value;
    return `${f.label} ${c.op === 'min' ? 'at least' : 'at most'} “${label}”`;
  }
  if (f.kind === 'money') return `${f.label} ${c.op === 'max' ? 'up to' : 'at least'} ${money(c.value)}`;
  const n = num(c.value);
  const unit = f.unit && n === 1 && f.unit.endsWith('s') ? f.unit.slice(0, -1) : f.unit;
  return `${f.label} ${c.op === 'max' ? 'at most' : 'at least'} ${n ?? '?'}${unit ? ` ${unit}` : ''}`;
}

export function money(v) {
  const n = num(v);
  if (n === null) return '';
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n % 1e6 ? 2 : 0).replace(/\.?0+$/, '')}M`;
  if (n >= 1e4) return `$${Math.round(n / 1e3)}k`;
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

export function minutesLabel(m) {
  const n = num(m);
  if (n === null) return '';
  return n >= 90 ? `${Math.floor(n / 60)} h ${Math.round(n % 60)} min` : `${Math.round(n)} min`;
}

/** Miles between two points on the earth (straight line). */
export function miles(a, b) {
  const R = 3958.8, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Rough road time from a straight line: roads wind (x1.3) and country roads average about 45 mph. Always labeled "about". */
export function estimateDrive(a, b) {
  const straight = miles(a, b);
  const road = straight * 1.3;
  return { miles: Math.round(road * 10) / 10, minutes: Math.round((road / 45) * 60), how: 'estimate' };
}

/** What a listing needs asked of the seller: the unknown facts of your musts and importants. */
export function questions(evaluation, anchors = []) {
  return evaluation.unknown.filter((r) => r.weight !== 'nice').map((r) => (isDriveField(r.field) ? `How far is it from ${anchors.find((a) => a.id === anchorOf(r.field))?.label || 'that place'}?` : `${FIELDS[r.field]?.label || r.field}?`));
}

/** The facts to show on a card, shortest first. */
export function headline(l) {
  return [
    num(l.acres) !== null ? `${Number(l.acres)} acres` : '',
    num(l.price) !== null ? money(l.price) : '',
    num(l.beds) !== null ? `${Number(l.beds)} bd` : '',
    num(l.barns) ? `${Number(l.barns)} barn${Number(l.barns) === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
}

/** Tidy criteria from anywhere (the page, the server): only known fields, sane values, at most 40. */
export function cleanCriteria(list, anchorIds = null) {
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || typeof c !== 'object') continue;
    const weight = ['must', 'important', 'nice'].includes(c.weight) ? c.weight : 'important';
    if (isDriveField(c.field)) {
      const id = anchorOf(c.field);
      if (!/^[0-9a-f-]{36}$/i.test(id) || (anchorIds && !anchorIds.includes(id))) continue;
      const value = num(c.value);
      if (value === null || value < 1 || value > 1440) continue;
      out.push({ field: c.field, op: 'max', value, weight });
      continue;
    }
    const f = FIELDS[c.field];
    if (!f || f.derived && false) continue;
    if (f.kind === 'places') {
      const seen = new Set();
      const value = flatPlaces(c.value).map((v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)).filter((v) => v && !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase())).slice(0, 12);
      if (value.length) out.push({ field: c.field, op: 'in', value, weight });
      continue;
    }
    if (f.kind === 'bool') { if (['yes', 'no'].includes(c.op)) out.push({ field: c.field, op: c.op, weight }); continue; }
    const value = num(c.value);
    if (value === null || value < 0 || value > 1e9 || !['min', 'max'].includes(c.op)) continue;
    out.push({ field: c.field, op: c.op, value, weight });
  }
  return out.slice(0, 40);
}

/** Why a place was passed: the musts it misses, in words ("Location: In TX or OK; Price up to $800k"). */
export function missNote(evaluation) {
  const say = (r) => (isDriveField(r.field) ? 'Drive time' : sayCriterion(r));
  const list = evaluation.mustMiss.map(say);
  return list.length ? `it misses ${list.join('; ')}` : 'it misses a must';
}

/* ---------- the map ---------- */

const hasSpot = (p) => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)) && p.lat !== null && p.lng !== null;
export { hasSpot };

/**
 * Straight-line miles per minute of driving, learned from the road times Land
 * already has (listing → place pairs the road service answered). With fewer
 * than two, it falls back to estimateDrive's rule (x1.3 winding, 45 mph).
 */
export function milesPerMinute(listings = [], anchors = []) {
  const byId = new Map(anchors.filter(hasSpot).map((a) => [a.id, a]));
  const ratios = [];
  for (const l of listings) {
    if (!hasSpot(l)) continue;
    for (const [id, d] of Object.entries(l.drive || {})) {
      const a = byId.get(id);
      const m = Number(d?.minutes);
      if (!a || d?.how === 'estimate' || !(m > 2)) continue;
      ratios.push(miles(a, l) / m);
    }
  }
  if (ratios.length < 2) return 45 / 60 / 1.3;
  ratios.sort((x, y) => x - y);
  const mid = Math.floor(ratios.length / 2);
  const med = ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2;
  return Math.min(1.2, Math.max(0.2, med));
}

/**
 * The drive-time rings drawn around a place you want to be near: the limit
 * from your wish list (its drive rule for that place) and half of it, or
 * 15/30/60 minutes when the wish list says nothing about that place.
 * Rings are straight-line guesses, so the map labels them "about".
 */
export function driveRings(anchor, criteria = [], mpm = 45 / 60 / 1.3) {
  const rule = (criteria || []).find((c) => c.field === driveField(anchor.id) && c.op === 'max' && Number(c.value) > 0);
  const mins = rule ? [Math.round(Number(rule.value) / 2), Number(rule.value)] : [15, 30, 60];
  return mins.filter((m) => m > 0).map((m) => ({ minutes: m, miles: m * mpm, limit: !!rule && m === Number(rule.value), weight: rule?.weight || null }));
}

/** Short words for the chips over the map: the musts of a wish list ("Under 45 min to Work", "At least 10 acres"). */
export function mustChips(criteria = [], anchors = []) {
  return (criteria || []).filter((c) => c.weight === 'must').map((c) => sayCriterion(c, anchors));
}

/** Ring color for a match score: sage, slate, mauve (calm, never loud). */
export const scoreColor = (n) => (n >= 80 ? '#9fc79a' : n >= 60 ? '#8fb7d8' : '#b394c4');
