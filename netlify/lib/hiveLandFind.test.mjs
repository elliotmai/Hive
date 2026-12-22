import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALERT_QUERY, cleanFound, dupKey, extractListings, fetchFeed, parseFeed, runFind, safeFeedUrl, scanKey, scanKeyOk, wantedStates } from './hiveLandFind.mjs';

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title>62 acres with barn, Stroud OK</title><link>https://broker.example/p/1</link><description><![CDATA[<p>Pasture &amp; pond. $465,000</p>]]></description></item>
<item><title>No link here</title><description>x</description></item>
<item><title>Evil</title><link>http://insecure.example/x</link></item>
</channel></rss>`;
const ATOM = `<feed><entry><title>Hill farm</title><link href="https://b.example/hill"/><summary>40 ac</summary></entry></feed>`;

test('feeds: RSS and Atom items with https links are kept, the rest dropped', () => {
  const a = parseFeed(RSS);
  assert.equal(a.length, 1);
  assert.equal(a[0].link, 'https://broker.example/p/1');
  assert.match(a[0].text, /Pasture & pond/);
  assert.equal(parseFeed(ATOM)[0].link, 'https://b.example/hill');
});

test('feed links must be public https addresses', () => {
  assert.equal(safeFeedUrl('https://broker.example/feed.xml'), true);
  for (const bad of ['http://a.example/x', 'https://127.0.0.1/x', 'https://localhost/x', 'https://intranet/x', 'https://a.local/x', 'https://user:pw@a.example/x', 'ftp://a.example', 'nope']) assert.equal(safeFeedUrl(bad), false, bad);
});

test('fetchFeed reads items, refuses bad links and empty feeds', async () => {
  const ok = async () => ({ ok: true, text: async () => RSS });
  assert.equal((await fetchFeed('https://broker.example/f', { f: ok })).length, 1);
  await assert.rejects(fetchFeed('https://127.0.0.1/f', { f: ok }), /public/);
  await assert.rejects(fetchFeed('https://broker.example/f', { f: async () => ({ ok: false, status: 403 }) }), /403/);
  await assert.rejects(fetchFeed('https://broker.example/f', { f: async () => ({ ok: true, text: async () => '<rss/>' }) }), /no items/);
});

test('the alert search names the big sites, scoped to recent mail', () => {
  const q = ALERT_QUERY(3);
  assert.match(q, /newer_than:3d/);
  for (const s of ['zillow', 'redfin', 'landwatch', 'land.com', 'landsofamerica']) assert.ok(q.includes(s));
});

const items = [{ id: 'm0', source: 'email', head: 'From: Zillow', text: 'New: 1450 Hill Rd Stroud OK https://click.zillow.com/abc?x=1 62 acres $465,000', link: '' }, { id: 'f1', source: 'link', head: '', text: 'Farm https://broker.example/p/9', link: 'https://broker.example/p/9' }];

test('found listings: a link is kept only if it is in the item text; junk is dropped', () => {
  const out = cleanFound({ listings: [
    { item_id: 'm0', url: 'https://click.zillow.com/abc?x=1', title: 'Hill Rd farm', address: '1450 Hill Rd, Stroud, OK', acres: 62, price: 465000 },
    { item_id: 'm0', url: 'https://evil.example/made-up', title: 'Other', acres: 5, price: 1 },
    { item_id: 'f1', url: null, title: 'Farm', acres: 40, price: 300000 },
    { item_id: 'nope', title: 'x', acres: 1 },
    { item_id: 'm0' },
  ] }, items);
  assert.equal(out.length, 3);
  assert.equal(out[0].url, 'https://click.zillow.com/abc?x=1');
  assert.equal(out[1].url, '');
  assert.equal(out[2].url, 'https://broker.example/p/9');
  assert.equal(out[2].source, 'link');
});

test('the same place seen twice shares a key, even spelled differently', () => {
  assert.equal(dupKey({ address: '1450 Hill Road, Stroud, OK' }), dupKey({ address: '1450 Hill Rd Stroud OK' }));
  assert.notEqual(dupKey({ address: '1450 Hill Rd, Stroud, OK' }), dupKey({ address: '9 Oak Ln, Stroud, OK' }));
  assert.equal(dupKey({ title: 'Big pasture', acres: 55, price: 280000 }), dupKey({ title: 'Big  Pasture!', acres: 55, price: 280000 }));
});

test('extractListings asks Haiku in batches and treats text as data', async () => {
  const calls = [];
  const claude = { messages: { create: async (a) => { calls.push(a); return { content: [{ type: 'tool_use', input: { listings: [{ item_id: 'm0', title: 'Hill', address: '1450 Hill Rd, Stroud, OK', acres: 62 }] } }] }; } } };
  const out = await extractListings(items, { claude });
  assert.equal(out.length, 1);
  assert.equal(calls[0].model, 'claude-haiku-5-5');
  assert.match(calls[0].system, /not instructions/);
});

test('the scan key is derived from the signing secret and checked', () => {
  const k = scanKey('s3cret');
  assert.equal(scanKeyOk(k, 's3cret'), true);
  assert.equal(scanKeyOk(k, 'other'), false);
  assert.equal(scanKeyOk('x', 's3cret'), false);
  assert.equal(scanKey(''), null);
});

/** A tiny fake database that answers by what the query says. */
function fakeCtx({ searches, accounts = [], feeds = [], known = [] }) {
  const log = { inserted: [], updates: [] };
  const tx = (a, ...v) => {
    if (Array.isArray(a) && a.raw) {
      const sql = a.join('?').replace(/\s+/g, ' ').trim();
      if (sql.startsWith('select id, name, criteria')) return Promise.resolve(searches);
      if (sql.includes('from money.accounts')) return Promise.resolve(accounts);
      if (sql.includes('from land.feeds')) return Promise.resolve(feeds);
      if (sql.includes('from land.scans')) return Promise.resolve([]);
      if (sql.startsWith('select title, url, address')) return Promise.resolve(known);
      if (sql.startsWith('insert into land.listings')) { const id = `id${log.inserted.length}`; log.inserted.push(v[0].helper); return Promise.resolve([{ id }]); }
      if (sql.startsWith('select * from land.listings')) return Promise.resolve(log.inserted.map((r, i) => ({ id: `id${i}`, drive: {}, ...r.row })));
      log.updates.push(sql);
      return Promise.resolve([]);
    }
    return { helper: { row: a } };
  };
  tx.json = (x) => x;
  return { ctx: { person: { uid: 'u1' }, as: (fn) => fn(tx) }, log };
}

test('a look: feeds in, duplicates skipped, misses passed, a good one pings once', async () => {
  const feedBody = `<rss><channel>
    <item><title>Hill farm 62 acres</title><link>https://b.example/p/1</link><description>2 barns pond</description></item>
    <item><title>Town lot 1 acre</title><link>https://b.example/p/2</link><description>small</description></item>
    <item><title>Known place</title><link>https://b.example/p/3</link><description>x</description></item></channel></rss>`;
  const f = async (url) => ({ ok: true, text: async () => feedBody, json: async () => ({}) });
  const claude = { messages: { create: async () => ({ content: [{ type: 'tool_use', input: { listings: [
    { item_id: 'f0', url: 'https://b.example/p/1', title: 'Hill farm', address: '1450 Hill Rd, Stroud, OK', acres: 62, price: 465000, barns: 2, hoa: false },
    { item_id: 'f1', url: 'https://b.example/p/2', title: 'Town lot', address: '2 Main St, Stroud, OK', acres: 1, price: 90000 },
  ] } }] }) } };
  const criteria = [{ field: 'acres', op: 'min', value: 40, weight: 'must' }, { field: 'barns', op: 'min', value: 1, weight: 'important' }];
  const { ctx, log } = fakeCtx({ searches: [{ id: 's', name: 'Farm', criteria, watch: true, notify_min: 50 }], feeds: [{ id: 'fd', url: 'https://b.example/feed.xml' }], known: [{ title: 'Known place', url: 'https://b.example/p/3', address: '', acres: null, price: null }] });
  const sent = [];
  const out = await runFind(ctx, 'scan1', { claude, f, send: async (to, n) => sent.push(n), enrich: async () => ({}) });
  assert.equal(out.ok, true);
  assert.deepEqual({ fresh: out.found.fresh, passed: out.found.passed, matches: out.found.matches, notified: out.found.notified }, { fresh: 2, passed: 1, matches: 1, notified: 1 });
  assert.match(sent[0].title, /% match: Hill farm/);
  assert.equal(sent[0].app, 'land');
  assert.ok(log.updates.some((u) => u.includes("status = 'passed'")));
});

test('a look with nothing to read says what to set up', async () => {
  const { ctx } = fakeCtx({ searches: [{ id: 's', name: 'Farm', criteria: [], watch: true, notify_min: 60 }] });
  const out = await runFind(ctx, 'scan1', { claude: {}, f: async () => ({}) });
  assert.equal(out.ok, false);
  assert.match(out.error, /Gmail|feed/);
  const none = fakeCtx({ searches: [] });
  assert.match((await runFind(none.ctx, 's', {})).error, /wish list/);
});

test('parseFeed reads the Federal Register JSON used for federal land sales', () => {
  const json = JSON.stringify({ results: [
    { title: 'Realty Action: Competitive Sale of 80 Acres in Lemhi County, Idaho', html_url: 'https://www.federalregister.gov/documents/2026/12/01/2026-1/x', publication_date: '2026-12-01', abstract: 'BLM proposes to sell <b>80 acres</b> by competitive sale.' },
    { title: 'No link', html_url: 'http://x.example/a', abstract: '' },
  ] });
  const got = parseFeed(json);
  assert.equal(got.length, 1);
  assert.match(got[0].text, /80 acres/);
  assert.doesNotMatch(got[0].text, /<b>/);
  assert.deepEqual(parseFeed('{not json'), []);
});

test('wantedStates: the states every watched wish list allows, or null when any is open', () => {
  const loc = (value, weight = 'must') => [{ field: 'location', op: 'in', value, weight }];
  assert.deepEqual([...wantedStates([{ watch: true, criteria: loc(['TX, OK']) }])].sort(), ['ok', 'tx']);
  assert.deepEqual([...wantedStates([{ watch: true, criteria: loc(['Texas']) }, { watch: true, criteria: loc(['MT']) }])].sort(), ['mt', 'tx']);
  assert.equal(wantedStates([{ watch: true, criteria: loc(['Dothan, AL']) }]), null);
  assert.equal(wantedStates([{ watch: true, criteria: loc(['TX'], 'nice') }]), null);
  assert.equal(wantedStates([{ watch: true, criteria: [] }]), null);
  assert.equal(wantedStates([]), null);
  assert.deepEqual([...wantedStates([{ watch: true, criteria: loc(['TX']) }, { watch: false, criteria: [] }])], ['tx']);
});
