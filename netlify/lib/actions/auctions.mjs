/*
 * Auction Watch through the chatbot: the caller's watches (things they want, in their own words, and
 * which sites to look at), plus the lots found for them. Reads list them; a change is only drafted, as
 * every write tool is. The rules and row security are the Auction Watch page's own
 * (netlify/lib/hiveAuctions.mjs), so a watch made here is one made there.
 *
 * Nothing here bids or buys. Hive only looks, and tells the phone about good fits.
 */
import { SITE_IDS, SITES, left, hoursLeft, money } from '../../../src/hive/auctionsModel.js';
import { AuctionError, change, create, load, remove, watchFields } from '../hiveAuctions.mjs';
import { clip } from './util.mjs';

const FILTERS_HELP = 'Per site: { "nellis": { "cond": ["New","Open box"], "within": 24, "places": ["Katy, TX","Houston, TX"], "price": 150 }, "bigiron": { "hours": 2000 } }. cond is New, Open box, Used or For parts; within is 3, 24 or 72 hours; places is the list of locations to allow, as the site prints them (a lot must be in one of them); loc is part of a city or state; price is a top price in dollars; hours is top hours of use.';
const SETTINGS = {
  sites: { type: 'array', items: { type: 'string', enum: SITE_IDS }, maxItems: 8, description: `Which sites to look at (${SITE_IDS.join(', ')}). Empty means every site Hive can read.` },
  filters: { type: 'object', description: FILTERS_HELP },
  watch: { type: 'boolean', description: 'true to look (on), false to pause (off).' },
  archived: { type: 'boolean', description: 'true to archive it; false to bring it back.' },
};

/** The one watch a want or id means, or why not. Whole words first, then a unique part of one. */
export function findWatch(watches, a) {
  if (a.id) {
    const w = watches.find((x) => x.id === a.id);
    return w ? { watch: w } : { error: 'No auction watch of yours has that id.' };
  }
  const q = clip(a.want, 300).toLowerCase();
  if (!q) return { error: 'Say which auction watch: what it is for, or its id.' };
  const exact = watches.filter((w) => w.want.toLowerCase() === q);
  const hits = exact.length ? exact : watches.filter((w) => w.want.toLowerCase().includes(q));
  if (hits.length === 1) return { watch: hits[0] };
  if (!hits.length) return { error: `No auction watch for "${clip(a.want, 80)}". Your watches: ${watches.map((w) => w.want).join('; ') || 'none yet'}.` };
  return { error: `More than one auction watch matches "${clip(a.want, 80)}": ${hits.map((w) => w.want).join('; ')}. Use more of the words.` };
}

const shownSites = (s) => (s?.length ? s.map((x) => SITES[x]?.name || x).join(', ') : 'every site');
export function describeWatch(w) {
  const f = w.filters && Object.keys(w.filters).length ? ` · filters ${JSON.stringify(w.filters)}` : '';
  return `"${w.want}" on ${shownSites(w.sites)}${f} · ${w.archived ? 'archived' : w.watch ? 'on' : 'off'}`;
}

function cleanFields(input, partial) {
  try { return { fields: watchFields(input, { partial }) }; } catch (e) { if (e instanceof AuctionError) return { error: e.message }; throw e; }
}

export const actions = [
  {
    name: 'auction_watches',
    title: 'Your auction watches',
    description: "The caller's Auction Watch watches (things they want, in their own words, on Nellis, Big Iron and other auction sites) and the best lots found for them: item, price, place, when it closes, and why it fits. Reads only: nothing is bid or bought.",
    inputSchema: { type: 'object', properties: {} },
    async run(ctx) {
      const data = await load(ctx);
      if (!data.watches.length) return 'No auction watches yet.';
      const now = ctx.now ? ctx.now() : Date.now();
      const watchLines = data.watches.map((w) => `- ${describeWatch(w)} · id ${w.id}`);
      const lots = data.lots.map((l) => ({ l, h: hoursLeft(l, now) })).sort((a, b) => (a.h ?? 1e9) - (b.h ?? 1e9)).slice(0, 12);
      const lotLines = lots.map(({ l, h }) => `- ${SITES[l.site]?.name || l.site}: ${l.title} · ${l.price !== null ? `${money(l.price)} ${l.price_kind}` : 'no price'} · ${l.place || 'place not shown'} · closes in ${left(h)} · ${l.why}${l.url ? ` · ${l.url}` : ''}`);
      return [`${data.watches.length} auction watch${data.watches.length === 1 ? '' : 'es'}:`, ...watchLines, '', lotLines.length ? 'Closing soonest:' : 'No matching lots right now.', ...lotLines].join('\n');
    },
  },
  {
    name: 'auction_add_watch',
    title: 'Add an auction watch',
    description: 'Draft a new Auction Watch watch: what the person wants, in plain words (want, like "a small touchscreen for an ESP32 project" or "a pressure washer under $100"), optionally the sites to look at and filters per site. Hive looks every 15 minutes, judges lots by meaning, and pings the phone about good fits. This never bids or buys.',
    write: true,
    inputSchema: { type: 'object', properties: { want: { type: 'string', maxLength: 300, description: 'What they want, in their own words.' }, ...SETTINGS }, required: ['want'] },
    async prepare(ctx, a) {
      const input = { want: a.want, ...(a.sites !== undefined ? { sites: a.sites } : {}), ...(a.filters !== undefined ? { filters: a.filters } : {}), watch: a.watch ?? true };
      const c = cleanFields(input, false);
      if (c.error) return { error: c.error };
      return {
        plan: { kind: 'auction-write', what: 'add', fields: c.fields, done: `Now watching for "${c.fields.want}".` },
        summary: `Add an auction watch: ${describeWatch({ ...c.fields, watch: c.fields.watch ?? true })}. Hive only looks; it never bids or buys.`,
        warnings: [],
      };
    },
  },
  {
    name: 'auction_change_watch',
    title: 'Change an auction watch',
    description: "Draft changes to one of the caller's Auction Watch watches, found by its words or id (from auction_watches): the sites, per-site filters, turning it on or off (watch), or archiving it (archived: true). Reword it with new_want. This never bids or buys.",
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The watch id, from auction_watches.' },
        want: { type: 'string', maxLength: 300, description: 'Find the watch by these words when there is no id.' },
        new_want: { type: 'string', maxLength: 300, description: 'New words for what they want.' },
        ...SETTINGS,
      },
    },
    async prepare(ctx, a) {
      const data = await load(ctx);
      const f = findWatch(data.watches, a);
      if (f.error) return { error: f.error };
      const input = Object.fromEntries(['sites', 'filters', 'watch', 'archived'].filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
      if (a.new_want !== undefined) input.want = a.new_want;
      const c = cleanFields(input, true);
      if (c.error) return { error: c.error };
      const { fields } = c;
      return {
        plan: { kind: 'auction-write', what: 'change', id: f.watch.id, fields, done: `Updated the auction watch for "${f.watch.want}".` },
        summary: `Change the auction watch "${f.watch.want}": ${Object.entries(fields).map(([k, v]) => `${k} → ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ')}. Hive only looks; it never bids or buys.`,
        warnings: [],
      };
    },
  },
  {
    name: 'auction_delete_watch',
    title: 'Delete an auction watch',
    description: "Draft deleting one of the caller's Auction Watch watches, found by its words or id (from auction_watches). The lots it found go with it. This never bids or buys.",
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The watch id, from auction_watches.' },
        want: { type: 'string', maxLength: 300, description: 'Find the watch by these words when there is no id.' },
      },
    },
    async prepare(ctx, a) {
      const data = await load(ctx);
      const f = findWatch(data.watches, a);
      if (f.error) return { error: f.error };
      return {
        plan: { kind: 'auction-write', what: 'delete', id: f.watch.id, done: `Stopped watching for "${f.watch.want}".` },
        summary: `Delete the auction watch "${f.watch.want}". Lots found only for it go too. Nothing is bid or bought.`,
        warnings: [],
      };
    },
  },
];

/** Save a confirmed Auction Watch draft, as the person (their own row security applies). */
export async function commitAuction(ctx, p) {
  if (p?.what === 'add') await create(ctx, { what: 'watch', ...p.fields });
  else if (p?.what === 'change') await change(ctx, { what: 'watch', id: p.id, ...p.fields });
  else if (p?.what === 'delete') await remove(ctx, { what: 'watch', id: p.id });
  else throw new Error('That draft asks for something Hive does not do in Auction Watch');
  return p.done;
}
