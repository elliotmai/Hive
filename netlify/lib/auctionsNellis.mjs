/*
 * Reading Nellis Auction for Auction Watch (hiveAuctionsFind.mjs).
 *
 * Nellis has no public API. Its own website searches an Algolia index with a search-only key that the
 * site hands every browser, and this reads that same index slowly (one search every second or two, a
 * few searches every 15 minutes, no login, no bidding). Nellis's terms of use forbid scraping and bots:
 * Eli knew that and chose it anyway (2026-12-22, decision card). If Nellis asks Hive to stop, turn the
 * site off in auctionsModel.js SITES.nellis.ready.
 *
 * The search shows retail price and closing day, not the current bid, so a Nellis lot's price is its retail price.
 */
const APP = 'GL1QVP8R29';
const INDEX = 'nellisauction-prd';
// Search-only; shipped in the public web page. Override with NELLIS_SEARCH_KEY if Nellis rotates it.
const KEY = 'd22f83c614aa8eda28fa9eadda0d07b9';

const text = (v, n) => String(v ?? '').trim().slice(0, n);

/** Facts Nellis gives about condition, boiled down to Hive's four words. */
export function conditionOf(hit) {
  const c = String(hit['Item Condition'] || '').toLowerCase();
  if (hit['Is Damaged'] === 'Yes' || hit['Is Functional'] === 'No' || /parts|salvage|broken|defective/.test(c)) return 'For parts';
  if (/open|like new|box/.test(c)) return 'Open box';
  if (/used|good|fair|acceptable|refurb/.test(c)) return 'Used';
  return 'New';
}

const slug = (t) => text(t, 90).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';

/** One Algolia hit as an auction lot, or null when it is not a usable lot. */
export function lotFromHit(hit) {
  const id = text(hit?.objectID, 80);
  const title = text(hit?.['Lead Description'], 300);
  if (!id || !title) return null;
  const closeSec = Number(hit['Date Closed'] || hit['Time Remaining']);
  const state = text(String(hit['Shopping Location'] || '').split(',').pop(), 10);
  const where = text(hit['Location Name'], 60);
  const specs = [hit.Brand, hit.Size, hit.Color, hit['Taxonomy Level 3'] || hit['Taxonomy Level 2'], hit['Missing Parts'] === 'Yes' ? 'Missing parts' : '', hit['Assembly Required'] === 'Yes' ? 'Assembly required' : '', hit['Is Not Returnable'] === 'Yes' ? 'No returns' : '']
    .map((s) => text(s, 60)).filter(Boolean);
  const retail = Number(hit['Suggested Retail']);
  const photo = /^https:\/\//i.test(hit.Photo || '') ? text(hit.Photo, 600) : '';
  return {
    site: 'nellis',
    ext_id: id,
    title,
    url: `https://www.nellisauction.com/p/${slug(title)}/${id}`,
    photo_url: photo,
    price: Number.isFinite(retail) && retail >= 0 ? retail : null,
    price_kind: 'retail',
    place: [where, state].filter(Boolean).join(', '),
    cond: conditionOf(hit),
    specs: [...new Set(specs)].slice(0, 8),
    closes_at: Number.isFinite(closeSec) && closeSec > 1e9 ? new Date(closeSec * 1000).toISOString() : null,
  };
}

/** Search Nellis for `query`. Open lots only. Throws on a failed request, so a look can say so. */
export async function searchNellis(query, { f = fetch, hits = 40, now = Date.now(), key = (process.env.NELLIS_SEARCH_KEY || KEY) } = {}) {
  const params = `query=${encodeURIComponent(text(query, 100))}&hitsPerPage=${Math.min(100, hits)}&attributesToRetrieve=*`;
  const res = await f(`https://${APP}-dsn.algolia.net/1/indexes/${INDEX}/query`, {
    method: 'POST',
    headers: { 'x-algolia-api-key': key, 'x-algolia-application-id': APP, 'content-type': 'application/json' },
    body: JSON.stringify({ params }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Object.assign(new Error(`Nellis search answered ${res.status}`), { status: res.status });
  const body = await res.json();
  return (body.hits || []).map(lotFromHit).filter((l) => l && (!l.closes_at || new Date(l.closes_at).getTime() > now));
}
