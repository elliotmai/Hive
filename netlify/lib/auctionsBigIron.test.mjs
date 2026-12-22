import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lotFromData, lotsFromPage, searchBigIron } from './auctionsBigIron.mjs';

const NOW = Date.parse('2026-12-22T21:00:00Z');
const data = { id: 'abc', saleStatus: 'Active', amount: 0, buyItNow: 99900, title: '2015 John Deere 8270R MFWD Tractor ', endsUtc: '2027-01-04T05:59:00.0000000Z', trackingNumber: '10180747', name: '2015-john-deere-8270r-mfwd-tractor', make: 'John Deere', model: '8270R', year: '2015', seller: 'C & B Operations', location: 'Idaho', categoryName: 'Tractors-MFWD', sellingMode: 'MakeAnOffer' };
const page = (d) => `<ul><li class="pager-list-item" data-id="x"><div data-lot="${JSON.stringify(d).replace(/"/g, '&quot;')}"><img class="media-object" src="https://bigiron.blob.core.windows.net/t.jpg"><span class="lot-locale">Blackfoot, ID</span></div></li></ul>`;

test('a lot becomes an auction lot with city, photo, link and asking price when there is no bid', () => {
  const [l] = lotsFromPage(page(data), NOW);
  assert.equal(l.site, 'bigiron');
  assert.equal(l.ext_id, '10180747');
  assert.equal(l.title, '2015 John Deere 8270R MFWD Tractor');
  assert.equal(l.url, 'https://www.bigiron.com/Lots/2015-john-deere-8270r-mfwd-tractor');
  assert.equal(l.place, 'Blackfoot, ID');
  assert.equal(l.price, 99900);
  assert.equal(l.closes_at, '2027-01-04T05:59:00.000Z');
  assert.ok(l.specs.includes('8270R') && l.specs.includes('Offers, not bids'));
  assert.match(l.photo_url, /^https:/);
});
test('a bid wins over the asking price; closed and ended lots are dropped', () => {
  assert.equal(lotFromData({ ...data, amount: 41000 }, 'X', '', NOW).price, 41000);
  assert.equal(lotFromData({ ...data, saleStatus: 'Closed' }, 'X', '', NOW), null);
  assert.equal(lotFromData({ ...data, endsUtc: '2026-12-01T00:00:00Z' }, 'X', '', NOW), null);
  assert.equal(lotsFromPage('<li class="pager-list-item" data-lot="{bad">', NOW).length, 0);
});
test('search asks Big Iron for open lots and throws on a bad answer', async () => {
  let url;
  const ok = await searchBigIron('welder', { now: NOW, f: async (u) => { url = u; return { ok: true, text: async () => page(data) }; } });
  assert.match(url, /filter=Open&search=welder/);
  assert.equal(ok.length, 1);
  await assert.rejects(searchBigIron('x', { f: async () => ({ ok: false, status: 503 }) }), /503/);
});
