/*
 * Land for Ask Hive (never the Brain connector): the person's saved places
 * ranked against their wish list, with why each fits or misses. Read-only;
 * the Land page does the adding and the status changes.
 */
import { load } from '../hiveLand.mjs';
import { money, rank, sayCriterion } from '../../../src/hive/landModel.js';
import { clip } from './util.mjs';

const CAP = 15;

export function placeLine(r, anchors) {
  const l = r.listing;
  const bits = [l.price != null && money(l.price), l.acres != null && `${l.acres} acres`, l.beds != null && `${l.beds} bed`, l.county && `${l.county} Co.`, l.state].filter(Boolean).join(', ');
  const why = [r.mustMiss.length && `misses ${r.mustMiss.map((c) => sayCriterion(c, anchors)).join('; ')}`, r.unknown.length && `not known: ${r.unknown.slice(0, 4).map((c) => sayCriterion(c, anchors)).join('; ')}`].filter(Boolean).join(' · ');
  return `- ${l.title || l.address || 'Untitled place'} · ${l.status} · ${r.fit ? 'fits' : 'does not fit'} (${r.score}%)${bits ? ` · ${bits}` : ''}${why ? ` · ${why}` : ''}${l.notes ? `\n  notes: ${clip(l.notes, 200)}` : ''}${l.url ? `\n  ${l.url}` : ''}`;
}

export const actions = [
  {
    name: 'land_places',
    title: 'Your land and homes',
    description: "The caller's saved places in Land, ranked best first against a wish list (default: the first one), with price, acres, whether each fits and what it misses or is still unknown. Give `status` (new, saved, toured, offer, passed, or all) to narrow; passed places are left out by default.",
    inputSchema: {
      type: 'object',
      properties: {
        wish_list: { type: 'string', maxLength: 80, description: 'Name of a wish list; default the first.' },
        status: { type: 'string', enum: ['active', 'new', 'saved', 'toured', 'offer', 'passed', 'all'], default: 'active' },
        search: { type: 'string', maxLength: 100, description: 'Words in a title, address, county or notes.' },
      },
    },
    async run(ctx, a) {
      const d = await load(ctx);
      const lists = d.searches.filter((s) => !s.archived);
      if (!d.listings.length) return 'No places saved in Land yet.';
      const name = clip(a.wish_list, 80).toLowerCase();
      const wl = (name && lists.find((s) => s.name.toLowerCase().includes(name))) || lists[0];
      const q = clip(a.search, 100).toLowerCase();
      const pool = q ? d.listings.filter((l) => `${l.title} ${l.address} ${l.county} ${l.notes}`.toLowerCase().includes(q)) : d.listings;
      const ranked = rank(pool, wl?.criteria || [], { status: a.status || 'active' });
      if (!ranked.length) return 'No places match.';
      const head = `${wl ? `Wish list "${wl.name}": ${(wl.criteria || []).map((c) => sayCriterion(c, d.anchors)).join('; ') || 'no rules'}` : 'No wish list yet, so nothing is ranked'}\n${ranked.length} place${ranked.length === 1 ? '' : 's'}${ranked.length > CAP ? ` (best ${CAP})` : ''}:`;
      return `${head}\n${ranked.slice(0, CAP).map((r) => placeLine(r, d.anchors)).join('\n')}`;
    },
  },
];
