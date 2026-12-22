import test from 'node:test';
import assert from 'node:assert/strict';
import { conditionOf, lotFromHit, searchNellis } from './auctionsNellis.mjs';

const HIT = {
  'Is Damaged': 'No', 'Is Functional': 'Yes', 'Item Condition': 'New', Brand: 'GLEDOPTO', 'Lead Description': 'GLEDOPTO Elite ESP32 WLED LED Controller',
  'Suggested Retail': 35.59, 'Shopping Location': 'Houston, TX', 'Location Name': 'Katy', 'Time Remaining': 1797993600, 'Date Closed': 1797993600,
  Photo: 'https://m.media-amazon.com/images/I/61Gqxw42kmL.jpg', 'Taxonomy Level 2': 'Lighting', 'Taxonomy Level 3': null, Size: '4 Output', Color: 'White', 'Is Not Returnable': 'No', objectID: '146090330',
};

test('a hit becomes a lot with place, price, condition and closing time', () => {
  const l = lotFromHit(HIT);
  assert.equal(l.site, 'nellis');
  assert.equal(l.ext_id, '146090330');
  assert.equal(l.place, 'Katy, TX');
  assert.equal(l.price, 35.59);
  assert.equal(l.price_kind, 'retail');
  assert.equal(l.cond, 'New');
  assert.equal(l.closes_at, '2026-12-23T02:40:00.000Z');
  assert.match(l.url, /^https:\/\/www\.nellisauction\.com\/p\/GLEDOPTO-Elite-ESP32-WLED-LED-Controller\/146090330$/);
  assert.deepEqual(l.specs, ['GLEDOPTO', '4 Output', 'White', 'Lighting']);
});
test('condition words are boiled down', () => {
  assert.equal(conditionOf({ 'Is Damaged': 'Yes' }), 'For parts');
  assert.equal(conditionOf({ 'Item Condition': 'Open Box' }), 'Open box');
  assert.equal(conditionOf({ 'Item Condition': 'Used - Good' }), 'Used');
  assert.equal(conditionOf({}), 'New');
});
test('a hit with no id or title is skipped; an insecure photo is dropped', () => {
  assert.equal(lotFromHit({ objectID: '1' }), null);
  assert.equal(lotFromHit({ ...HIT, Photo: 'http://x/y.jpg' }).photo_url, '');
});
test('search keeps open lots and sends the key as a header, never in the link', async () => {
  let seen;
  const f = async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ hits: [HIT, { ...HIT, objectID: '2', 'Date Closed': 1700000000, 'Time Remaining': 1700000000 }] }) }; };
  const out = await searchNellis('esp32', { f, now: Date.parse('2026-12-22T21:00:00Z') });
  assert.equal(out.length, 1);
  assert.ok(!seen.url.includes('d22f83'));
  assert.equal(seen.init.headers['x-algolia-api-key'].length, 32);
  assert.match(seen.init.body, /query=esp32/);
});
test('a failed search throws a readable error', async () => {
  await assert.rejects(searchNellis('x', { f: async () => ({ ok: false, status: 403 }) }), /answered 403/);
});
