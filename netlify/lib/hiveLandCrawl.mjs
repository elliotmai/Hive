/**
 * Sites Land may read on its own, one at a time, only where the site allows it:
 * its robots.txt permits the path and its terms don't forbid automated reading.
 * Gentle on purpose: new pages only, one at a time, a pause between each, an
 * honest name. A person opts in by adding the site's address under Finding;
 * anything not listed here is read as an ordinary RSS or Atom feed instead.
 *
 * Checked 2026-12-16 (see the land-app notes): United Country's robots.txt allows
 * /properties/ and its terms don't mention automated access. Sites whose terms or
 * robots say no (Zillow, LandSearch, Mossy Oak, Farmers National, HUD, GSA...) are
 * deliberately absent.
 */
const UA = 'HiveLand/1.0 (a person checking listings for themselves)';
const SITES = {
  'www.unitedcountry.com': {
    name: 'United Country',
    sitemaps: ['ranch-properties.xml', 'farm-properties.xml', 'land-properties.xml', 'country-home-properties.xml'],
    pageOk: (u) => /^\/properties\/[a-z]{2}\/[^/]+\/\d+\/?$/i.test(u.pathname),
  },
};

export const crawlerFor = (url) => { try { return SITES[new URL(url).hostname.toLowerCase()] ? new URL(url).hostname.toLowerCase() : null; } catch { return null; } };

/** Does robots.txt let a generic crawler read this path? Longest matching rule wins; Allow wins a tie. */
export function robotsAllows(txt, path) {
  let applies = false, seenAgent = false;
  const rules = [];
  for (const raw of String(txt).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') { if (!seenAgent) { applies = false; } seenAgent = true; if (v === '*') applies = true; continue; }
    seenAgent = false;
    if (applies && (k === 'allow' || k === 'disallow') && v) rules.push({ allow: k === 'allow', v });
  }
  const hit = rules.filter((r) => path.startsWith(r.v.replace(/\*$/, ''))).sort((a, b) => b.v.length - a.v.length || (b.allow ? 1 : 0) - (a.allow ? 1 : 0))[0];
  return hit ? hit.allow : true;
}

/** [{loc, lastmod}] from a sitemap. */
export function parseSitemap(xml) {
  return (String(xml).match(/<url>[\s\S]*?<\/url>/gi) || []).map((b) => ({
    loc: ((b.match(/<loc>([^<]+)<\/loc>/i) || [])[1] || '').trim(),
    lastmod: ((b.match(/<lastmod>([^<]+)<\/lastmod>/i) || [])[1] || '').trim(),
  })).filter((x) => /^https:\/\//.test(x.loc));
}

const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => (Number(d) === 39 ? "'" : String.fromCodePoint(Number(d)))).replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&');

/** The readable part of a listing page: title, description, structured data and the visible text. */
export function pageText(html) {
  const h = String(html);
  const title = decode(((h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim());
  const desc = decode((h.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i) || [])[1] || '');
  const ld = (h.match(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi) || []).map((s) => s.replace(/<[^>]+>/g, ' ')).join(' ').replace(/\s+/g, ' ').slice(0, 1500);
  const body = decode(h.replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 2500);
  return { title, text: `${title}\n${desc}\n${ld}\n${body}`.slice(0, 4500) };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** New pages from an allowed site as {title, link, text}: newest first, never one in `skip`, at most `max`. `states` (two-letter, lowercase) limits it to those states so the newest-first cap isn't spent on places no wish list wants. */
export async function crawlSite(url, { f = fetch, days = 3, skip = new Set(), max = 30, wait = 1500, now = new Date(), states = null } = {}) {
  const host = crawlerFor(url);
  if (!host) throw new Error('not a site Land reads on its own');
  const site = SITES[host];
  const get = async (u, ms = 12000) => {
    const res = await f(u, { headers: { 'user-agent': UA, accept: 'text/html,application/xml;q=0.9,*/*;q=0.5' }, signal: AbortSignal.timeout(ms), redirect: 'follow' });
    if (!res.ok) throw new Error(`answered ${res.status}`);
    return (await res.text()).slice(0, 1_500_000);
  };
  const robots = await get(`https://${host}/robots.txt`).catch(() => '');
  const since = now.getTime() - days * 86400000;
  const found = new Map();
  for (const m of site.sitemaps) {
    const path = `/${m}`;
    if (!robotsAllows(robots, path)) continue;
    let list = [];
    try { list = parseSitemap(await get(`https://${host}${path}`)); } catch { continue; }
    for (const x of list) {
      const u = new URL(x.loc);
      const t = Date.parse(x.lastmod);
      if (u.hostname !== host || !site.pageOk(u) || skip.has(x.loc) || !(t >= since)) continue;
      if (states && !states.has((u.pathname.split('/')[2] || '').toLowerCase())) continue;
      if (robotsAllows(robots, u.pathname)) found.set(x.loc, t);
    }
  }
  const pick = [...found].sort((a, b) => b[1] - a[1]).slice(0, max).map(([u]) => u);
  if (!pick.length && !found.size) return [];
  const out = [];
  for (const link of pick) {
    try {
      const { title, text } = pageText(await get(link));
      if (title) out.push({ title: title.slice(0, 200), link, text });
    } catch { /* one page failing is fine */ }
    if (wait) await sleep(wait);
  }
  return out;
}
