import test from 'node:test';
import assert from 'node:assert/strict';
import { crawlSite, crawlerFor, pageText, parseSitemap, robotsAllows } from './hiveLandCrawl.mjs';

const ROBOTS = 'User-agent: *\nDisallow: /private/\nAllow: /properties/\nDisallow: /properties/secret/\n';

test('robotsAllows follows the longest matching rule', () => {
  assert.equal(robotsAllows(ROBOTS, '/properties/mt/x/1/'), true);
  assert.equal(robotsAllows(ROBOTS, '/properties/secret/a'), false);
  assert.equal(robotsAllows(ROBOTS, '/private/a'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /\n', '/anything'), false);
  assert.equal(robotsAllows('User-agent: Googlebot\nDisallow: /\n', '/anything'), true);
  assert.equal(robotsAllows('', '/x'), true);
});

test('only sites on the list are crawled', () => {
  assert.equal(crawlerFor('https://www.unitedcountry.com/sitemap.xml'), 'www.unitedcountry.com');
  assert.equal(crawlerFor('https://www.zillow.com/'), null);
  assert.equal(crawlerFor('nonsense'), null);
});

test('parseSitemap and pageText', () => {
  const xml = '<urlset><url><loc>https://a.example/p/1</loc><lastmod>2026-12-15T00:00:00Z</lastmod></url><url><loc>http://bad/x</loc></url></urlset>';
  assert.deepEqual(parseSitemap(xml), [{ loc: 'https://a.example/p/1', lastmod: '2026-12-15T00:00:00Z' }]);
  const p = pageText('<html><head><title>Ranch &amp; Hay</title><meta name="description" content="80 acres"></head><body><script>x()</script><p>Barn and pond</p></body></html>');
  assert.equal(p.title, 'Ranch & Hay');
  assert.match(p.text, /80 acres/);
  assert.match(p.text, /Barn and pond/);
  assert.doesNotMatch(p.text, /x\(\)/);
});

test('crawlSite reads only new, allowed pages, newest first, one at a time', async () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const base = 'https://www.unitedcountry.com';
  const page = (n) => `${base}/properties/mt/ranch-${n}/${n}/`;
  const sitemap = `<urlset>
    <url><loc>${page(1)}</loc><lastmod>2026-12-15T00:00:00Z</lastmod></url>
    <url><loc>${page(2)}</loc><lastmod>2026-12-16T06:00:00Z</lastmod></url>
    <url><loc>${page(3)}</loc><lastmod>2026-10-01T00:00:00Z</lastmod></url>
    <url><loc>${page(4)}</loc><lastmod>2026-12-16T07:00:00Z</lastmod></url>
    <url><loc>${base}/properties/cri/x/9/</loc><lastmod>2026-12-16T07:00:00Z</lastmod></url>
    <url><loc>${base}/about/terms/</loc><lastmod>2026-12-16T07:00:00Z</lastmod></url>
  </urlset>`;
  const asked = [];
  const f = async (u, o) => {
    asked.push(u);
    assert.match(o.headers['user-agent'], /HiveLand/);
    const ok = (t) => ({ ok: true, status: 200, text: async () => t });
    if (u.endsWith('/robots.txt')) return ok('User-agent: *\nAllow: /properties/\n');
    if (u.endsWith('ranch-properties.xml')) return ok(sitemap);
    if (u.endsWith('.xml')) return ok('<urlset></urlset>');
    return ok(`<html><head><title>Ranch ${u.split('/').filter(Boolean).pop()}</title></head><body>acres</body></html>`);
  };
  const got = await crawlSite(`${base}/sitemap.xml`, { f, now, wait: 0, skip: new Set([page(4)]) });
  assert.deepEqual(got.map((g) => g.link), [page(2), page(1)]);
  assert.ok(!asked.some((u) => u.includes('/cri/') || u.includes('/about/')));
  await assert.rejects(() => crawlSite('https://www.zillow.com/', { f, now, wait: 0 }));
  assert.deepEqual((await crawlSite(`${base}/sitemap.xml`, { f, now, wait: 0, states: new Set(['tx', 'ok']) })), []);
  assert.deepEqual((await crawlSite(`${base}/sitemap.xml`, { f, now, wait: 0, states: new Set(['mt']) })).map((g) => g.link), [page(4), page(2), page(1)]);
});

test('a site that says no in robots.txt is not read', async () => {
  const f = async (u) => ({ ok: true, status: 200, text: async () => (u.endsWith('/robots.txt') ? 'User-agent: *\nDisallow: /\n' : '<urlset></urlset>') });
  assert.deepEqual(await crawlSite('https://www.unitedcountry.com/sitemap.xml', { f, wait: 0 }), []);
});
