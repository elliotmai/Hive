/*
 * Hive Auction Watch (netlify/functions/auctions.mjs, src/hive/Auctions.jsx): things you want, in your
 * own words, watched across auction sites. Two kinds, told apart by `what`: watch (something you want)
 * and match (a lot Claude judged to fit one; dismissing hides it). All of it is its owner's alone (row
 * security, supabase/migrations/20261222210000_auctions.sql). Nothing here ever bids.
 */
import { SITE_IDS, cleanFilters } from '../../src/hive/auctionsModel.js';

export class AuctionError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The columns of a watch from what the page or a chat sent. `partial` keeps only what was given. */
export function watchFields(input, { partial = false } = {}) {
  const row = {};
  if (!partial || 'want' in input) {
    const want = clip(input.want, 300);
    if (want.length < 2) throw new AuctionError(400, 'Say what you want, in a few words.');
    row.want = want;
  }
  if (!partial || 'sites' in input) {
    const sites = [...new Set((Array.isArray(input.sites) ? input.sites : []).map((s) => String(s).toLowerCase()))];
    const bad = sites.find((s) => !SITE_IDS.includes(s));
    if (bad) throw new AuctionError(400, `Hive doesn’t know the site “${clip(bad, 30)}”. It knows: ${SITE_IDS.join(', ')}.`);
    row.sites = sites;
  }
  if (!partial || 'filters' in input) row.filters = cleanFilters(input.filters);
  for (const k of ['watch', 'archived']) if (k in input) row[k] = Boolean(input[k]);
  if (partial && !Object.keys(row).length) throw new AuctionError(400, 'Nothing to change.');
  return row;
}

export async function load(ctx) {
  const [watches, lots, scans, places] = await ctx.as((tx) => Promise.all([
    tx`select id, want, sites, filters, watch, archived, created_at, updated_at from auctions.watches order by created_at limit 50`,
    // One row per lot: its best fit across your watches (and which watch it was), hidden once dismissed.
    tx`select distinct on (l.id) l.id, l.ext_id, l.site, l.title, l.url, l.photo_url, l.price, l.price_kind, l.place, l.cond, l.specs, l.closes_at, l.first_seen,
         m.id as match_id, m.watch_id, m.score, m.why
       from auctions.matches m join auctions.lots l on l.id = m.lot_id
       where m.score >= 60 and not m.dismissed and (l.closes_at is null or l.closes_at > now())
         and not exists (select 1 from auctions.matches d where d.lot_id = l.id and d.dismissed)
       order by l.id, m.score desc limit 600`,
    tx`select status, started_at, finished_at, result, error from auctions.scans order by started_at desc limit 1`,
    // Every place each site has listed a still-open lot in, so the page can offer them as choices.
    tx`select site, place, count(*)::int as n from auctions.lots where place <> '' and (closes_at is null or closes_at > now()) group by site, place order by count(*) desc, place limit 400`,
  ]));
  return { watches, lots, scan: scans[0] || null, places };
}

export async function create(ctx, body) {
  if (body.what !== 'watch') throw new AuctionError(400, 'What are you adding?');
  const row = watchFields(body);
  const [made] = await ctx.as((tx) => tx`insert into auctions.watches ${tx(row)} returning id`);
  return { id: made.id };
}

export async function change(ctx, body) {
  if (!UUID.test(String(body.id || ''))) throw new AuctionError(400, 'Which one?');
  if (body.what === 'watch') {
    const row = watchFields(body, { partial: true });
    const done = await ctx.as((tx) => tx`update auctions.watches set ${tx(row)}, updated_at = now() where id = ${body.id} returning id`);
    if (!done.length) throw new AuctionError(404, 'That watch isn’t there anymore.');
    return { ok: true };
  }
  if (body.what === 'lot') {
    // Dismiss (or bring back) a lot: every watch's match for it.
    const done = await ctx.as((tx) => tx`update auctions.matches set dismissed = ${Boolean(body.dismissed)} where lot_id = ${body.id} returning id`);
    if (!done.length) throw new AuctionError(404, 'That lot isn’t there anymore.');
    return { ok: true };
  }
  throw new AuctionError(400, 'What are you changing?');
}

export async function remove(ctx, body) {
  if (!UUID.test(String(body.id || ''))) throw new AuctionError(400, 'Which one?');
  if (body.what !== 'watch') throw new AuctionError(400, 'Only a watch can be deleted. To hide a lot, dismiss it.');
  await ctx.as((tx) => tx`delete from auctions.watches where id = ${body.id}`);
  return { ok: true };
}
