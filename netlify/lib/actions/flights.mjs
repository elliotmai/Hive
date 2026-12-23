/*
 * Flight Watch through the chatbot: the caller's watches, which say what Hive
 * looks for (home airports, where to, what for, airlines, top price, nights,
 * days ahead). Reads list them; a change is only drafted, as every write tool
 * is. The rules and row security are the Flight Watch page's own
 * (netlify/lib/hiveFlights.mjs), so a watch made here is one made there.
 *
 * Nothing here books or buys a flight. The chances Hive finds are approved in
 * Flight Watch, and approving only makes a Wander trip.
 */
import { FlightError, change, create, load, remove, watchFields } from '../hiveFlights.mjs';
import { clip } from './util.mjs';

// What a change may touch. The name is found by its current name, so renaming goes through new_name.
const WATCH_FIELDS = ['from_airports', 'to_airports', 'airlines', 'who', 'host', 'interests', 'max_price', 'min_nights', 'max_nights', 'days_ahead', 'watch', 'archived'];
const ADD_FIELDS = ['name', ...WATCH_FIELDS];
const AIRPORTS = { type: 'array', items: { type: 'string' }, description: 'Three-letter airport codes, like DFW.' };
const SETTINGS = {
  from_airports: { ...AIRPORTS, maxItems: 6, description: 'Airports you fly from, like ["DFW"]. Up to six.' },
  to_airports: { ...AIRPORTS, maxItems: 12, description: 'Airports to look at for the trip. Up to twelve. Leave empty to look by interests only.' },
  airlines: { type: 'array', items: { type: 'string' }, description: 'Airline codes, like ["AA", "WN"]. Empty means any airline.' },
  who: { type: 'array', items: { type: 'string' }, maxItems: 8, description: 'First names of who the trip is for.' },
  host: { type: 'string', maxLength: 40, description: 'Who is being visited, if anyone: "me" (the person asking) or a first name. Their calendar is checked too, and a chance is left out when they are out of town. Empty for nobody.' },
  interests: { type: 'string', maxLength: 300, description: 'What to look for, in words, like "airshows" or "a beach weekend".' },
  max_price: { type: 'number', minimum: 1, maximum: 100000, description: 'Top price in dollars.' },
  min_nights: { type: 'integer', minimum: 0, maximum: 30, description: 'Fewest nights (default 1).' },
  max_nights: { type: 'integer', minimum: 0, maximum: 60, description: 'Most nights (default 4).' },
  days_ahead: { type: 'integer', minimum: 3, maximum: 330, description: 'How many days ahead to look (default 60).' },
  watch: { type: 'boolean', description: 'true to look (on), false to pause (off).' },
  archived: { type: 'boolean', description: 'true to archive it; false to bring it back.' },
};
const PROPS = { name: { type: 'string', maxLength: 80, description: 'What to call the watch, like "Airshows in Texas".' }, ...SETTINGS };

/** The one watch a name or id means, or why not. Whole name first, then a unique part of one. */
export function findWatch(watches, a) {
  if (a.id) {
    const w = watches.find((x) => x.id === a.id);
    return w ? { watch: w } : { error: 'No flight watch of yours has that id.' };
  }
  const q = clip(a.name, 80).toLowerCase();
  if (!q) return { error: 'Say which flight watch: its name or its id.' };
  const exact = watches.filter((w) => w.name.toLowerCase() === q);
  const hits = exact.length ? exact : watches.filter((w) => w.name.toLowerCase().includes(q));
  if (hits.length === 1) return { watch: hits[0] };
  if (!hits.length) return { error: `No flight watch called "${clip(a.name, 80)}". Your watches: ${watches.map((w) => w.name).join(', ') || 'none yet'}.` };
  return { error: `More than one flight watch matches "${clip(a.name, 80)}": ${hits.map((w) => w.name).join(', ')}. Use the full name.` };
}

const routeOf = (w) => `${(w.from_airports || []).join(', ')} → ${(w.to_airports || []).length ? w.to_airports.join(', ') : 'anywhere'}`;

/** A watch in one line: where, what for, airlines, price, nights, days, on or off. */
export function describeWatch(w) {
  return [
    `${routeOf(w)}${w.interests ? `, looking for ${w.interests}` : ''}`,
    w.airlines?.length ? `airlines ${w.airlines.join(', ')}` : 'any airline',
    w.max_price ? `under $${Math.round(Number(w.max_price))}` : 'any price',
    `${w.min_nights}–${w.max_nights} nights`,
    `${w.days_ahead} days ahead`,
    w.archived ? 'archived' : w.watch ? 'on' : 'off',
    ...(w.who?.length ? [`for ${w.who.join(', ')}`] : []),
    ...(w.host ? [`visiting ${w.host === 'me' ? 'you' : w.host}`] : []),
  ].join(' · ');
}

const shown = (k, v) => {
  if (Array.isArray(v)) return v.join(', ') || '(none)';
  if (v === null) return '(cleared)';
  if (typeof v === 'boolean') return k === 'watch' ? (v ? 'on' : 'off') : (v ? 'yes' : 'no');
  return String(v);
};

/** The fields a draft would set, from what was said. Returns { fields } or { error }. */
function cleanFields(input, partial) {
  try {
    return { fields: watchFields(input, { partial }) };
  } catch (e) {
    if (e instanceof FlightError) return { error: e.message };
    throw e;
  }
}

export const actions = [
  {
    name: 'flight_watches',
    title: 'Your flight watches',
    description: "The caller's Flight Watch watches: what Hive looks for (airports you fly from, where to, what for, airlines, top price, nights, days ahead), each on or off or archived, plus how many new chances are waiting. Reads only: nothing is booked or bought.",
    inputSchema: { type: 'object', properties: {} },
    async run(ctx) {
      const data = await load(ctx);
      if (!data.watches.length) return 'No flight watches yet.';
      const fresh = data.sightings.filter((s) => s.status === 'new').length;
      const lines = data.watches.map((w) => `- ${w.name}: ${describeWatch(w)} · id ${w.id}`);
      return [
        `${data.watches.length} flight watch${data.watches.length === 1 ? '' : 'es'}:`,
        ...lines,
        '',
        fresh ? `${fresh} new chance${fresh === 1 ? '' : 's'} waiting in Flight Watch.` : 'No new chances waiting.',
      ].join('\n');
    },
  },
  {
    name: 'flight_add_watch',
    title: 'Add a flight watch',
    description: 'Draft a new Flight Watch watch: the airports to fly from (from_airports, like DFW), where to look (to_airports) and/or what to look for (interests, like airshows), plus airlines, who it is for, top price, nights and days ahead. Hive then looks for chances, and the person approves them in Flight Watch. This never books or buys a flight.',
    write: true,
    inputSchema: { type: 'object', properties: PROPS, required: ['name', 'from_airports'] },
    async prepare(ctx, a) {
      const input = Object.fromEntries(ADD_FIELDS.filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
      input.watch = a.watch ?? true;
      const c = cleanFields(input, false);
      if (c.error) return { error: c.error };
      const f = c.fields;
      return {
        plan: { kind: 'flight-write', what: 'add', fields: f, done: `Added the flight watch "${f.name}".` },
        summary: `Add a flight watch "${f.name}": ${describeWatch(f)}. Nothing is booked or bought.`,
        warnings: [],
      };
    },
  },
  {
    name: 'flight_change_watch',
    title: 'Change a flight watch',
    description: 'Draft changes to one of the caller\'s Flight Watch watches, found by name or id (from flight_watches): any of its settings, turning it on or off (watch), or archiving it (archived: true). Rename it with new_name. This never books or buys a flight.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The watch id, from flight_watches.' },
        name: { type: 'string', maxLength: 80, description: 'Find the watch by this name when there is no id.' },
        new_name: { type: 'string', maxLength: 80, description: 'A new name for the watch.' },
        ...SETTINGS,
      },
    },
    async prepare(ctx, a) {
      const data = await load(ctx);
      const f = findWatch(data.watches, a);
      if (f.error) return { error: f.error };
      const input = Object.fromEntries(WATCH_FIELDS.filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
      if (a.new_name !== undefined) input.name = a.new_name;
      const c = cleanFields(input, true);
      if (c.error) return { error: c.error };
      const { fields } = c;
      return {
        plan: { kind: 'flight-write', what: 'change', id: f.watch.id, fields, done: `Updated the flight watch "${f.watch.name}".` },
        summary: `Change the flight watch "${f.watch.name}": ${Object.entries(fields).map(([k, v]) => `${k.replace(/_/g, ' ')} → ${shown(k, v)}`).join(', ')}. Nothing is booked or bought.`,
        warnings: [],
      };
    },
  },
  {
    name: 'flight_delete_watch',
    title: 'Delete a flight watch',
    description: 'Draft deleting one of the caller\'s Flight Watch watches, found by name or id (from flight_watches). The chances it already found stay in Flight Watch, unlinked from it. This never books or buys a flight.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The watch id, from flight_watches.' },
        name: { type: 'string', maxLength: 80, description: 'Find the watch by this name when there is no id.' },
      },
    },
    async prepare(ctx, a) {
      const data = await load(ctx);
      const f = findWatch(data.watches, a);
      if (f.error) return { error: f.error };
      const { name, id } = f.watch;
      return {
        plan: { kind: 'flight-write', what: 'delete', id, done: `Deleted the flight watch "${name}".` },
        summary: `Delete the flight watch "${name}". The chances it found stay in Flight Watch, just no longer linked to a watch. Nothing is booked or bought.`,
        warnings: [],
      };
    },
  },
];

/** Save a confirmed Flight Watch draft, as the person (their own row security applies). */
export async function commitFlight(ctx, p) {
  if (p?.what === 'add') await create(ctx, { what: 'watch', ...p.fields });
  else if (p?.what === 'change') await change(ctx, { what: 'watch', id: p.id, ...p.fields });
  else if (p?.what === 'delete') await remove(ctx, { what: 'watch', id: p.id });
  else throw new Error('That draft asks for something Hive does not do in Flight Watch');
  return p.done;
}
