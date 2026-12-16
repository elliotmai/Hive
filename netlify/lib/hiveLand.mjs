/*
 * Hive Land (netlify/functions/land.mjs, src/hive/Land.jsx): look for land and
 * homes against what you want. Three kinds of thing, told apart by `what`:
 * search (a saved wish list), anchor (a place to be near) and listing (a
 * property). All of it is its owner's alone (row security in
 * supabase/migrations/20261216170000_land.sql).
 */
import { cleanCriteria, evaluate, missNote } from '../../src/hive/landModel.js';
import { safeFeedUrl } from './hiveLandFind.mjs';

export class LandError extends Error {
  constructor(status, message, id = null) { super(message); this.status = status; this.id = id; }
}

const clip = (v, n) => String(v ?? '').replace(/\s+$/, '').slice(0, n);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (n) => (v) => clip(v, n).trim();
const required = (fn, msg) => (v) => { const out = fn(v); if (out === '' || out === null) throw new LandError(400, msg); return out; };
const oneOf = (list, what, dflt) => (v) => {
  if (v === undefined && dflt) return dflt;
  if (!list.includes(v)) throw new LandError(400, `${what} must be one of: ${list.join(', ')}.`);
  return v;
};
const number = (lo, hi, what, { places = 2, int = false } = {}) => (v) => {
  if (v === null || v === '' || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi || (int && !Number.isInteger(n))) throw new LandError(400, `${what} must be ${int ? 'a whole number' : 'a number'} from ${lo} to ${hi}.`);
  const k = 10 ** places;
  return Math.round(n * k) / k;
};
const bool = (v) => (v === null || v === '' || v === undefined ? null : v === true || v === 'true' ? true : v === false || v === 'false' ? false : (() => { throw new LandError(400, 'Yes or no only.'); })());
const link = (what) => (v) => {
  const s = clip(v, 600).trim();
  if (!s) return '';
  if (!/^https?:\/\/[^\s]+$/i.test(s)) throw new LandError(400, `${what} must be a web link starting with http.`);
  return s;
};

export const KINDS = {
  search: {
    table: 'searches',
    fields: {
      name: required(text(80), 'Name this wish list.'),
      criteria: (v) => cleanCriteria(v),
      archived: Boolean,
      watch: Boolean,
      notify_min: (v) => number(0, 100, 'Match to ping at', { int: true })(v) ?? 60,
    },
    need: ['name'],
  },
  feed: {
    table: 'feeds',
    fields: {
      url: required((v) => { const s = clip(v, 600).trim(); if (s && !safeFeedUrl(s)) throw new LandError(400, 'A feed link must be a public web address starting with https.'); return s; }, 'Paste the feed link.'),
      label: text(80),
    },
    need: ['url'],
  },
  anchor: {
    table: 'anchors',
    fields: {
      label: required(text(80), 'Name this place.'),
      kind: oneOf(['work', 'job', 'family', 'other'], 'kind', 'work'),
      address: text(300),
      lat: number(-90, 90, 'Latitude', { places: 6 }),
      lng: number(-180, 180, 'Longitude', { places: 6 }),
      job_ref: (v) => (v === null || v === undefined || v === '' ? null : clip(v, 120)),
    },
    need: ['label'],
  },
  listing: {
    table: 'listings',
    fields: {
      title: text(200), url: link('The link'), photo_url: link('The photo link'),
      address: text(300), county: text(80), state: text(40),
      lat: number(-90, 90, 'Latitude', { places: 6 }), lng: number(-180, 180, 'Longitude', { places: 6 }),
      price: number(0, 1e9, 'Price', { places: 0 }), acres: number(0, 1e6, 'Acres'), field_acres: number(0, 1e6, 'Open field acres'),
      beds: number(0, 30, 'Bedrooms', { int: true }), baths: number(0, 30, 'Bathrooms', { places: 1 }),
      sqft: number(0, 100000, 'House size', { int: true }), year_built: number(1600, 2200, 'Year built', { int: true }),
      barns: number(0, 50, 'Barns', { int: true }), condition: number(1, 5, 'Condition', { int: true }),
      neighbors: number(0, 500, 'Homes within a mile', { int: true }),
      has_water: bool, fenced: bool, hoa: bool, flood: bool, restricted: bool,
      restrictions: text(1000), notes: text(4000),
      status: oneOf(['new', 'saved', 'toured', 'offer', 'passed'], 'status', 'new'),
      source: oneOf(['manual', 'paste', 'link', 'email', 'job'], 'source', 'manual'),
    },
    need: [],
  },
};

/** Fields the person has now set by hand are no longer "guessed". */
const GUESSABLE = ['neighbors', 'flood', 'lat', 'lng'];

/** The columns of a kind from what the page sent; `partial` keeps only those given. */
export function fieldsFor(kind, input, { partial = false } = {}) {
  const spec = KINDS[kind];
  if (!spec) throw new LandError(400, 'What kind of thing is this?');
  const row = {};
  for (const [k, clean] of Object.entries(spec.fields)) {
    if (partial && !(k in input)) continue;
    if (!partial || k in input) row[k] = clean(input[k]);
  }
  if (!partial) for (const k of spec.need) if (row[k] === undefined || row[k] === null || row[k] === '') throw new LandError(400, 'Something is missing.');
  if (kind === 'listing' && !partial && !row.title && !row.address && !row.url) throw new LandError(400, 'Give it a title, an address or a link.');
  if (partial && !Object.keys(row).length) throw new LandError(400, 'Nothing to change.');
  return row;
}

export async function load(ctx) {
  const [searches, anchors, listings, feeds, scans] = await ctx.as((tx) => Promise.all([
    tx`select id, name, criteria, archived, watch, notify_min, created_at from land.searches order by created_at limit 100`,
    tx`select id, label, kind, address, lat, lng, job_ref from land.anchors order by created_at limit 100`,
    tx`select id, title, url, photo_url, address, county, state, lat, lng, price, acres, field_acres, beds, baths, sqft, year_built, barns, condition,
         neighbors, has_water, fenced, hoa, flood, restricted, restrictions, notes, status, source, drive, guessed, enriched_at, created_at
       from land.listings order by created_at desc limit 1000`,
    tx`select id, url, label, last_ok, last_error from land.feeds order by created_at limit 20`,
    tx`select status, started_at, finished_at, result, error from land.scans order by started_at desc limit 1`,
  ]));
  return { searches, anchors, listings, feeds, scan: scans[0] || null, gmail: await gmailCount(ctx), jobs: await jobPlaces(ctx) };
}

/** How many Gmail accounts are linked in Finances (Land reads listing alerts from them). 0 if none or unknown. */
export async function gmailCount(ctx) {
  try {
    const [r] = await ctx.as((tx) => tx`select count(*)::int as n from money.accounts where provider = 'gmail' and status = 'ok'`);
    return r?.n || 0;
  } catch { return 0; }
}

/**
 * Roles from Job Search worth living near: ones marked interested, and ones you are
 * actually going for (not rejected or withdrawn), that name a place. Read as the person.
 * Job Search owns these rows; Land only reads them and keeps its own anchor copies.
 * If Job Search isn't set up for this database, there are simply none.
 */
export async function jobPlaces(ctx) {
  try {
    const rows = await ctx.as((tx) => tx`
      select distinct on (l.id) l.id, l.company, l.title, l.location, coalesce(a.status, 'interested') as stage
      from jobs.listings l left join jobs.applications a on a.listing_id = l.id
      where coalesce(l.location, '') <> ''
        and (l.status = 'interested' or (a.id is not null and a.status not in ('rejected', 'withdrawn')))
      order by l.id, a.updated_at desc nulls last limit 60`);
    return rows.filter((r) => !/^\s*(remote|anywhere|united states|usa?|nationwide)\s*$/i.test(r.location));
  } catch {
    return [];
  }
}

export async function create(ctx, input) {
  const kind = input.what;
  const row = fieldsFor(kind, input);
  const { table } = KINDS[kind];
  try {
    const [made] = await ctx.as((tx) => tx`insert into land.${tx(table)} ${tx(row)} returning id`);
    if (kind === 'search' && row.criteria?.length) await sweep(ctx).catch((e) => console.warn('[land] sweep failed:', e.message));
    return { id: made.id };
  } catch (e) {
    if (/land_listings_url|land_anchors_job_ref/.test(String(e.message)) || e.code === '23505') {
      const [dup] = kind === 'listing' && row.url ? await ctx.as((tx) => tx`select id from land.listings where url = ${row.url}`) : [];
      throw new LandError(409, 'You already have that one.', dup?.id);
    }
    throw e;
  }
}

/**
 * Put under Passed every new place that misses a must in all of the person's wish lists.
 * Runs whenever a wish list is saved, so changing a rule applies to places already found,
 * not just to new ones. Places the person added by hand, or marked saved, toured or offer, stay where they are.
 */
export async function sweep(ctx) {
  const searches = await ctx.as((tx) => tx`select criteria from land.searches where not archived`);
  if (!searches.length) return 0;
  const rows = await ctx.as((tx) => tx`select * from land.listings where status = 'new' and source in ('email', 'link') limit 1000`);
  let n = 0;
  for (const r of rows) {
    const evals = searches.map((s) => evaluate(r, s.criteria || []));
    if (!evals.every((e) => !e.fit)) continue;
    const note = `Passed automatically: ${missNote(evals[0])}.\n${r.notes || ''}`.slice(0, 4000);
    await ctx.as((tx) => tx`update land.listings set status = 'passed', notes = ${note} where id = ${r.id} and status = 'new'`);
    n += 1;
  }
  return n;
}

export async function change(ctx, input) {
  if (!UUID.test(String(input.id ?? ''))) throw new LandError(400, 'Which one?');
  const kind = input.what;
  const row = fieldsFor(kind, input, { partial: true });
  const { table } = KINDS[kind];
  const done = await ctx.as(async (tx) => {
    if (kind === 'listing') {
      // What you set by hand is yours now: it stops being "worked out from maps".
      const [cur] = await tx`select guessed from land.listings where id = ${input.id}`;
      if (!cur) return [];
      const keep = (cur.guessed || []).filter((g) => !(GUESSABLE.includes(g) && g in row));
      return tx`update land.listings set ${tx(row)}, guessed = ${keep}, updated_at = now() where id = ${input.id} returning id`;
    }
    return kind === 'search'
      ? tx`update land.searches set ${tx(row)}, updated_at = now() where id = ${input.id} returning id`
      : tx`update land.${tx(table)} set ${tx(row)} where id = ${input.id} returning id`;
  });
  if (!done.length) throw new LandError(404, 'That is gone.');
  if (kind === 'search' && 'criteria' in row) await sweep(ctx).catch((e) => console.warn('[land] sweep failed:', e.message));
  return { ok: true };
}

export async function remove(ctx, input) {
  if (!UUID.test(String(input.id ?? ''))) throw new LandError(400, 'Which one?');
  const spec = KINDS[input.what];
  if (!spec) throw new LandError(400, 'What kind of thing is this?');
  await ctx.as(async (tx) => {
    await tx`delete from land.${tx(spec.table)} where id = ${input.id}`;
    // A place that is gone leaves each listing's drive time for it behind; clear it so nothing shows a stale time.
    if (input.what === 'anchor') await tx`update land.listings set drive = drive - ${input.id}::text where drive ? ${input.id}::text`;
    // And any wish-list rule about it.
    if (input.what === 'anchor') {
      await tx`update land.searches set criteria = coalesce((select jsonb_agg(c) from jsonb_array_elements(criteria) c where c ->> 'field' <> ${`drive:${input.id}`}), '[]'::jsonb) where criteria @> ${JSON.stringify([{ field: `drive:${input.id}` }])}::jsonb`;
    }
  });
  return { ok: true };
}
