/*
 * Reading Big Iron Auctioneers for Auction Watch (hiveAuctionsFind.mjs).
 *
 * Big Iron's lot search is an ordinary web page, and every lot on it carries a small JSON block
 * (data-lot) with its title, current bid, closing time and ask-now price. This reads that page slowly
 * (one search every second or two, a few every 15 minutes, no login, no bidding). Big Iron's terms of
 * use ban robots and monitoring: Eli knew that and chose it anyway (2026-12-22, decision card). If Big
 * Iron asks Hive to stop, turn the site off in auctionsModel.js SITES.bigiron.ready.
 */
const text = (v, n) => String(v ?? '').trim().slice(0, n);
const decode = (s) => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Every lot on a results page: the JSON block plus the city the page prints beside it. */
export function lotsFromPage(html, now = Date.now()) {
  const out = [];
  const parts = String(html).split(/<li class="pager-list-item"/).slice(1);
  for (const part of parts) {
    const m = /data-lot="([^"]+)"/.exec(part);
    if (!m) continue;
    let d;
    try { d = JSON.parse(decode(m[1])); } catch { continue; }
    const lot = lotFromData(d, /class="lot-locale">([^<]+)</.exec(part)?.[1], /<img class="media-object" src="(https:\/\/[^"]+)"/.exec(part)?.[1], now);
    if (lot) out.push(lot);
  }
  return out;
}

/** One lot's JSON block as an auction lot, or null when it is closed or unusable. */
export function lotFromData(d, city, photo, now = Date.now()) {
  const slug = text(d?.name, 120);
  const title = text(d?.title, 300);
  if (!slug || !title || d.saleStatus === 'Closed') return null;
  const ends = d.endsUtc ? Date.parse(d.endsUtc) : NaN;
  if (Number.isFinite(ends) && ends <= now) return null;
  const bid = Number(d.amount);
  const ask = Number(d.buyItNow);
  // An offer-only lot has no bid; its asking price is the closest number Big Iron gives.
  const price = bid > 0 ? bid : ask > 0 ? ask : null;
  const specs = [d.make, d.model, d.year, d.categoryName, d.sellingMode === 'MakeAnOffer' ? 'Offers, not bids' : '', ask > 0 && bid > 0 ? `Buy now $${ask.toLocaleString('en-US')}` : '', d.seller]
    .map((s) => text(s, 60)).filter(Boolean);
  return {
    site: 'bigiron',
    ext_id: text(d.trackingNumber || d.id, 80),
    title,
    url: `https://www.bigiron.com/Lots/${encodeURIComponent(slug)}`,
    photo_url: /^https:\/\//.test(photo || '') ? text(photo, 600) : '',
    price,
    price_kind: 'bid',
    place: text(city, 120) || text(d.location, 120),
    cond: '',
    specs: [...new Set(specs)].slice(0, 8),
    closes_at: Number.isFinite(ends) ? new Date(ends).toISOString() : null,
  };
}

/** Search Big Iron's open lots for `query`. Throws on a failed request, so a look can say so. */
export async function searchBigIron(query, { f = fetch, now = Date.now() } = {}) {
  const res = await f(`https://www.bigiron.com/Lots?filter=Open&search=${encodeURIComponent(text(query, 100))}`, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; HiveAuctionWatch)', accept: 'text/html' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw Object.assign(new Error(`Big Iron search answered ${res.status}`), { status: res.status });
  return lotsFromPage(await res.text(), now).slice(0, 40);
}
