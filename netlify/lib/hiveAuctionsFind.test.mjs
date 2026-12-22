import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanJudgements, cleanPhrases, derivePhrases, judgeLots, lotLine, runFind, scanKey, scanKeyOk } from './hiveAuctionsFind.mjs';
import { AuctionError, watchFields } from './hiveAuctions.mjs';

const fakeClaude = (answers) => ({ messages: { create: async (req) => ({ content: [{ type: 'tool_use', input: answers[req.tools[0].name](req) }] }) } });
const LOT = (n, o = {}) => ({ id: `lot${n}`, site: 'nellis', ext_id: `${n}`, title: `Hosyond ${n}" ESP32 Touch Display`, url: 'https://www.nellisauction.com/p/x/1', photo_url: '', price: 19, price_kind: 'retail', place: 'Katy, TX', cond: 'New', specs: ['ESP32'], closes_at: '2026-12-23T02:40:00.000Z', ...o });

test('search phrases are cleaned and always include something', () => {
  const got = cleanPhrases([' ESP32 touch ', 'esp32 touch', 'x', '<b>hi</b>'], 'a thing');
  assert.equal(got[0], 'esp32 touch');
  assert.ok(got.length === 2 && !got.some((p) => /[<>]/.test(p)));
  assert.deepEqual(cleanPhrases([], 'A small Touchscreen'), ['a small touchscreen']);
});
test('Claude turns words into phrases', async () => {
  const claude = fakeClaude({ search_phrases: () => ({ phrases: ['esp32 display', 'touch screen module'] }) });
  assert.deepEqual(await derivePhrases('a touchscreen for my esp32', { claude }), ['esp32 display', 'touch screen module']);
});
test('judgements map back to our own lot ids and are clamped', () => {
  const batch = [LOT(1), LOT(2)];
  const got = cleanJudgements({ lots: [{ n: 1, fit: 140, why: 'A touch display for ESP32.' }, { n: 9, fit: 50, why: 'ghost' }, { n: 2, fit: 'x', why: '' }] }, batch);
  assert.deepEqual([...got], [['lot1', { score: 100, why: 'A touch display for ESP32.' }]]);
});
test('the lot line carries the facts Claude judges on', () => {
  assert.match(lotLine(1, LOT(1)), /^1\. Hosyond 1" ESP32 Touch Display \| New \| \$19 retail \| Katy, TX \| ESP32$/);
});
test('lots are judged in batches', async () => {
  const claude = fakeClaude({ judge_lots: (req) => ({ lots: [...req.messages[0].content.matchAll(/^(\d+)\./gm)].map((m) => ({ n: Number(m[1]), fit: 80, why: 'fits' })) }) });
  const out = await judgeLots('esp32 touch', Array.from({ length: 35 }, (_, i) => LOT(i + 1)), { claude });
  assert.equal(out.size, 35);
});

function fakeCtx(state) {
  const tx = (strings) => {
    const q = strings.join('?').replace(/\s+/g, ' ');
    state.log.push(q);
    if (q.includes('from auctions.watches where watch')) return Promise.resolve(state.watches);
    if (q.includes('insert into auctions.lots')) return Promise.resolve([{ id: `id${state.lots++}` }]);
    if (q.includes('select lot_id from auctions.matches')) return Promise.resolve([]);
    if (q.includes('insert into auctions.matches')) { state.matches += 1; return Promise.resolve([{ id: `m${state.matches}` }]); }
    return Promise.resolve([]);
  };
  tx.json = (v) => v;
  return { person: { uid: 'u1' }, as: (fn) => fn(tx) };
}

test('a look searches, judges by meaning, saves matches and pings only good fits', async () => {
  const state = { log: [], lots: 0, matches: 0, watches: [{ id: 'w1', want: 'a small touchscreen for esp32', sites: [], filters: { nellis: { price: 100 } }, queries: [], queries_for: null }] };
  const claude = fakeClaude({
    search_phrases: () => ({ phrases: ['esp32 touch'] }),
    judge_lots: (req) => ({ lots: [...req.messages[0].content.matchAll(/^(\d+)\./gm)].map((m) => ({ n: Number(m[1]), fit: Number(m[1]) === 1 ? 92 : 40, why: Number(m[1]) === 1 ? 'A touch display made for ESP32.' : 'A case, not the display.' })) }),
  });
  const sent = [];
  const read = { nellis: async () => [LOT(1), LOT(2, { price: 12 })] };
  const out = await runFind(fakeCtx(state), 's1', { claude, read, wait: 0, send: async (to, n) => { sent.push(n); }, now: () => Date.parse('2026-12-22T21:00:00Z') });
  assert.equal(out.ok, true);
  assert.equal(out.found.judged, 2);
  assert.equal(out.found.matches, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].title, /^Nellis: Hosyond 1"/);
  assert.match(sent[0].message, /\$19 retail · Katy, TX · A touch display made for ESP32\./);
  assert.ok(state.log.some((q) => q.includes('update auctions.watches set queries')));
});
test('a lot over the price filter is saved and shown but does not ping', async () => {
  const state = { log: [], lots: 0, matches: 0, watches: [{ id: 'w1', want: 'esp32', sites: ['nellis'], filters: { nellis: { price: 10 } }, queries: ['esp32'], queries_for: 'esp32' }] };
  const claude = fakeClaude({ judge_lots: () => ({ lots: [{ n: 1, fit: 95, why: 'yes' }] }) });
  const sent = [];
  const out = await runFind(fakeCtx(state), 's1', { claude, read: { nellis: async () => [LOT(1)] }, wait: 0, send: async (t, n) => sent.push(n) });
  assert.equal(out.found.matches, 1);
  assert.equal(sent.length, 0);
});
test('with nothing to watch the look says so', async () => {
  const out = await runFind(fakeCtx({ log: [], watches: [] }), 's1', { wait: 0 });
  assert.equal(out.ok, false);
});

test('the background key checks out only for the right secret', () => {
  const k = scanKey('secret');
  assert.equal(scanKeyOk(k, 'secret'), true);
  assert.equal(scanKeyOk(k, 'other'), false);
  assert.equal(scanKeyOk('short', 'secret'), false);
});
test('a watch is cleaned: words required, sites known, filters clean', () => {
  const f = watchFields({ want: '  a   pressure washer ', sites: ['Nellis'], filters: { nellis: { price: 100, bad: 1 } } });
  assert.deepEqual(f, { want: 'a pressure washer', sites: ['nellis'], filters: { nellis: { price: 100 } } });
  assert.throws(() => watchFields({ want: 'x' }), AuctionError);
  assert.throws(() => watchFields({ want: 'tractor', sites: ['ebay'] }), /doesn’t know the site/);
  assert.deepEqual(watchFields({ watch: false }, { partial: true }), { watch: false });
  assert.throws(() => watchFields({}, { partial: true }), /Nothing to change/);
});
