/*
 * Hive Flight Watch (src/hive/Flights.jsx; netlify/functions/flights.mjs): what
 * you watch (`watch`), the chances Hive found (`sighting`), and turning a
 * chance you approve into a Wander trip. All of it is its owner's alone (row
 * security in supabase/migrations/20261218180000_flights.sql). Nothing here
 * ever books or buys a flight: approving only makes a Wander trip.
 */
import { createHash } from 'node:crypto';
import { airlineCodes, airportCodes, names, offersByChance } from '../../src/hive/flightsModel.js';
import { actions as wanderActions, commitWander } from './actions/wander.mjs';
import { env } from './shared.mjs';

export class FlightError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const clip = (v, n) => String(v ?? '').replace(/\s+$/, '').slice(0, n);
const num = (lo, hi, what, { int = true } = {}) => (v) => {
  if (v === null || v === '' || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi || (int && !Number.isInteger(n))) throw new FlightError(400, `${what} must be ${int ? 'a whole number' : 'a number'} from ${lo} to ${hi}.`);
  return n;
};

const WATCH = {
  name: (v) => { const s = clip(v, 80).trim(); if (!s) throw new FlightError(400, 'Name this watch.'); return s; },
  from_airports: (v) => { const a = airportCodes(v); if (a.length > 6) throw new FlightError(400, 'Up to six home airports.'); return a; },
  to_airports: (v) => { const a = airportCodes(v); if (a.length > 12) throw new FlightError(400, 'Up to twelve destination airports.'); return a; },
  airlines: (v) => airlineCodes(v),
  who: (v) => names(v).slice(0, 8),
  host: (v) => clip(v, 40).trim().replace(/^(me|myself|i|us|here)$/i, 'me'),
  interests: (v) => clip(v, 300).trim(),
  max_price: num(1, 100000, 'Top price'),
  min_nights: (v) => num(0, 30, 'Fewest nights')(v) ?? 1,
  max_nights: (v) => num(0, 60, 'Most nights')(v) ?? 4,
  days_ahead: (v) => num(3, 330, 'Days to look ahead')(v) ?? 60,
  watch: Boolean,
  archived: Boolean,
};

/** The watch columns from what the page sent; `partial` keeps only those given. */
export function watchFields(input, { partial = false } = {}) {
  const row = {};
  for (const [k, clean] of Object.entries(WATCH)) {
    if (partial && !(k in input)) continue;
    row[k] = clean(input[k]);
  }
  if (!partial && !row.from_airports.length) throw new FlightError(400, 'Add the airport you fly from, like DFW.');
  if (!partial && !row.to_airports.length && !row.interests) throw new FlightError(400, 'Say where to look (an airport) or what to look for (like airshows).');
  if ((row.min_nights ?? 0) > (row.max_nights ?? 99)) throw new FlightError(400, 'Fewest nights can’t be more than most nights.');
  if (partial && !Object.keys(row).length) throw new FlightError(400, 'Nothing to change.');
  return row;
}

const SIGHT_STATUS = ['new', 'saved', 'dismissed', 'approved'];

/** Searches used this month and the cap Hive keeps under (SerpApi's free tier is 250). */
export const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);
export const monthlyCap = () => Math.max(0, Math.min(Number(env('FLIGHTS_MONTHLY_CAP', '240')) || 240, 100000));
export const searchKey = () => env('FLIGHTS_SERPAPI_KEY') || env('SERPAPI_KEY') || '';

export async function load(ctx) {
  const [watches, sightings, scans, used] = await ctx.as((tx) => Promise.all([
    tx`select id, name, from_airports, to_airports, airlines, who, host, interests, max_price, min_nights, max_nights, days_ahead, watch, archived, created_at from flights.watches order by created_at limit 50`,
    tx`select id, watch_id, kind, dedupe, title, place, origin, dest, depart_at, return_at, legs, price, airline, link, event, who, fit, status, wander_trip_id, found_at
       from flights.sightings where status <> 'dismissed' or found_at > now() - interval '14 days' order by depart_at, found_at desc limit 300`,
    tx`select status, started_at, finished_at, result, error from flights.scans order by started_at desc limit 1`,
    tx`select searches from flights.usage where month = ${monthKey(ctx.now ? new Date(ctx.now()) : new Date())}`,
  ]));
  // Offers come in their own transaction: a database that has not had the offers migration yet
  // still loads Flight Watch, just without offer lists and price history.
  const offers = await ctx.as((tx) => tx`select dedupe, batch, seen_at, price, airline, number, origin, dest, depart_at, arrive_at, stops from flights.offers
       where seen_at > now() - interval '120 days' order by seen_at desc limit 4000`).catch(() => []);
  // Each chance gets the offers from its latest search and its price history (one point per search run).
  const byChance = offersByChance(offers.flatMap((o) => {
    const at = new Date(o.seen_at);
    return Number.isNaN(at.getTime()) ? [] : [{ ...o, seen_at: at.toISOString() }];
  }));
  const chances = sightings.map(({ dedupe, ...s }) => {
    const got = byChance.get(dedupe);
    return { ...s, offers: got?.offers || [], history: got?.history || [] };
  });
  return { watches, sightings: chances, scan: scans[0] || null, source: { live: Boolean(searchKey()), used: used[0]?.searches ?? 0, cap: monthlyCap() } };
}

export async function create(ctx, body) {
  if (body.what !== 'watch') throw new FlightError(400, 'What are you adding?');
  const row = watchFields(body);
  const [made] = await ctx.as((tx) => tx`insert into flights.watches ${tx(row)} returning id`);
  return { id: made.id };
}

export async function change(ctx, body) {
  if (!/^[0-9a-f-]{36}$/i.test(String(body.id || ''))) throw new FlightError(400, 'Which one?');
  if (body.what === 'watch') {
    const row = watchFields(body, { partial: true });
    const done = await ctx.as((tx) => tx`update flights.watches set ${tx(row)}, updated_at = now() where id = ${body.id} returning id`);
    if (!done.length) throw new FlightError(404, 'That watch isn’t there anymore.');
    return { ok: true };
  }
  if (body.what === 'sighting') {
    if (!SIGHT_STATUS.includes(body.status) || body.status === 'approved') throw new FlightError(400, 'Mark it new, saved or passed. Approving makes the trip.');
    const done = await ctx.as((tx) => tx`update flights.sightings set status = ${body.status}, updated_at = now() where id = ${body.id} and status <> 'approved' returning id`);
    if (!done.length) throw new FlightError(404, 'That one is gone, or its trip is already made.');
    return { ok: true };
  }
  throw new FlightError(400, 'What are you changing?');
}

export async function remove(ctx, body) {
  if (!/^[0-9a-f-]{36}$/i.test(String(body.id || ''))) throw new FlightError(400, 'Which one?');
  if (body.what !== 'watch') throw new FlightError(400, 'Only a watch can be deleted. Pass a chance instead.');
  await ctx.as((tx) => tx`delete from flights.watches where id = ${body.id}`);
  return { ok: true };
}

/* -------------------------------------------------------------- approve -- */

const keyFor = (id, what) => createHash('sha256').update(`hive-flights:${id}:${what}`).digest('hex').slice(0, 20);
// Only Wander's tools are used here. Importing the whole actions index would make a cycle (the index offers Flight Watch's tools).
const byName = (name) => wanderActions.find((a) => a.name === name);

async function runAction(ctx, name, args, key) {
  const out = await byName(name).prepare(ctx, args);
  if (out.error) return { error: out.error };
  return { text: await commitWander(ctx, out.plan, key) };
}

/**
 * The person's yes: make the Wander trip (and its two travel legs) for one
 * chance. Safe to press twice: every row has a key made from the chance's id.
 * A traveler who isn't a Wander friend is left off, and the trip says so.
 */
export async function approve(ctx, body) {
  if (!/^[0-9a-f-]{36}$/i.test(String(body.id || ''))) throw new FlightError(400, 'Which chance?');
  const [s] = await ctx.as((tx) => tx`select * from flights.sightings where id = ${body.id}`);
  if (!s) throw new FlightError(404, 'That chance isn’t there anymore.');
  if (s.status === 'approved' && s.wander_trip_id) return { tripId: s.wander_trip_id, already: true, notes: [] };

  const notes = [];
  const meName = String(ctx.person?.name || '').split(/\s+/)[0].toLowerCase();
  const others = (s.who || []).filter((n) => n.toLowerCase() !== 'me' && n.toLowerCase() !== meName);
  const place = s.place || s.dest;
  const trip = {
    name: clip(s.event?.name ? `${s.event.name}` : `${place} trip`, 120),
    destination: clip(place, 200),
    start_date: s.depart_at.slice(0, 10),
    end_date: s.return_at.slice(0, 10),
  };
  const tripKey = keyFor(s.id, 'trip');
  let travelers = others;
  let made = await runAction(ctx, 'wander_create_trip', { ...trip, ...(others.length ? { travelers: others } : {}) }, tripKey);
  if (made.error && others.length) {
    notes.push(`${others.join(', ')} isn’t a Wander friend yet, so isn’t on the trip. Add them in Wander.`);
    travelers = [];
    made = await runAction(ctx, 'wander_create_trip', trip, tripKey);
  }
  if (made.error) throw new FlightError(409, `Wander wouldn’t make the trip: ${made.error}`);

  const legs = Array.isArray(s.legs) ? s.legs : [];
  const planned = [
    { from: s.origin, to: s.dest, depart_at: s.depart_at, kind: 'planned' },
    { from: s.dest, to: s.origin, depart_at: s.return_at, kind: 'planned' },
  ];
  const use = [legs[0] || planned[0], legs[1] || planned[1]].map((l, i) => ({ ...planned[i], ...l }));
  for (const [i, l] of use.entries()) {
    const note = l.kind === 'real'
      ? `Found by Flight Watch${s.price ? ` at about $${Math.round(Number(s.price))}` : ''}. Not booked: check the fare before you buy.`
      : `A time Flight Watch suggests. Not booked: pick the real flight${s.link ? ` (${s.link})` : ''}.`;
    const r = await runAction(ctx, 'wander_add_travel', {
      trip_id: tripKey, transport: 'flight', from: l.from, to: l.to, depart_at: l.depart_at, depart_tz: i === 0 ? 'America/Chicago' : undefined,
      ...(l.arrive_at ? { arrive_at: l.arrive_at } : {}), ...(l.number ? { number: l.number } : {}),
      ...(travelers.length ? { travelers: ['me', ...travelers] } : {}), notes: note,
    }, keyFor(s.id, `leg${i}`));
    if (r.error) notes.push(`Leg ${i + 1} wasn’t added: ${r.error}`);
  }
  await ctx.as((tx) => tx`update flights.sightings set status = 'approved', wander_trip_id = ${tripKey}, updated_at = now() where id = ${s.id}`);
  return { tripId: tripKey, already: false, notes };
}
